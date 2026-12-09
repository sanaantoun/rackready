import { addDays, diffDays, maxDate } from "./dates";
import { getRegion, rackHardwareValue } from "./bom";
import type { Booking, ISODate, PlanData, Reservation } from "./types";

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
  /** Integrator windows this option occupies (L11 and split options). */
  bookings?: Booking[];
  rank?: number;
}

export interface OptionRequest {
  configId: string;
  qty: number;
  regionId: string;
  dueDate: ISODate;
  materialReady: ISODate;
  /** Demand line being planned; its own approved decision doesn't count against it. */
  demandId?: string;
  /** Tariff % applied to hardware value on cross-region shipments, keyed by integrator id. */
  tariffPct?: Record<string, number>;
}

const weeksFor = (qty: number, perWeek: number) => Math.ceil(qty / perWeek);

/** Approved bookings at an integrator, earliest first, excluding the demand line being planned. */
export function reservationsAt(d: PlanData, integratorId: string, excludeDemandId?: string): Reservation[] {
  return (d.reservations ?? [])
    .filter((r) => r.integratorId === integratorId && (!excludeDemandId || r.demandId !== excludeDemandId))
    .sort((a, b) => a.start.localeCompare(b.start));
}

/** Racks approved decisions have booked at an integrator. */
export function reservedRacks(d: PlanData, integratorId: string): number {
  return reservationsAt(d, integratorId).reduce((n, r) => n + r.racks, 0);
}

/**
 * The integrator works one order at a time at full weekly capacity. Start at
 * the earliest date, then slide past any approved booking the window would overlap.
 */
function fitAroundBookings(earliest: ISODate, days: number, booked: Reservation[]) {
  let start = earliest;
  const blockedBy: Reservation[] = [];
  for (let moved = true; moved; ) {
    moved = false;
    for (const r of booked) {
      if (start < r.end && addDays(start, days) > r.start) {
        start = r.end;
        if (!blockedBy.includes(r)) blockedBy.push(r);
        moved = true;
      }
    }
  }
  return { start, blockedBy };
}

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
    const earliest = maxDate(addDays(l10Complete, integ.l10ToIntegratorDays), capacityFree);
    const buildDays = weeksFor(req.qty, integ.capacityRacksPerWeek) * 7;
    const { start: integrationStart, blockedBy } = fitAroundBookings(
      earliest,
      buildDays,
      reservationsAt(d, integ.id, req.demandId)
    );
    const shipDate = addDays(integrationStart, buildDays);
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
    if (earliest === capacityFree && capacityFree > addDays(l10Complete, integ.l10ToIntegratorDays)) {
      notes.push(`Waits for integrator capacity (backlog ${integ.backlogRacks} racks)`);
    }
    if (blockedBy.length > 0) {
      const who = blockedBy.map((r) => `${r.decisionId}${r.demandId ? ` (${r.demandId})` : ""}`).join(", ");
      notes.push(`Integrator already booked by approved decision ${who}; starts ${integrationStart} instead of ${earliest}`);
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
      notes,
      bookings: [{ integratorId: integ.id, racks: req.qty, start: integrationStart, end: shipDate }]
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
