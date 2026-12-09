/**
 * Demand board: one row per open demand line with its best fulfilment option,
 * due-date verdict, gating parts and latest approved decision. Pure, so it is
 * computed on the agent and synced to clients in state.
 */
import { simulateAllocation, type PlanData } from "./domain";
import type { DecisionView } from "./decisions";

export interface DemandBoardRow {
  demandId: string;
  regionId: string;
  configId: string;
  qty: number;
  dueDate: string;
  onTime: boolean;
  slackDays: number;
  liveReady: string;
  bestOptionId: string;
  bestOptionLabel: string;
  bestCost: number;
  materialReady: string;
  gatingSkus: string[];
  decision: Pick<DecisionView, "id" | "optionId" | "optionLabel" | "liveReady" | "onTime"> | null;
}

export function demandBoard(d: PlanData, decisions: DecisionView[]): DemandBoardRow[] {
  // decisions are newest first, so the first match is the current one
  const latest = new Map<string, DecisionView>();
  for (const dec of decisions) if (dec.demandId && !latest.has(dec.demandId)) latest.set(dec.demandId, dec);

  return [...d.demand]
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id))
    .map((dm) => {
      const sim = simulateAllocation(d, {
        demandId: dm.id,
        configId: dm.configId,
        qty: dm.qty,
        regionId: dm.regionId,
        dueDate: dm.dueDate
      });
      const best = sim.recommendation;
      const dec = latest.get(dm.id);
      return {
        demandId: dm.id,
        regionId: dm.regionId,
        configId: dm.configId,
        qty: dm.qty,
        dueDate: dm.dueDate,
        onTime: best.onTime,
        slackDays: best.slackDays,
        liveReady: best.liveReady,
        bestOptionId: best.id,
        bestOptionLabel: best.label,
        bestCost: Math.round(best.cost.total),
        materialReady: sim.materialReady,
        gatingSkus: sim.gatingSkus,
        decision: dec
          ? { id: dec.id, optionId: dec.optionId, optionLabel: dec.optionLabel, liveReady: dec.liveReady, onTime: dec.onTime }
          : null
      };
    });
}
