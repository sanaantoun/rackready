import { describe, expect, it } from "vitest";
import { SEED } from "../src/data/seed";
import { PlanRepo } from "../src/db/repo";
import { buildReviewFacts, compareFacts, describeChange, fallbackSummary, type ReviewFacts } from "../src/review";
import { memorySql } from "./helpers/sql";

describe("shortage review facts", () => {
  const facts = buildReviewFacts(SEED, []);

  it("summarises the seed plan", () => {
    expect(facts.demandLines).toBe(6);
    expect(facts.linesOnTime).toBe(2);
    expect(facts.linesAtRisk.map((l) => l.demandId).sort()).toEqual(["DMD-001", "DMD-002", "DMD-004", "DMD-005"]);
    expect(facts.skusShort).toBe(4);
    expect(facts.valueAtRisk).toBe(961440);
    expect(facts.topShortages[0].sku).toBe("GPU-INF-48G");
    expect(facts.openLinesWithoutDecision).toHaveLength(6);
    expect(facts.suggestedActions[0]).toMatch(/^Place a new PO for 40 x GPU-INF-48G .*gates DMD-004/);
    expect(facts.suggestedActions.some((a) => a.startsWith("Expedite 1880 x DIMM-64G"))).toBe(true);
    expect(facts.suggestedActions.at(-1)).toMatch(/^Record allocation decisions for 6 demand line/);
  });

  it("reports what changed since the previous review", () => {
    expect(compareFacts(facts, null)).toBeNull();
    const previous: ReviewFacts = {
      ...facts,
      valueAtRisk: facts.valueAtRisk - 1000,
      skusShort: 3,
      linesAtRisk: facts.linesAtRisk.filter((l) => l.demandId !== "DMD-004").concat({ demandId: "DMD-006", daysLate: 2, gatingSkus: [], decided: false })
    };
    expect(compareFacts(facts, previous)).toEqual({
      valueAtRisk: 1000,
      skusShort: 1,
      linesAtRisk: 0,
      newlyAtRisk: ["DMD-004"],
      noLongerAtRisk: ["DMD-006"]
    });
  });

  it("has a deterministic fallback summary naming the worst line and an action", () => {
    const text = fallbackSummary(facts, null);
    expect(text).toMatch(/2 of 6 demand lines on time/);
    expect(text).toMatch(/DMD-004 is 64 days late, gated by GPU-INF-48G/);
    expect(text).toMatch(/Place a new PO for 40 x GPU-INF-48G/);
    expect(text).toMatch(/First review/);
  });

  it("describes the change since the last review in words", () => {
    expect(describeChange(null)).toBe("First review, no baseline yet.");
    expect(describeChange(compareFacts(facts, facts))).toBe("No change since the last review.");
    expect(
      describeChange({ valueAtRisk: -2500, skusShort: 1, linesAtRisk: 0, newlyAtRisk: ["DMD-004"], noLongerAtRisk: [] })
    ).toBe("value at risk down $2,500; parts short +1; newly at risk: DMD-004.");
  });
});

describe("review storage", () => {
  it("stores reviews newest first with their facts", () => {
    const repo = new PlanRepo(memorySql());
    repo.ensureSchema();
    const facts = buildReviewFacts(SEED, []);
    const a = repo.insertReview({ trigger: "weekly", summary: "a", summarySource: "fallback", facts, change: null });
    const b = repo.insertReview({ trigger: "manual", summary: "b", summarySource: "llm", facts, change: compareFacts(facts, facts) });
    const list = repo.listReviews();
    expect(list.map((r) => r.id)).toEqual([b.id, a.id]);
    expect(list[0]).toMatchObject({ trigger: "manual", summarySource: "llm", change: { valueAtRisk: 0 } });
    expect(list[1].facts.valueAtRisk).toBe(961440);
  });
});
