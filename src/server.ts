import { createWorkersAI } from "workers-ai-provider";
import { callable, routeAgentRequest } from "agents";
import { AIChatAgent, type OnChatMessageOptions } from "@cloudflare/ai-chat";
import {
  convertToModelMessages,
  pruneMessages,
  stepCountIs,
  streamText
} from "ai";
import { withDedupedStreams } from "./lib/workers-ai";
import { PlanRepo, seedVersionOf, type Sql } from "./db/repo";
import { SEED } from "./data/seed";
import { shortageReport } from "./domain";
import { createTools } from "./tools";
import { systemPrompt } from "./prompts";

/** Workers AI model used for chat and tool calling. */
export const MODEL_ID = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";

export class RackReadyAgent extends AIChatAgent<Env> {
  maxPersistedMessages = 100;

  get repo(): PlanRepo {
    return new PlanRepo(this.sql.bind(this) as Sql);
  }

  async onStart() {
    const repo = this.repo;
    repo.ensureSchema();
    if (repo.seedVersion() !== seedVersionOf(SEED)) repo.seed(SEED);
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
    return this.repo.counts();
  }

  async onChatMessage(_onFinish: unknown, options?: OnChatMessageOptions) {
    const repo = this.repo;
    const workersai = createWorkersAI({
      binding: withDedupedStreams(this.env.AI)
    });

    const result = streamText({
      model: workersai(MODEL_ID, { sessionAffinity: this.sessionAffinity }),
      system: systemPrompt(repo.loadPlanData()),
      temperature: 0.2,
      messages: pruneMessages({
        messages: await convertToModelMessages(this.messages),
        toolCalls: "before-last-2-messages"
      }),
      tools: createTools({
        loadPlan: () => repo.loadPlanData(),
        saveScenario: (kind, input, result) =>
          repo.saveScenario(kind, input, result)
      }),
      stopWhen: stepCountIs(5),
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
