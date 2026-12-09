/**
 * Chat tools for the RackReady agent. Each tool runs the pure planning logic on
 * the plan loaded from the agent's SQL storage and returns a compact summary,
 * small enough for Llama 3.3 to reason over reliably.
 */
import { tool } from "ai";
import { z } from "zod";
import { SEED } from "./data/seed";
import { draftDecision, type DecisionDraft, type DecisionView } from "./decisions";
import {
  PlanInputError,
  runTariffScenario,
  shortageReport,
  simulateAllocation,
  type FulfilmentOption,
  type PlanData,
  type ReadinessRequest,
  type ReadinessResult,
  reservedRacks
} from "./domain";

export type ReadinessRunOutcome =
  | { status: "complete"; runId: string; result: ReadinessResult }
  | { status: "error"; runId: string; error: string }
  | { status: "running"; runId: string };

export interface ToolContext {
  loadPlan(): PlanData;
  saveScenario(kind: string, input: unknown, result: unknown): string;
  /** Runs the ReadinessWorkflow and waits (bounded) for its result. */
  runReadiness(request: ReadinessRequest): Promise<ReadinessRunOutcome>;
  /** Write an approved decision to the decision log. */
  recordDecision(draft: DecisionDraft): DecisionView;
}

// Enums give the model a closed set of valid ids instead of free text.
const ids = <T extends { id: string }>(items: T[]) =>
  items.map((i) => i.id) as [string, ...string[]];
const configId = z.enum(ids(SEED.racks)).describe("Rack configuration id");
const regionId = z.enum(ids(SEED.regions)).describe("Demand region id");
const integratorId = z.enum(ids(SEED.integrators)).describe("L11 integrator id");
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .describe("Date as YYYY-MM-DD");

/** An order: either an existing demand line id, or config + qty + region + due date. */
const allocationInput = z.object({
  demandId: z
    .string()
    .optional()
    .describe("Existing demand line id, e.g. DMD-001. If given, the other fields are not needed."),
  configId: configId.optional(),
  qty: z.coerce.number().int().min(1).max(50).optional().describe("Number of racks"),
  regionId: regionId.optional(),
  dueDate: isoDate.optional().describe("Date racks must be live-ready in region, YYYY-MM-DD")
});

/** Turn bad inputs into a message the model can correct, instead of a failed turn. */
function safe<A, R>(fn: (args: A) => R) {
  return async (args: A) => {
    try {
      return fn(args);
    } catch (e) {
      if (e instanceof PlanInputError) return { error: e.message };
      throw e;
    }
  };
}

const usd = (n: number) => Math.round(n);

function compactOption(o: FulfilmentOption, cheapest: number) {
  return {
    rank: o.rank,
    optionId: o.id,
    label: o.label,
    liveReady: o.liveReady,
    onTime: o.onTime,
    slackDays: o.slackDays,
    totalCostUsd: usd(o.cost.total),
    costPerRackUsd: usd(o.cost.perRack),
    extraCostVsCheapestUsd: usd(o.cost.total - cheapest),
    notes: o.notes
  };
}

const money = (n: number) => `$${usd(n).toLocaleString("en-US")}`;

type AllocationArgs = {
  demandId?: string;
  configId?: string;
  qty?: number;
  regionId?: string;
  dueDate?: string;
};

/** Fill an allocation request from a demand line id, or require all fields. */
export function resolveRequest(d: PlanData, a: AllocationArgs): ReadinessRequest {
  if (a.demandId) {
    const dm = d.demand.find((x) => x.id === a.demandId);
    if (!dm) {
      throw new PlanInputError(
        `Unknown demand line "${a.demandId}". Valid: ${d.demand.map((x) => x.id).join(", ")}`
      );
    }
    return { configId: dm.configId, qty: dm.qty, regionId: dm.regionId, dueDate: dm.dueDate, demandId: dm.id };
  }
  const missing = (["configId", "qty", "regionId", "dueDate"] as const).filter((k) => a[k] === undefined);
  if (missing.length) {
    throw new PlanInputError(
      `Missing ${missing.join(", ")}. Pass demandId for an existing line, or all of configId, qty, regionId, dueDate.`
    );
  }
  return { configId: a.configId!, qty: a.qty!, regionId: a.regionId!, dueDate: a.dueDate! };
}

/** One-line verdict the model can lead with. */
export function allocationSummary(
  req: ReadinessRequest,
  materialReady: string,
  gating: string[],
  best: FulfilmentOption
): string {
  const what = `${req.qty} x ${req.configId} to ${req.regionId} due ${req.dueDate}${req.demandId ? ` (${req.demandId})` : ""}`;
  const mat = `materials complete ${materialReady}${gating.length ? `, gated by ${gating.join(", ")}` : ""}`;
  return best.onTime
    ? `Due date MET for ${what}. Best: ${best.label}, live-ready ${best.liveReady} (${best.slackDays} days early), ${money(best.cost.total)}; ${mat}.`
    : `Due date NOT MET for ${what}: ${mat}. Least late: ${best.label}, live-ready ${best.liveReady} (${-best.slackDays} days late), ${money(best.cost.total)}.`;
}

type MessageLike = { role: string; parts: Array<{ type: string; state?: string; approval?: { approved?: boolean } }> };

/**
 * True when the planner just rejected a proposed decision. Llama tends to
 * re-propose straight away; the agent hides the tool for that turn so the
 * model has to answer instead.
 */
export function justRejectedDecision(messages: MessageLike[]): boolean {
  const last = messages.at(-1);
  if (!last || last.role !== "assistant") return false;
  return last.parts.some(
    (p) =>
      p.type === "tool-proposeAllocationDecision" &&
      (p.state === "output-denied" || p.approval?.approved === false)
  );
}

export function createTools(ctx: ToolContext) {
  return {
    getPlanOverview: tool({
      description:
        "List the reference data: planning as-of date, rack configs, regions, L11 integrators (capacity, backlog, cost) and open demand lines. Use when you need valid ids or an overview of demand.",
      inputSchema: z.object({}),
      execute: safe(() => {
        const d = ctx.loadPlan();
        return {
          asOf: d.asOf,
          rackConfigs: d.racks.map((r) => ({ id: r.id, name: r.name, description: r.description })),
          regions: d.regions.map((r) => ({ id: r.id, name: r.name })),
          integrators: d.integrators.map((i) => ({
            id: i.id,
            name: i.name,
            location: i.location,
            homeRegion: i.homeRegion,
            capacityRacksPerWeek: i.capacityRacksPerWeek,
            backlogRacks: i.backlogRacks,
            racksBookedByApprovedDecisions: reservedRacks(d, i.id),
            costPerRackUsd: i.costPerRack
          })),
          demand: d.demand
        };
      })
    }),

    getShortageReport: tool({
      description:
        "Portfolio shortage report: allocates on-hand stock and open POs to all open demand (earliest due first) and lists parts that are late or need a new PO, with severity and impacted demand.",
      inputSchema: z.object({
        limit: z.coerce.number().int().min(1).max(30).optional().describe("Max shortage lines to return, default 10")
      }),
      execute: safe(({ limit }: { limit?: number }) => {
        const r = shortageReport(ctx.loadPlan());
        const top = r.shortages.slice(0, 3).map((s) => {
          const issue = s.uncoveredQty ? `${s.uncoveredQty} need a new PO` : `${s.lateQty} arrive late`;
          return `${s.sku} (${s.severity}: ${issue}, hits ${s.impactedDemand.join("/")})`;
        });
        return {
          summary:
            `${r.totals.demandCovered} of ${r.totals.demandLines} demand lines fully covered; ` +
            `${r.totals.skusShort} parts short or late, ${money(r.totals.valueAtRisk)} at risk. ` +
            (top.length ? `Top issues: ${top.join("; ")}.` : ""),
          asOf: r.asOf,
          totals: r.totals,
          demand: r.demand.map((x) => ({
            demandId: x.demandId,
            regionId: x.regionId,
            configId: x.configId,
            qty: x.qty,
            dueDate: x.dueDate,
            status: x.status,
            gatingSkus: x.gatingSkus
          })),
          shortages: r.shortages.slice(0, limit ?? 10).map((s) => ({
            sku: s.sku,
            description: s.description,
            severity: s.severity,
            lateQty: s.lateQty,
            uncoveredQty: s.uncoveredQty,
            newPoEtaIfOrderedToday: s.newPoEta,
            earliestImpactedDue: s.earliestImpactedDue,
            impactedDemand: s.impactedDemand,
            valueAtRiskUsd: usd(s.valueAtRisk)
          }))
        };
      })
    }),

    checkMaterialReadiness: tool({
      description:
        "Full material readiness check for an order, run as a multi-step Workflow: BOM explosion, inventory check against stock and open POs (behind earlier-due demand), integrator capacity, ranked fulfilment options. Use for 'can we build/deliver X by date Y' questions.",
      inputSchema: allocationInput,
      execute: async (args: AllocationArgs) => {
        let request: ReadinessRequest;
        try {
          request = resolveRequest(ctx.loadPlan(), args);
        } catch (e) {
          if (e instanceof PlanInputError) return { error: e.message };
          throw e;
        }
        const outcome = await ctx.runReadiness(request);
        if (outcome.status === "running") {
          return {
            runId: outcome.runId,
            summary: `Readiness check ${outcome.runId} is still running; results will appear in the Workflow panel.`
          };
        }
        if (outcome.status === "error") {
          return { runId: outcome.runId, error: outcome.error };
        }
        const r = outcome.result;
        const cheapest = Math.min(...r.options.map((o) => o.cost.total));
        return {
          runId: outcome.runId,
          summary: allocationSummary(r.request, r.materials.materialReady, r.materials.gating.map((g) => g.sku), r.recommendation),
          bom: {
            l10Nodes: r.bom.nodes.map((n) => `${n.qty} x ${n.assemblyId}`),
            partNumbers: r.bom.parts.length
          },
          isExistingDemandLine: r.request.demandId ?? "no (new request)",
          earlierDemandWithPriorityOnSupply: r.plannedBehind,
          materialNeedBy: r.materials.needBy,
          partsAtRisk: r.materials.lines
            .filter((l) => l.status === "late" || l.status === "short")
            .map((l) => ({
              sku: l.sku,
              status: l.status,
              required: l.required,
              coverDate: l.coverDate,
              needsNewPoQty: l.shortfall
            })),
          options: r.options.map((o) => compactOption(o, cheapest))
        };
      }
    }),

    simulateAllocation: tool({
      description:
        "Compare ways to fulfil an order: full rack integration (L11) at each integrator, a split across both integrators, and direct-ship of L10 nodes with on-site racking. Returns ranked options with live-ready date, slack vs due date and cost.",
      inputSchema: allocationInput,
      execute: safe((args: AllocationArgs) => {
        const d = ctx.loadPlan();
        const sim = simulateAllocation(d, resolveRequest(d, args));
        return {
          summary: allocationSummary(sim.request, sim.materialReady, sim.gatingSkus, sim.recommendation),
          request: sim.request,
          materialReady: sim.materialReady,
          gatingSkus: sim.gatingSkus,
          recommendedOptionId: sim.recommendation.id,
          options: sim.options.map((o) => compactOption(o, sim.cheapestTotal))
        };
      })
    }),

    proposeAllocationDecision: tool({
      description:
        "Record an allocation decision (which fulfilment option an order goes to) in the decision log. The planner must approve it in the UI before it is saved. Only call when the user asks to commit, approve, book or go with an option.",
      inputSchema: allocationInput.extend({
        optionId: z
          .string()
          .describe('Option id from checkMaterialReadiness/simulateAllocation, e.g. "L11:INT-AMER", "L11:INT-APAC", "DIRECT", or "SPLIT"'),
        rationale: z.string().describe("One sentence on why this option, in the user's terms")
      }),
      needsApproval: true,
      execute: safe((args: AllocationArgs & { optionId: string; rationale: string }) => {
        const d = ctx.loadPlan();
        // Re-drafted at execution so the saved numbers match the current plan.
        const draft = draftDecision(d, resolveRequest(d, args), args.optionId, args.rationale);
        const saved = ctx.recordDecision(draft);
        return {
          summary:
            `Approved and saved as ${saved.id}. ${draft.summary}` +
            (saved.supersedes ? ` Replaces earlier decision ${saved.supersedes}.` : "") +
            (draft.knockOn.length
              ? ` This holds integrator capacity, which pushes back ${draft.knockOn
                  .map((k) => `${k.demandId} by ${k.daysLater} days${k.becomesLate ? " (now late)" : ""}`)
                  .join(", ")}.`
              : ""),
          decisionId: saved.id,
          supersedes: saved.supersedes,
          isRecommendedOption: draft.isRecommended
        };
      })
    }),

    runTariffScenario: tool({
      description:
        "What-if: apply a tariff (% of rack hardware value) to racks one integrator ships outside its home region. Shows added cost on open demand and which lanes would switch to the other integrator. Saved as a scenario.",
      inputSchema: z.object({
        integratorId,
        tariffPct: z.coerce.number().min(0).max(200).describe("Tariff percent, e.g. 25 for 25%")
      }),
      execute: safe(({ integratorId, tariffPct }: { integratorId: string; tariffPct: number }) => {
        const r = runTariffScenario(ctx.loadPlan(), integratorId, tariffPct);
        const scenarioId = ctx.saveScenario("tariff", { integratorId, tariffPct }, r);
        const switches = r.lanes.filter((l) => l.switchesIntegrator);
        return {
          summary:
            `A ${tariffPct}% tariff on ${integratorId} adds ${money(r.totalAddedCostOnDemand)} to open demand if it stays there. ` +
            (switches.length
              ? `${switches.length} config/region lane(s) would become cheaper at the other integrator: ${switches.map((l) => `${l.configId} to ${l.regionId}`).join(", ")}.`
              : "No lane changes its cheapest integrator."),
          scenarioId,
          integratorId,
          tariffPct,
          assumption: r.assumption,
          totalAddedCostOnOpenDemandUsd: usd(r.totalAddedCostOnDemand),
          demandImpact: r.demandImpact
            .filter((x) => x.addedCost > 0)
            .map((x) => ({ ...x, addedCost: usd(x.addedCost) })),
          lanesThatSwitch: r.lanes
            .filter((l) => l.switchesIntegrator)
            .map((l) => {
              const from = l.lanes.find((c) => c.integratorId === l.cheapestBaseline)!;
              const to = l.lanes.find((c) => c.integratorId === l.cheapestScenario)!;
              return {
                configId: l.configId,
                regionId: l.regionId,
                cheapestBefore: l.cheapestBaseline,
                cheapestAfter: l.cheapestScenario,
                perRackBeforeUsd: from.baselinePerRack,
                perRackAfterUsd: to.scenarioPerRack
              };
            })
        };
      })
    })
  };
}
