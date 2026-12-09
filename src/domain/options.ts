import { addDays, diffDays, maxDate } from "./dates";
import { getRegion, rackHardwareValue } from "./bom";
import type { ISODate, PlanData } from "./types";

export interface OptionCost {
  integration: number; // L11 integrator fee or on-site labour
  freight: number;
  tariff: number;
  total: number;
  perRack: number;
}

export interface FulfilmentOption {
  id: string; // "L11:INT-APAC" | "DIRECT"
  kind: "l11" | "direct-ship" | "split";
  integratorId?: string;
  /** For split options: racks per integrator id. */
  allocation?: Record<string, number>;
  label: string;
  qty: number;
  materialReady: ISODate;
  l10Complete: ISODate;
  integrationStart: ISODate;
  /** Date racks are live-ready in region (L11: delivered integrated; direct: racked on site). */
  liveReady: ISODate;
  dueDate: ISODate;
  slackDays: number; // positive = early
  onTime: boolean;
  cost: OptionCost;
  notes: string[];
  rank?: number;
}

export interface OptionRequest {
  configId: string;
  qty: number;
  regionId: string;
  dueDate: ISODate;
  materialReady: ISODate;
  /** Tariff % applied to hardware value on cross-region shipments, keyed by integrator id. */
  tariffPct?: Record<string, number>;
}

const weeksFor = (qty: number, perWeek: number) => Math.ceil(qty / perWeek);

/** Tariff applies to hardware shipped from an integrator into a region other than its home region. */
export function tariffApplies(homeRegion: string, regionId: string): boolean {
  return homeRegion !== regionId;
}

export function buildOptions(d: PlanData, req: OptionRequest): FulfilmentOption[] {
  const region = getRegion(d, req.regionId);
  const hwValue = rackHardwareValue(d, req.configId);
  const l10Complete = addDays(req.materialReady, d.l10BuildDays);
  const options: FulfilmentOption[] = [];

  for (const integ of d.integrators) {
    const lane = integ.shipping[req.regionId];
    if (!lane) continue;
    const capacityFree = addDays(d.asOf, weeksFor(integ.backlogRacks, integ.capacityRacksPerWeek) * 7);
    const integrationStart = maxDate(addDays(l10Complete, integ.l10ToIntegratorDays), capacityFree);
    const shipDate = addDays(integrationStart, weeksFor(req.qty, integ.capacityRacksPerWeek) * 7);
    const liveReady = addDays(shipDate, lane.transitDays);
    const pct = req.tariffPct?.[integ.id] ?? 0;
    const tariff = tariffApplies(integ.homeRegion, req.regionId)
      ? Math.round(req.qty * hwValue * (pct / 100))
      : 0;
    const integration = req.qty * integ.costPerRack;
    const freight = req.qty * lane.freightPerRack;
    const total = integration + freight + tariff;
    const slackDays = diffDays(liveReady, req.dueDate);

    const notes = ["Rack integrated, burned in and tested before shipping"];
    if (integrationStart === capacityFree && capacityFree > addDays(l10Complete, integ.l10ToIntegratorDays)) {
      notes.push(`Waits for integrator capacity (backlog ${integ.backlogRacks} racks)`);
    }
    if (tariff > 0) notes.push(`Includes ${pct}% tariff on cross-region shipment`);

    options.push({
      id: `L11:${integ.id}`,
      kind: "l11",
      integratorId: integ.id,
      label: `Full rack integration at ${integ.name} (${integ.location})`,
      qty: req.qty,
      materialReady: req.materialReady,
      l10Complete,
      integrationStart,
      liveReady,
      dueDate: req.dueDate,
      slackDays,
      onTime: slackDays >= 0,
      cost: { integration, freight, tariff, total, perRack: Math.round(total / req.qty) },
      notes
    });
  }

  // Direct ship: loose L10 nodes + rack parts to the region, integrated on site.
  const ds = region.directShip;
  const arrival = addDays(l10Complete, ds.transitDays);
  const liveReady = addDays(arrival, ds.onsiteBaseDays + weeksFor(req.qty, ds.onsiteRacksPerWeek) * 7);
  const integration = req.qty * ds.onsiteCostPerRack;
  const freight = req.qty * ds.freightPerRack;
  const slackDays = diffDays(liveReady, req.dueDate);
  options.push({
    id: "DIRECT",
    kind: "direct-ship",
    label: `Direct ship L10 nodes to ${region.name}, rack on site`,
    qty: req.qty,
    materialReady: req.materialReady,
    l10Complete,
    integrationStart: arrival,
    liveReady,
    dueDate: req.dueDate,
    slackDays,
    onTime: slackDays >= 0,
    cost: { integration, freight, tariff: 0, total: integration + freight, perRack: Math.round((integration + freight) / req.qty) },
    notes: [
      "Rack-level test happens on site, so cabling or DOA issues surface late",
      `On-site throughput ${ds.onsiteRacksPerWeek} racks/week`
    ]
  });

  return options;
}

/**
 * On-time options first (cheapest, then earliest). Late options after them,
 * earliest live-ready first (least late), then cheapest.
 */
export function rankOptions(options: FulfilmentOption[]): FulfilmentOption[] {
  return [...options]
    .sort((a, b) => {
      if (a.onTime !== b.onTime) return a.onTime ? -1 : 1;
      if (a.onTime) {
        return a.cost.total - b.cost.total || a.liveReady.localeCompare(b.liveReady);
      }
      return a.liveReady.localeCompare(b.liveReady) || a.cost.total - b.cost.total;
    })
    .map((o, i) => ({ ...o, rank: i + 1 }));
}

/**
 * Shortest time from "all parts in hand" to "live-ready in region" across all
 * paths, ignoring integrator backlog. Used to derive a material need-by date.
 */
export function minDownstreamDays(d: PlanData, qty: number, regionId: string): number {
  const region = getRegion(d, regionId);
  const ds = region.directShip;
  const direct = ds.transitDays + ds.onsiteBaseDays + weeksFor(qty, ds.onsiteRacksPerWeek) * 7;
  const l11 = d.integrators
    .filter((i) => i.shipping[regionId])
    .map(
      (i) =>
        i.l10ToIntegratorDays +
        weeksFor(qty, i.capacityRacksPerWeek) * 7 +
        i.shipping[regionId].transitDays
    );
  return d.l10BuildDays + Math.min(direct, ...l11);
}

/** Latest date all parts must be in hand to make the due date on the fastest path. */
export function materialNeedBy(
  d: PlanData,
  req: { qty: number; regionId: string; dueDate: ISODate }
): ISODate {
  return addDays(req.dueDate, -minDownstreamDays(d, req.qty, req.regionId));
}
