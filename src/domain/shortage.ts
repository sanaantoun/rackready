import { addDays } from "./dates";
import { explodeBom, getPart } from "./bom";
import { baseSupply, consume } from "./materials";
import { materialNeedBy } from "./options";
import type { ISODate, PlanData } from "./types";

export type DemandStatus = "covered" | "late" | "short";

export interface DemandCoverage {
  demandId: string;
  regionId: string;
  configId: string;
  qty: number;
  dueDate: ISODate;
  materialNeedBy: ISODate;
  status: DemandStatus;
  /** SKUs not fully covered by supply arriving before materialNeedBy. */
  gatingSkus: string[];
}

export interface ShortageLine {
  sku: string;
  description: string;
  category: string;
  totalRequired: number;
  onHand: number;
  inbound: number;
  /** Qty only covered by POs arriving after the demand's need-by date. */
  lateQty: number;
  /** Qty not covered by on-hand or any open PO: needs a new PO. */
  uncoveredQty: number;
  leadTimeDays: number;
  /** If ordered today, earliest arrival for the uncovered qty. */
  newPoEta: ISODate | null;
  valueAtRisk: number; // (late + uncovered) x unit cost, USD
  impactedDemand: string[];
  earliestImpactedDue: ISODate;
  severity: "critical" | "high" | "medium";
}

export interface ShortageReport {
  asOf: ISODate;
  demand: DemandCoverage[];
  shortages: ShortageLine[]; // most severe first
  totals: {
    demandLines: number;
    demandCovered: number;
    demandLate: number;
    demandShort: number;
    skusShort: number;
    valueAtRisk: number;
  };
}

/**
 * Allocate on-hand and inbound supply to all open demand, earliest due date
 * first, and report what is late or uncovered.
 */
export function shortageReport(d: PlanData): ShortageReport {
  const supply = baseSupply(d);

  const agg = new Map<string, { required: number; late: number; uncovered: number; demand: Set<string>; earliestDue: ISODate | null }>();
  const demandCoverage: DemandCoverage[] = [];

  const ordered = [...d.demand].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
  for (const dm of ordered) {
    const needBy = materialNeedBy(d, dm);
    const gating: string[] = [];
    let anyUncovered = false;

    for (const { sku, qty } of explodeBom(d, dm.configId, dm.qty).parts) {
      const { late, uncovered } = consume(supply.get(sku)!, qty, needBy);

      const a = agg.get(sku) ?? { required: 0, late: 0, uncovered: 0, demand: new Set(), earliestDue: null };
      a.required += qty;
      a.late += late;
      a.uncovered += uncovered;
      if (late + uncovered > 0) {
        a.demand.add(dm.id);
        if (!a.earliestDue || dm.dueDate < a.earliestDue) a.earliestDue = dm.dueDate;
        gating.push(sku);
        if (uncovered > 0) anyUncovered = true;
      }
      agg.set(sku, a);
    }

    demandCoverage.push({
      demandId: dm.id,
      regionId: dm.regionId,
      configId: dm.configId,
      qty: dm.qty,
      dueDate: dm.dueDate,
      materialNeedBy: needBy,
      status: gating.length === 0 ? "covered" : anyUncovered ? "short" : "late",
      gatingSkus: gating
    });
  }

  const shortages: ShortageLine[] = [];
  for (const [sku, a] of agg) {
    if (a.late + a.uncovered === 0) continue;
    const part = getPart(d, sku);
    const newPoEta = a.uncovered > 0 ? addDays(d.asOf, part.leadTimeDays) : null;
    const severity: ShortageLine["severity"] =
      a.uncovered > 0 && newPoEta! > a.earliestDue! ? "critical" : a.uncovered > 0 ? "high" : "medium";
    shortages.push({
      sku,
      description: part.description,
      category: part.category,
      totalRequired: a.required,
      onHand: part.onHand,
      inbound: d.inbound.filter((i) => i.sku === sku).reduce((s, i) => s + i.qty, 0),
      lateQty: a.late,
      uncoveredQty: a.uncovered,
      leadTimeDays: part.leadTimeDays,
      newPoEta,
      valueAtRisk: (a.late + a.uncovered) * part.unitCost,
      impactedDemand: [...a.demand],
      earliestImpactedDue: a.earliestDue!,
      severity
    });
  }
  const sevRank = { critical: 0, high: 1, medium: 2 };
  shortages.sort(
    (x, y) =>
      sevRank[x.severity] - sevRank[y.severity] ||
      x.earliestImpactedDue.localeCompare(y.earliestImpactedDue) ||
      y.valueAtRisk - x.valueAtRisk
  );

  return {
    asOf: d.asOf,
    demand: demandCoverage.sort((a, b) => a.demandId.localeCompare(b.demandId)),
    shortages,
    totals: {
      demandLines: demandCoverage.length,
      demandCovered: demandCoverage.filter((x) => x.status === "covered").length,
      demandLate: demandCoverage.filter((x) => x.status === "late").length,
      demandShort: demandCoverage.filter((x) => x.status === "short").length,
      skusShort: shortages.length,
      valueAtRisk: shortages.reduce((s, x) => s + x.valueAtRisk, 0)
    }
  };
}
