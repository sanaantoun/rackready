import { addDays, maxDate } from "./dates";
import { explodeBom, getPart } from "./bom";
import { materialNeedBy } from "./options";
import type { ISODate, PlanData } from "./types";

// ── Supply buckets ─────────────────────────────────────────────────────

export interface SupplyBucket {
  date: ISODate; // on-hand = asOf, inbound = PO eta
  qty: number;
  source: string; // "on-hand" or PO number
}
export type Supply = Map<string, SupplyBucket[]>;

/** On-hand plus open POs per SKU, earliest first. */
export function baseSupply(d: PlanData): Supply {
  const supply: Supply = new Map();
  for (const p of d.parts) {
    const list: SupplyBucket[] = [{ date: d.asOf, qty: p.onHand, source: "on-hand" }];
    for (const i of d.inbound.filter((x) => x.sku === p.sku)) {
      list.push({ date: maxDate(i.eta, d.asOf), qty: i.qty, source: i.poNumber });
    }
    list.sort((a, b) => a.date.localeCompare(b.date));
    supply.set(p.sku, list);
  }
  return supply;
}

/**
 * Consume `qty` from buckets (mutates): supply dated on/before needBy first,
 * then later supply. Returns how much was on time, late, and uncovered.
 */
export function consume(buckets: SupplyBucket[], qty: number, needBy: ISODate) {
  let need = qty;
  let onTime = 0;
  let late = 0;
  let lastDate: ISODate | null = null;
  for (const pass of ["on-time", "late"] as const) {
    for (const b of buckets) {
      if (need === 0) break;
      if (b.qty === 0) continue;
      if (pass === "on-time" && b.date > needBy) continue;
      const take = Math.min(b.qty, need);
      b.qty -= take;
      need -= take;
      if (pass === "on-time") onTime += take;
      else late += take;
      if (!lastDate || b.date > lastDate) lastDate = b.date;
    }
  }
  return { onTime, late, uncovered: need, lastDate };
}

/**
 * Supply left after open demand with an earlier (or equal) due date has taken
 * its share. A request is planned behind already-committed demand.
 */
export function supplyAfterCommitments(
  d: PlanData,
  dueDate: ISODate,
  excludeDemandId?: string
): { supply: Supply; committedDemandIds: string[] } {
  const supply = baseSupply(d);
  const ahead = [...d.demand]
    .filter((dm) => dm.id !== excludeDemandId && dm.dueDate <= dueDate)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
  for (const dm of ahead) {
    const needBy = materialNeedBy(d, dm);
    for (const { sku, qty } of explodeBom(d, dm.configId, dm.qty).parts) {
      consume(supply.get(sku)!, qty, needBy);
    }
  }
  return { supply, committedDemandIds: ahead.map((x) => x.id) };
}

// ── Material check for one request ────────────────────────────────────

export type MaterialStatus = "on-hand" | "inbound" | "late" | "short";

export interface MaterialLine {
  sku: string;
  description: string;
  required: number;
  available: number; // on-hand available to this request
  inboundAvailable: number; // open PO qty available to this request
  /** Earliest date the full requirement is covered (new PO at lead time if open supply is not enough). */
  coverDate: ISODate;
  /** Covered by on-hand, by open POs before needBy, by open POs after needBy, or needs a new PO. */
  status: MaterialStatus;
  shortfall: number; // qty needing a new PO
  leadTimeDays: number;
}

export interface MaterialCheck {
  needBy: ISODate;
  lines: MaterialLine[];
  materialReady: ISODate; // all parts in hand
  gating: MaterialLine[]; // not on hand and coverDate == materialReady
}

/** Check part requirements against the given supply (default: all on-hand + open POs). */
export function checkMaterials(
  d: PlanData,
  requirements: { sku: string; qty: number }[],
  needBy: ISODate,
  supply: Supply = baseSupply(d)
): MaterialCheck {
  const lines: MaterialLine[] = requirements.map(({ sku, qty }) => {
    const part = getPart(d, sku);
    const buckets = (supply.get(sku) ?? []).filter((b) => b.qty > 0);
    const available = buckets.filter((b) => b.date <= d.asOf).reduce((s, b) => s + b.qty, 0);
    const inboundAvailable = buckets.filter((b) => b.date > d.asOf).reduce((s, b) => s + b.qty, 0);

    let cumulative = 0;
    let coverDate: ISODate | null = null;
    for (const b of buckets) {
      cumulative += b.qty;
      if (cumulative >= qty) {
        coverDate = b.date;
        break;
      }
    }
    const shortfall = Math.max(0, qty - available - inboundAvailable);

    let status: MaterialStatus;
    if (available >= qty) status = "on-hand";
    else if (coverDate && coverDate <= needBy) status = "inbound";
    else if (coverDate) status = "late";
    else status = "short";

    return {
      sku,
      description: part.description,
      required: qty,
      available,
      inboundAvailable,
      coverDate: coverDate ?? addDays(d.asOf, part.leadTimeDays),
      status,
      shortfall,
      leadTimeDays: part.leadTimeDays
    };
  });

  const materialReady = lines.reduce((m, l) => maxDate(m, l.coverDate), d.asOf);
  const gating = lines.filter((l) => l.status !== "on-hand" && l.coverDate === materialReady);
  return { needBy, lines, materialReady, gating };
}
