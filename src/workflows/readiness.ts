/**
 * ReadinessWorkflow: the multi-step material readiness check, run as a durable
 * Cloudflare Workflow started by the RackReady agent.
 *
 *   load plan -> 1. BOM explosion -> 2. inventory check
 *             -> 3. integrator capacity -> 4. ranked options
 *
 * Each step is a durable step.do(): results are persisted, so a retry or
 * restart resumes after the last completed step instead of starting over.
 */
import { AgentWorkflow, type AgentWorkflowEvent, type AgentWorkflowStep } from "agents/workflows";
import type { RackReadyAgent } from "../server";
import {
  bestSplit,
  stepExplode,
  stepMaterials,
  stepOptions,
  stepRank,
  type PlanData,
  type ReadinessRequest,
  type ReadinessResult
} from "../domain";

export interface ReadinessParams {
  runId: string;
  request: ReadinessRequest;
}

export const READINESS_STEPS = [
  { key: "bom", label: "BOM explosion" },
  { key: "inventory", label: "Inventory check" },
  { key: "capacity", label: "Integrator capacity" },
  { key: "rank", label: "Ranked options" }
] as const;
export type ReadinessStepKey = (typeof READINESS_STEPS)[number]["key"];

export interface ReadinessProgress {
  runId: string;
  step: ReadinessStepKey;
  status: "running" | "complete";
  detail?: string;
}

export class ReadinessWorkflow extends AgentWorkflow<RackReadyAgent, ReadinessParams, ReadinessProgress> {
  async run(event: AgentWorkflowEvent<ReadinessParams>, step: AgentWorkflowStep) {
    const { runId, request } = event.payload;
    const progress = (s: ReadinessStepKey, status: ReadinessProgress["status"], detail?: string) =>
      this.reportProgress({ runId, step: s, status, detail });

    // Snapshot the plan from the agent's SQL storage once; later steps reuse it.
    // (RPC results are wrapped as Disposable; copy to plain JSON so the step result is serializable.)
    const plan: PlanData = await step.do("load-plan", async () => {
      const fromAgent = await this.agent.getPlanDataForWorkflow();
      return JSON.parse(JSON.stringify(fromAgent)) as PlanData;
    });

    await progress("bom", "running");
    const bom = await step.do("bom-explosion", async () => stepExplode(plan, request));
    await progress("bom", "complete", `${bom.nodes.reduce((s, n) => s + n.qty, 0)} L10 nodes, ${bom.parts.length} part numbers`);

    await progress("inventory", "running");
    const { materials, plannedBehind } = await step.do("inventory-check", async () =>
      stepMaterials(plan, request, bom)
    );
    const atRisk = materials.lines.filter((l) => l.status === "late" || l.status === "short").length;
    await progress(
      "inventory",
      "complete",
      `materials complete ${materials.materialReady}${atRisk ? `, ${atRisk} part(s) at risk` : ""}`
    );

    await progress("capacity", "running");
    const options = await step.do("integrator-capacity", async () => {
      const opts = stepOptions(plan, request, materials);
      const split = bestSplit(plan, request, materials.materialReady);
      return split ? [...opts, split] : opts;
    });
    await progress("capacity", "complete", `${options.length} fulfilment options`);

    await progress("rank", "running");
    const result: ReadinessResult = await step.do("rank-options", async () =>
      stepRank(request, plan.asOf, bom, plannedBehind, materials, options)
    );
    await progress("rank", "complete", result.canMeetDueDate ? "due date met" : "due date not met");

    // Durable: notifies the agent exactly once (onWorkflowComplete).
    await step.reportComplete({ runId, result });
    return { runId };
  }
}
