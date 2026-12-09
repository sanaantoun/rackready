/**
 * Weekly shortage review: a compact set of facts from the shortage report and
 * demand board, the change since the previous review, and an executive summary.
 * Facts are computed here (pure, tested); the LLM only writes prose from them,
 * and a deterministic summary is used if the LLM call fails.
 */
import { shortageReport, type PlanData } from "./domain";
import { demandBoard } from "./board";
import type { DecisionView } from "./decisions";

export type ReviewTrigger = "weekly" | "manual";

export interface ReviewFacts {
  asOf: string;
  demandLines: number;
  linesOnTime: number;
  linesAtRisk: { demandId: string; daysLate: number; gatingSkus: string[]; decided: boolean }[];
  skusShort: number;
  valueAtRisk: number;
  topShortages: {
    sku: string;
    description: string;
    severity: string;
    lateQty: number;
    uncoveredQty: number;
    newPoEta: string | null;
    impactedDemand: string[];
    valueAtRisk: number;
  }[];
  decisionsLogged: number;
  openLinesWithoutDecision: string[];
  /** Concrete actions derived from the facts; the summary picks from these. */
  suggestedActions: string[];
}

export interface ReviewChange {
  valueAtRisk: number; // current minus previous, USD
  skusShort: number;
  linesAtRisk: number;
  newlyAtRisk: string[];
  noLongerAtRisk: string[];
}

export interface ReviewView {
  id: string;
  createdAt: string;
  trigger: ReviewTrigger;
  summary: string;
  summarySource: "llm" | "fallback";
  facts: ReviewFacts;
  change: ReviewChange | null; // null for the first review
}

export function suggestActions(
  shortages: ReviewFacts["topShortages"],
  openLinesWithoutDecision: string[]
): string[] {
  const actions = shortages.map((s) =>
    s.uncoveredQty
      ? `Place a new PO for ${s.uncoveredQty} x ${s.sku}${s.newPoEta ? ` (earliest arrival ${s.newPoEta} if ordered today)` : ""}; it gates ${s.impactedDemand.join(", ")}.`
      : `Expedite ${s.lateQty} x ${s.sku} on open POs; late supply gates ${s.impactedDemand.join(", ")}.`
  );
  if (openLinesWithoutDecision.length) {
    actions.push(`Record allocation decisions for ${openLinesWithoutDecision.length} demand line(s) without one: ${openLinesWithoutDecision.join(", ")}.`);
  }
  return actions;
}

export function buildReviewFacts(d: PlanData, decisions: DecisionView[]): ReviewFacts {
  const report = shortageReport(d);
  const board = demandBoard(d, decisions);
  const atRisk = board.filter((r) => !r.onTime);
  const topShortages: ReviewFacts["topShortages"] = report.shortages.slice(0, 4).map((s) => ({
    sku: s.sku,
    description: s.description,
    severity: s.severity,
    lateQty: s.lateQty,
    uncoveredQty: s.uncoveredQty,
    newPoEta: s.newPoEta,
    impactedDemand: s.impactedDemand,
    valueAtRisk: Math.round(s.valueAtRisk)
  }));
  const openLinesWithoutDecision = board.filter((r) => r.decision === null).map((r) => r.demandId);
  return {
    asOf: d.asOf,
    demandLines: board.length,
    linesOnTime: board.length - atRisk.length,
    linesAtRisk: atRisk.map((r) => ({
      demandId: r.demandId,
      daysLate: -r.slackDays,
      gatingSkus: r.gatingSkus,
      decided: r.decision !== null
    })),
    skusShort: report.totals.skusShort,
    valueAtRisk: Math.round(report.totals.valueAtRisk),
    topShortages,
    decisionsLogged: decisions.length,
    openLinesWithoutDecision,
    suggestedActions: suggestActions(topShortages, openLinesWithoutDecision)
  };
}

export function compareFacts(current: ReviewFacts, previous: ReviewFacts | null): ReviewChange | null {
  if (!previous) return null;
  const now = new Set(current.linesAtRisk.map((l) => l.demandId));
  const before = new Set(previous.linesAtRisk.map((l) => l.demandId));
  return {
    valueAtRisk: current.valueAtRisk - previous.valueAtRisk,
    skusShort: current.skusShort - previous.skusShort,
    linesAtRisk: now.size - before.size,
    newlyAtRisk: [...now].filter((id) => !before.has(id)),
    noLongerAtRisk: [...before].filter((id) => !now.has(id))
  };
}

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** Used when the LLM is unavailable, so the weekly job still produces a review. */
export function fallbackSummary(f: ReviewFacts, change: ReviewChange | null): string {
  const worst = [...f.linesAtRisk].sort((a, b) => b.daysLate - a.daysLate)[0];
  const action = f.suggestedActions[0];
  const lines = [
    `- **Status:** ${f.linesOnTime} of ${f.demandLines} demand lines on time; ${f.skusShort} parts short or late, ${money(f.valueAtRisk)} at risk.`,
    worst
      ? `- **Biggest risk:** ${worst.demandId} is ${worst.daysLate} days late, gated by ${worst.gatingSkus.join(", ") || "integration capacity"}.`
      : "- **Biggest risk:** none, all demand lines are on time.",
    `- **Actions:** ${action ?? "none needed this week."}`,
    `- **Since last review:** ${describeChange(change)}`
  ];
  return lines.join("\n");
}

/** One sentence on what moved since the previous review. */
export function describeChange(change: ReviewChange | null): string {
  if (!change) return "First review, no baseline yet.";
  const parts: string[] = [];
  if (change.valueAtRisk) parts.push(`value at risk ${change.valueAtRisk > 0 ? "up" : "down"} ${money(Math.abs(change.valueAtRisk))}`);
  if (change.skusShort) parts.push(`parts short ${change.skusShort > 0 ? "+" : ""}${change.skusShort}`);
  if (change.newlyAtRisk.length) parts.push(`newly at risk: ${change.newlyAtRisk.join(", ")}`);
  if (change.noLongerAtRisk.length) parts.push(`back on time: ${change.noLongerAtRisk.join(", ")}`);
  return parts.length ? `${parts.join("; ")}.` : "No change since the last review.";
}

export const REVIEW_SYSTEM_PROMPT = `You write the weekly L10-to-L11 rack supply shortage review for supply chain leadership at a cloud infrastructure company. All data is synthetic.
Write exactly 4 markdown bullets, each starting with a bold label, max 30 words each:
- **Status:** demand lines on time vs at risk, parts short, USD at risk.
- **Biggest risk:** the most-late demand line, days late and the gating part.
- **Actions:** the 1-2 most important items from suggestedActions, keeping their quantities, parts and dates. Do not invent other actions.
- **Since last review:** restate sinceLastReview.
Use only the numbers in the facts, and write USD amounts with thousands separators, exactly like valueAtRiskUsd. No preamble, no closing line.`;

export function reviewUserPrompt(f: ReviewFacts, change: ReviewChange | null): string {
  const facts = { ...f, valueAtRiskUsd: money(f.valueAtRisk), sinceLastReview: describeChange(change) };
  return `Facts (JSON):\n${JSON.stringify(facts, null, 1)}`;
}
