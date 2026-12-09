import { isISODate } from "./dates";
import { explodeBom, getRack, getRegion, PlanInputError, type BomExplosion } from "./bom";
import { checkMaterials, supplyAfterCommitments, type MaterialCheck } from "./materials";
import { buildOptions, materialNeedBy, rankOptions, type FulfilmentOption } from "./options";
import type { ISODate, PlanData } from "./types";

export interface ReadinessRequest {
  configId: string;
  qty: number;
  regionId: string;
  dueDate: ISODate;
  /** Set when checking an existing demand line, so it isn't counted against itself. */
  demandId?: string;
}

export interface ReadinessResult {
  request: ReadinessRequest;
  asOf: ISODate;
  bom: BomExplosion;
  /** Open demand due on/before this request that has first claim on supply. */
  plannedBehind: string[];
  materials: MaterialCheck;
  options: FulfilmentOption[]; // ranked
  recommendation: FulfilmentOption;
  canMeetDueDate: boolean;
  summary: string;
}

export function validateReadinessRequest(d: PlanData, req: ReadinessRequest): void {
  getRack(d, req.configId);
  getRegion(d, req.regionId);
  if (!isISODate(req.dueDate)) {
    throw new PlanInputError(`dueDate must be YYYY-MM-DD, got "${req.dueDate}"`);
  }
  if (!Number.isInteger(req.qty) || req.qty <= 0) {
    throw new PlanInputError(`qty must be a positive whole number of racks, got ${req.qty}`);
  }
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export function summarize(req: ReadinessRequest, materials: MaterialCheck, best: FulfilmentOption): string {
  const atRisk = materials.lines.filter((l) => l.status === "short" || l.status === "late");
  return [
    `${req.qty} x ${req.configId} for ${req.regionId} due ${req.dueDate}.`,
    `Materials complete ${materials.materialReady}` +
      (materials.gating.length ? ` (gated by ${materials.gating.map((g) => g.sku).join(", ")}).` : "."),
    atRisk.length
      ? `${atRisk.length} part(s) at risk: ${atRisk.map((s) => `${s.sku} ${s.status}`).join(", ")}.`
      : "No part shortages.",
    best.onTime
      ? `Best option: ${best.label}, live-ready ${best.liveReady} (${best.slackDays} days early), ${usd(best.cost.total)}.`
      : `No option meets the due date. Least late: ${best.label}, live-ready ${best.liveReady} (${-best.slackDays} days late).`
  ].join(" ");
}

/**
 * If the request is exactly an existing open demand line, tag it with that id
 * so the line isn't planned behind itself.
 */
export function withDemandMatch(d: PlanData, req: ReadinessRequest): ReadinessRequest {
  if (req.demandId) return req;
  const match = d.demand.find(
    (dm) =>
      dm.configId === req.configId &&
      dm.regionId === req.regionId &&
      dm.qty === req.qty &&
      dm.dueDate === req.dueDate
  );
  return match ? { ...req, demandId: match.id } : req;
}

// Steps, exposed separately so the Workflow can run them one at a time.

export function stepExplode(d: PlanData, req: ReadinessRequest): BomExplosion {
  validateReadinessRequest(d, req);
  return explodeBom(d, req.configId, req.qty);
}

export function stepMaterials(d: PlanData, req: ReadinessRequest, bom: BomExplosion) {
  const { supply, committedDemandIds } = supplyAfterCommitments(d, req.dueDate, req.demandId);
  return {
    materials: checkMaterials(d, bom.parts, materialNeedBy(d, req), supply),
    plannedBehind: committedDemandIds
  };
}

export function stepOptions(d: PlanData, req: ReadinessRequest, materials: MaterialCheck) {
  return buildOptions(d, { ...req, materialReady: materials.materialReady });
}

export function stepRank(
  req: ReadinessRequest,
  asOf: ISODate,
  bom: BomExplosion,
  plannedBehind: string[],
  materials: MaterialCheck,
  options: FulfilmentOption[]
): ReadinessResult {
  const ranked = rankOptions(options);
  const recommendation = ranked[0];
  return {
    request: req,
    asOf,
    bom,
    plannedBehind,
    materials,
    options: ranked,
    recommendation,
    canMeetDueDate: recommendation.onTime,
    summary: summarize(req, materials, recommendation)
  };
}

/** Full readiness check in one call: BOM explosion -> materials -> options -> ranking. */
export function checkReadiness(d: PlanData, request: ReadinessRequest): ReadinessResult {
  const req = withDemandMatch(d, request);
  const bom = stepExplode(d, req);
  const { materials, plannedBehind } = stepMaterials(d, req, bom);
  const options = stepOptions(d, req, materials);
  return stepRank(req, d.asOf, bom, plannedBehind, materials, options);
}
