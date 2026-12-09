/**
 * Allocation decisions (human-in-the-loop). A decision is drafted from the
 * current plan, shown to the planner for approval, and only then written to
 * the decision log. Drafting is pure so the approval card preview, the tool
 * and the tests all see the same numbers.
 */
import { diffDays, PlanInputError, simulateAllocation, type FulfilmentOption, type PlanData, type Booking, type ReadinessRequest, type Reservation } from "./domain";

export interface DecisionInput {
  demandId?: string;
  configId?: string;
  qty?: number;
  regionId?: string;
  dueDate?: string;
  optionId: string;
  rationale: string;
}

export interface DecisionDraft {
  request: ReadinessRequest;
  optionId: string;
  optionLabel: string;
  integratorId: string | null;
  liveReady: string;
  onTime: boolean;
  slackDays: number;
  totalCost: number;
  costPerRack: number;
  recommendedOptionId: string;
  isRecommended: boolean;
  rationale: string;
  summary: string;
  /** Integrator windows this decision holds once approved. */
  bookings: Booking[];
  /** Undecided demand lines whose best option slips if this is approved. */
  knockOn: KnockOn[];
  /** Where this option sits among the alternatives, computed from the plan (not the model). */
  rank: number;
  optionCount: number;
  cheapestOptionId: string;
  cheapestTotal: number;
  earliestOptionId: string;
  /** Claims in the model's rationale that contradict the numbers. */
  rationaleIssues: string[];
}

export interface KnockOn {
  demandId: string;
  liveReadyBefore: string;
  liveReadyAfter: string;
  daysLater: number;
  /** True when the line was on time and this booking makes it late. */
  becomesLate: boolean;
}

/** A decision as stored in the decision log and synced to the UI. */
export interface DecisionView {
  id: string;
  createdAt: string;
  demandId: string | null;
  configId: string;
  regionId: string;
  qty: number;
  dueDate: string;
  optionId: string;
  optionLabel: string;
  integratorId: string | null;
  totalCost: number;
  liveReady: string;
  onTime: boolean;
  slackDays: number;
  rationale: string;
  supersedes: string | null;
  bookings: Booking[];
}

/** Accept the exact option id, or a loose form the model tends to write ("split", "l11:int-amer"). */
export function findOption(options: FulfilmentOption[], optionId: string): FulfilmentOption | undefined {
  const want = optionId.trim().toUpperCase();
  return (
    options.find((o) => o.id.toUpperCase() === want) ??
    (want === "SPLIT" || want.startsWith("SPLIT") ? options.find((o) => o.kind === "split") : undefined) ??
    options.find((o) => o.integratorId && want === o.integratorId.toUpperCase() && o.kind === "l11")
  );
}

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export function draftDecision(d: PlanData, request: ReadinessRequest, optionId: string, rationale: string): DecisionDraft {
  const sim = simulateAllocation(d, request);
  const option = findOption(sim.options, optionId);
  if (!option) {
    throw new PlanInputError(
      `Unknown option "${optionId}" for this order. Valid: ${sim.options.map((o) => o.id).join(", ")}`
    );
  }
  const req = sim.request;
  const cheapest = sim.options.reduce((m, o) => (o.cost.total < m.cost.total ? o : m));
  const earliest = sim.options.reduce((m, o) => (o.liveReady < m.liveReady ? o : m));
  const what = `${req.qty} x ${req.configId} to ${req.regionId} due ${req.dueDate}${req.demandId ? ` (${req.demandId})` : ""}`;
  const timing = option.onTime ? `${option.slackDays} days early` : `${-option.slackDays} days late`;
  return {
    request: req,
    optionId: option.id,
    optionLabel: option.label,
    integratorId: option.integratorId ?? null,
    liveReady: option.liveReady,
    onTime: option.onTime,
    slackDays: option.slackDays,
    totalCost: Math.round(option.cost.total),
    costPerRack: Math.round(option.cost.perRack),
    recommendedOptionId: sim.recommendation.id,
    isRecommended: option.id === sim.recommendation.id,
    rationale: rationale.trim() || "No rationale given",
    summary: `Allocate ${what} to ${option.label}: live-ready ${option.liveReady} (${timing}), ${money(option.cost.total)}.`,
    bookings: option.bookings ?? [],
    knockOn: knockOnEffects(d, req, option.bookings ?? []),
    rank: option.rank ?? sim.options.indexOf(option) + 1,
    optionCount: sim.options.length,
    cheapestOptionId: cheapest.id,
    cheapestTotal: Math.round(cheapest.cost.total),
    earliestOptionId: earliest.id,
    rationaleIssues: checkRationale(rationale, option, { cheapest, earliest, recommendedId: sim.recommendation.id })
  };
}

/**
 * Flag claims in the model's one-line rationale that the numbers contradict,
 * e.g. "meets the due date" for an option that is 23 days late. The model
 * writes the note; the plan decides whether it is true.
 */
export function checkRationale(
  rationale: string,
  option: FulfilmentOption,
  ctx: { cheapest: FulfilmentOption; earliest: FulfilmentOption; recommendedId: string }
): string[] {
  const text = rationale.toLowerCase();
  const issues: string[] = [];
  const claimsOnTime =
    /\bon[- ]time\b|\bahead of (schedule|the due)|\b(meet|meets|meeting|hit|hits|make|makes)\b[^.]{0,25}\b(due|deadline|date)\b|\bdays? early\b/.test(text) &&
    !/\b(not|doesn't|does not|won't|cannot|can't|fail|fails|miss|misses|no option)\b[^.]{0,20}\b(meet|on[- ]time|hit|make)/.test(text);
  if (claimsOnTime && !option.onTime) {
    issues.push(`The note suggests it meets the due date, but this option is ${-option.slackDays} days late.`);
  }
  if (/\b(will be|is|runs?|arrives?) late\b|\bmiss(es)? the due\b/.test(text) && option.onTime) {
    issues.push(`The note says late, but this option is ${option.slackDays} days early.`);
  }
  if (/\b(cheapest|lowest[- ]cost|least expensive|lowest price|most cost[- ]effective|cost[- ]effective(ness)?)\b/.test(text) && ctx.cheapest.id !== option.id) {
    const diff = Math.round(option.cost.total - ctx.cheapest.cost.total);
    if (diff > 0) issues.push(`The note calls it the cheapest, but ${ctx.cheapest.id} costs ${money(diff)} less.`);
  }
  if (/\b(fastest|earliest|soonest|quickest)\b/.test(text) && ctx.earliest.liveReady < option.liveReady) {
    issues.push(`The note calls it the fastest, but ${ctx.earliest.id} is live-ready earlier (${ctx.earliest.liveReady}).`);
  }
  if (/\b(recommended|top[- ]ranked|best option)\b/.test(text) && option.id !== ctx.recommendedId && !/\bnot (the )?(recommended|top|best)\b/.test(text)) {
    issues.push(`The note calls it the recommended option, but the top-ranked option is ${ctx.recommendedId}.`);
  }
  return issues;
}

/**
 * What approving these bookings does to the other open lines: re-plan each
 * undecided line with the new booking in place and report the ones that slip.
 * Lines with their own approved decision already hold their slot, so they don't move.
 */
export function knockOnEffects(d: PlanData, request: ReadinessRequest, bookings: Booking[]): KnockOn[] {
  if (bookings.length === 0) return [];
  const current = d.reservations ?? [];
  const decided = new Set(current.map((r) => r.demandId));
  const withBooking: PlanData = {
    ...d,
    reservations: [
      ...current.filter((r) => !request.demandId || r.demandId !== request.demandId),
      ...bookings.map((b) => ({ ...b, decisionId: "this decision", demandId: request.demandId ?? null }))
    ]
  };
  const out: KnockOn[] = [];
  for (const dm of d.demand) {
    if (dm.id === request.demandId || decided.has(dm.id)) continue;
    const req = { demandId: dm.id, configId: dm.configId, qty: dm.qty, regionId: dm.regionId, dueDate: dm.dueDate };
    const before = simulateAllocation(d, req).recommendation;
    const after = simulateAllocation(withBooking, req).recommendation;
    const daysLater = diffDays(before.liveReady, after.liveReady);
    if (daysLater > 0) {
      out.push({
        demandId: dm.id,
        liveReadyBefore: before.liveReady,
        liveReadyAfter: after.liveReady,
        daysLater,
        becomesLate: before.onTime && !after.onTime
      });
    }
  }
  return out;
}

/**
 * Capacity held by approved decisions. Only the latest decision per demand
 * line counts (a newer one supersedes it). Decisions arrive newest first.
 */
export function reservationsFromDecisions(decisions: DecisionView[]): Reservation[] {
  const seen = new Set<string>();
  const out: Reservation[] = [];
  for (const dec of decisions) {
    const key = dec.demandId ?? dec.id;
    if (seen.has(key)) continue;
    seen.add(key);
    for (const b of dec.bookings) {
      out.push({ ...b, decisionId: dec.id, demandId: dec.demandId, liveReady: dec.liveReady, slackDays: dec.slackDays, onTime: dec.onTime });
    }
  }
  return out;
}
