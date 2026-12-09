/**
 * Integrator capacity timeline: for each integrator, the starting backlog,
 * the windows approved decisions have booked, and the windows undecided
 * lines would use with their best option. Pure, computed on the agent and
 * synced to the UI.
 */
import { addDays, simulateAllocation, type PlanData } from "./domain";

export interface TimelineBar {
  kind: "booked" | "planned";
  demandId: string | null;
  decisionId: string | null;
  racks: number;
  start: string;
  end: string;
  /** Live-ready date and verdict of the option this window belongs to. */
  liveReady: string;
  dueDate: string;
  slackDays: number;
  onTime: boolean;
}

export interface IntegratorTimeline {
  integratorId: string;
  name: string;
  location: string;
  capacityRacksPerWeek: number;
  backlogRacks: number;
  /** Date the starting backlog clears. */
  backlogUntil: string;
  bars: TimelineBar[];
}

export interface CapacityTimeline {
  asOf: string;
  /** Range the chart should cover (week after the last bar). */
  until: string;
  integrators: IntegratorTimeline[];
}

export function capacityTimeline(d: PlanData): CapacityTimeline {
  const reservations = d.reservations ?? [];
  const decided = new Set(reservations.map((r) => r.demandId));
  const demandById = new Map(d.demand.map((dm) => [dm.id, dm]));

  // Undecided lines: where their best option would sit.
  const planned: (TimelineBar & { integratorId: string })[] = [];
  for (const dm of d.demand) {
    if (decided.has(dm.id)) continue;
    const best = simulateAllocation(d, {
      demandId: dm.id,
      configId: dm.configId,
      qty: dm.qty,
      regionId: dm.regionId,
      dueDate: dm.dueDate
    }).recommendation;
    for (const b of best.bookings ?? []) {
      planned.push({
        kind: "planned",
        integratorId: b.integratorId,
        demandId: dm.id,
        decisionId: null,
        racks: b.racks,
        start: b.start,
        end: b.end,
        liveReady: best.liveReady,
        dueDate: dm.dueDate,
        slackDays: best.slackDays,
        onTime: best.onTime
      });
    }
  }

  // Booked windows carry the decision's verdict from when it was approved.
  const booked = reservations.map((r) => {
    const dm = r.demandId ? demandById.get(r.demandId) : undefined;
    return {
      kind: "booked" as const,
      integratorId: r.integratorId,
      demandId: r.demandId,
      decisionId: r.decisionId,
      racks: r.racks,
      start: r.start,
      end: r.end,
      liveReady: r.liveReady ?? "",
      dueDate: dm?.dueDate ?? "",
      slackDays: r.slackDays ?? 0,
      onTime: r.onTime ?? true
    };
  });

  const integrators = d.integrators.map((g) => {
    const backlogUntil = addDays(d.asOf, Math.ceil(g.backlogRacks / g.capacityRacksPerWeek) * 7);
    const bars = [...booked, ...planned]
      .filter((b) => b.integratorId === g.id)
      .map(({ integratorId: _i, ...bar }) => bar)
      .sort((a, b) => a.start.localeCompare(b.start) || (a.kind === "booked" ? -1 : 1));
    return {
      integratorId: g.id,
      name: g.name,
      location: g.location,
      capacityRacksPerWeek: g.capacityRacksPerWeek,
      backlogRacks: g.backlogRacks,
      backlogUntil,
      bars
    };
  });

  const lastEnd = integrators
    .flatMap((g) => [g.backlogUntil, ...g.bars.map((b) => b.end)])
    .reduce((m, x) => (x > m ? x : m), d.asOf);
  return { asOf: d.asOf, until: addDays(lastEnd, 7), integrators };
}
