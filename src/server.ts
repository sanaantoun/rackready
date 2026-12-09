import { createWorkersAI } from "workers-ai-provider";
import { callable, routeAgentRequest } from "agents";
import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import {
  convertToModelMessages,
  generateText,
  pruneMessages,
  stepCountIs,
  streamText
} from "ai";
import { withDedupedStreams } from "./lib/workers-ai";
import { PlanRepo, seedVersionOf, type Sql } from "./db/repo";
import { SEED } from "./data/seed";
import {
  PlanInputError,
  shortageReport,
  validateReadinessRequest,
  withDemandMatch,
  type PlanData,
  type ReadinessRequest,
  type ReadinessResult
} from "./domain";
import { createTools, justRejectedDecision, resolveRequest } from "./tools";
import { demandBoard } from "./board";
import { capacityTimeline } from "./capacity";
import { draftDecision, type DecisionDraft, type DecisionInput } from "./decisions";
import { systemPrompt } from "./prompts";
import {
  buildReviewFacts,
  compareFacts,
  fallbackSummary,
  REVIEW_SYSTEM_PROMPT,
  reviewUserPrompt,
  type ReviewTrigger,
  type ReviewView
} from "./review";
import {
  addRun,
  applyProgress,
  INITIAL_STATE,
  newRunView,
  updateRun,
  type AgentState
} from "./state";
import type { ReadinessParams, ReadinessProgress } from "./workflows/readiness";

export { ReadinessWorkflow } from "./workflows/readiness";

/** Workers AI model used for chat and tool calling. */
export const MODEL_ID = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

const READINESS_WORKFLOW = "READINESS_WORKFLOW";
/** Weekly shortage review: Mondays 13:00 UTC (08:00 US Eastern). */
const WEEKLY_REVIEW_CRON = "0 13 * * 1";
/** Cap on the executive-summary LLM call; the fallback summary is used after this. */
const REVIEW_LLM_TIMEOUT_MS = 30_000;
/** How long the chat tool waits for the Workflow before answering "still running". */
const READINESS_WAIT_MS = 45_000;

export type ReadinessOutcome =
  | { status: "complete"; runId: string; result: ReadinessResult }
  | { status: "error"; runId: string; error: string }
  | { status: "running"; runId: string };

export class RackReadyAgent extends AIChatAgent<Env, AgentState> {
  maxPersistedMessages = 100;
  initialState = INITIAL_STATE;

  get repo(): PlanRepo {
    return new PlanRepo(this.sql.bind(this) as Sql);
  }

  async onStart() {
    const repo = this.repo;
    repo.ensureSchema();
    if (repo.seedVersion() !== seedVersionOf(SEED)) repo.seed(SEED);
    // Cron schedules are idempotent: this returns the existing row on every wake.
    await this.schedule(WEEKLY_REVIEW_CRON, "weeklyShortageReview");
    this.refreshPlanState({ reviewRunning: false });
  }

  /** Recompute the plan-derived parts of synced state from SQL. */
  refreshPlanState(extra: Partial<AgentState> = {}) {
    const repo = this.repo;
    const data = repo.loadPlanData();
    const decisions = repo.listDecisions();
    // Spread INITIAL_STATE first: older persisted state may predate newer fields.
    this.setState({
      ...INITIAL_STATE,
      ...this.state,
      ...extra,
      decisions,
      planAsOf: data.asOf,
      demandBoard: demandBoard(data, decisions),
      capacity: capacityTimeline(data),
      reviews: repo.listReviews(5),
      nextReviewAt: this.nextReviewAt()
    });
  }

  private nextReviewAt(): string | null {
    const s = this.getSchedules({ type: "cron" }).find((x) => x.callback === "weeklyShortageReview");
    return s ? new Date(s.time * 1000).toISOString() : null;
  }

  // ── Weekly shortage review ───────────────────────────────────────────

  /** Cron callback (see WEEKLY_REVIEW_CRON). */
  async weeklyShortageReview() {
    const review = await this.runShortageReview("weekly");
    this.broadcast(
      JSON.stringify({ type: "scheduled-task", description: `Weekly shortage review ${review.id} is ready.` })
    );
  }

  /** "Run now" button. */
  @callable()
  async runShortageReviewNow(): Promise<ReviewView> {
    return this.runShortageReview("manual");
  }

  async runShortageReview(trigger: ReviewTrigger): Promise<ReviewView> {
    const repo = this.repo;
    this.setState({ ...this.state, reviewRunning: true });
    try {
      const facts = buildReviewFacts(repo.loadPlanData(), repo.listDecisions());
      const change = compareFacts(facts, repo.listReviews(1)[0]?.facts ?? null);
      let summary = fallbackSummary(facts, change);
      let summarySource: ReviewView["summarySource"] = "fallback";
      try {
        const workersai = createWorkersAI({ binding: this.env.AI });
        const { text } = await generateText({
          model: workersai(MODEL_ID),
          system: REVIEW_SYSTEM_PROMPT,
          prompt: reviewUserPrompt(facts, change),
          temperature: 0.2,
          maxOutputTokens: 400,
          abortSignal: AbortSignal.timeout(REVIEW_LLM_TIMEOUT_MS)
        });
        if (text.trim()) {
          summary = text.trim();
          summarySource = "llm";
        }
      } catch (e) {
        console.error("[RackReadyAgent] review summary LLM failed, using fallback:", e);
      }
      const review = repo.insertReview({ trigger, summary, summarySource, facts, change });
      this.refreshPlanState({ reviewRunning: false });
      return review;
    } catch (e) {
      this.setState({ ...this.state, reviewRunning: false });
      throw e;
    }
  }

  /** Snapshot of plan data for the UI and debugging. */
  @callable()
  getPlanSnapshot() {
    const data = this.repo.loadPlanData();
    return {
      asOf: data.asOf,
      counts: this.repo.counts(),
      racks: data.racks.map((r) => ({ id: r.id, name: r.name })),
      integrators: data.integrators.map((i) => ({ id: i.id, name: i.name, location: i.location })),
      regions: data.regions.map((r) => ({ id: r.id, name: r.name })),
      demand: data.demand,
      shortageTotals: shortageReport(data).totals
    };
  }

  /** Restore the synthetic seed data and clear decisions/scenarios/history. */
  @callable()
  resetPlanData() {
    this.repo.seed(SEED, { clearHistory: true });
    this.refreshPlanState({ readinessRuns: [] });
    return this.repo.counts();
  }

  // ── Decisions (human-in-the-loop) ────────────────────────────────────

  /** Preview for the approval card: the decision exactly as it would be saved. */
  @callable()
  previewDecision(input: DecisionInput): { draft: DecisionDraft } | { error: string } {
    try {
      const d = this.repo.loadPlanData();
      return { draft: draftDecision(d, resolveRequest(d, input), input.optionId, input.rationale ?? "") };
    } catch (e) {
      if (e instanceof PlanInputError) return { error: e.message };
      throw e;
    }
  }

  /** Called only from the approved tool execution. */
  recordDecision(draft: DecisionDraft) {
    const saved = this.repo.insertDecision(draft);
    this.refreshPlanState();
    return saved;
  }

  // ── Readiness Workflow ───────────────────────────────────────────────

  /** RPC from ReadinessWorkflow: snapshot of the plan in SQL. */
  getPlanDataForWorkflow(): PlanData {
    return this.repo.loadPlanData();
  }

  /** Start a readiness Workflow run; returns its id (also the Workflow instance id). */
  async startReadinessCheck(input: ReadinessRequest): Promise<string> {
    // Validate before starting anything (input may come straight from a client).
    const plan = this.repo.loadPlanData();
    const request = withDemandMatch(plan, {
      configId: input.configId,
      qty: input.qty,
      regionId: input.regionId,
      dueDate: input.dueDate,
      demandId: input.demandId
    });
    validateReadinessRequest(plan, request);
    const runId = `RDY-${crypto.randomUUID().slice(0, 8)}`;
    this.repo.insertReadinessRun(runId, request);
    this.setState(addRun(this.state, newRunView(runId, request)));
    await this.runWorkflow(READINESS_WORKFLOW, { runId, request } satisfies ReadinessParams, { id: runId });
    return runId;
  }

  /** Wait (bounded) for a run to finish; onWorkflowComplete/Error writes the row. */
  async waitForReadiness(runId: string, timeoutMs = READINESS_WAIT_MS): Promise<ReadinessOutcome> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const run = this.repo.getReadinessRun(runId);
      if (run?.status === "complete") {
        return { status: "complete", runId, result: run.result as ReadinessResult };
      }
      if (run?.status === "error") {
        return { status: "error", runId, error: String((run.result as { error?: string })?.error ?? "unknown error") };
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    return { status: "running", runId };
  }

  /** Start from the UI (or chat) and wait for the result. */
  @callable()
  async runReadinessCheck(request: ReadinessRequest): Promise<ReadinessOutcome> {
    const runId = await this.startReadinessCheck(request);
    return this.waitForReadiness(runId);
  }

  async onWorkflowProgress(_name: string, _id: string, progress: unknown) {
    const p = progress as ReadinessProgress;
    this.setState(updateRun(this.state, p.runId, (r) => applyProgress(r, p)));
  }

  async onWorkflowComplete(_name: string, _id: string, payload?: unknown) {
    const { runId, result } = payload as { runId: string; result: ReadinessResult };
    this.repo.finishReadinessRun(runId, "complete", result);
    this.setState(
      updateRun(this.state, runId, (r) => ({
        ...r,
        status: "complete",
        summary: result.summary,
        canMeetDueDate: result.canMeetDueDate,
        steps: r.steps.map((s) => ({ ...s, status: "complete" }))
      }))
    );
  }

  async onWorkflowError(_name: string, workflowId: string, error: string) {
    // runId is the Workflow instance id
    this.repo.finishReadinessRun(workflowId, "error", { error });
    this.setState(updateRun(this.state, workflowId, (r) => ({ ...r, status: "error", error })));
  }

  async onChatMessage(_onFinish: unknown, options?: OnChatMessageOptions) {
    const repo = this.repo;
    const workersai = createWorkersAI({
      binding: withDedupedStreams(this.env.AI)
    });

    const tools = createTools({
      loadPlan: () => repo.loadPlanData(),
      saveScenario: (kind, input, result) => repo.saveScenario(kind, input, result),
      runReadiness: async (request) =>
        this.waitForReadiness(await this.startReadinessCheck(request)),
      recordDecision: (draft) => this.recordDecision(draft)
    });
    // Right after the planner rejects a proposed decision, Llama tends to
    // re-propose or start other tool calls. Give it no tools for that turn and
    // an explicit instruction, so it confirms nothing was saved and asks.
    const rejected = justRejectedDecision(this.messages);
    const system =
      systemPrompt(repo.loadPlanData()) +
      (rejected
        ? "\n\nThe planner just REJECTED the proposed allocation decision; nothing was saved. Reply in one or two sentences: confirm it was not saved and ask what they would like to change (a different option, or more analysis). Do not call any tools."
        : "");

    const result = streamText({
      model: workersai(MODEL_ID, { sessionAffinity: this.sessionAffinity }),
      system,
      temperature: 0.2,
      messages: pruneMessages({
        messages: await convertToModelMessages(this.messages),
        toolCalls: "before-last-2-messages"
      }),
      tools: rejected ? {} : tools,
      stopWhen: stepCountIs(rejected ? 1 : 5),
      abortSignal: options?.abortSignal
    });

    return result.toUIMessageStreamResponse({
      // Default masks every error as "An error occurred."; log and surface it.
      onError: (error) => {
        console.error("[RackReadyAgent] stream error:", error);
        return error instanceof Error ? error.message : String(error);
      }
    });
  }
}

export default {
  async fetch(request: Request, env: Env) {
    return (
      (await routeAgentRequest(request, env)) ||
      new Response("Not found", { status: 404 })
    );
  }
} satisfies ExportedHandler<Env>;
