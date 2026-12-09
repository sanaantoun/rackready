import { describe, expect, it } from "vitest";
import { SEED } from "../src/data/seed";
import { capacityTimeline } from "../src/capacity";
import { checkRationale, draftDecision } from "../src/decisions";
import { PlanRepo } from "../src/db/repo";
import { resolveRequest } from "../src/tools";
import { simulateAllocation } from "../src/domain";
import { memorySql } from "./helpers/sql";

describe("capacity timeline", () => {
  it("shows each undecided line's best option as a planned window", () => {
    const tl = capacityTimeline(SEED);
    const apac = tl.integrators.find((g) => g.integratorId === "INT-APAC")!;
    expect(apac.backlogUntil).toBe("2026-12-21"); // 12 racks at 6/week
    const dmd006 = apac.bars.find((b) => b.demandId === "DMD-006")!;
    expect(dmd006).toMatchObject({ kind: "planned", start: "2027-02-28", end: "2027-03-07", onTime: true, slackDays: 17 });
    expect(tl.until > dmd006.end).toBe(true);
  });

  it("shows booked windows solid and moves the competing line", () => {
    const repo = new PlanRepo(memorySql());
    repo.ensureSchema();
    repo.seed(SEED);
    const d = repo.loadPlanData();
    const dec = repo.insertDecision(draftDecision(d, resolveRequest(d, { demandId: "DMD-005" }), "L11:INT-APAC", ""));
    const apac = capacityTimeline(repo.loadPlanData()).integrators.find((g) => g.integratorId === "INT-APAC")!;
    expect(apac.bars.find((b) => b.demandId === "DMD-005")).toMatchObject({ kind: "booked", decisionId: dec.id, start: "2027-03-05" });
    expect(apac.bars.find((b) => b.demandId === "DMD-006")).toMatchObject({ kind: "planned", start: "2027-03-12", slackDays: 5 });
  });
});

describe("rationale check", () => {
  const req = resolveRequest(SEED, { demandId: "DMD-005" });
  const sim = simulateAllocation(SEED, req);
  const opt = (id: string) => sim.options.find((o) => o.id === id)!;
  const ctx = {
    cheapest: sim.options.reduce((m, o) => (o.cost.total < m.cost.total ? o : m)),
    earliest: sim.options.reduce((m, o) => (o.liveReady < m.liveReady ? o : m)),
    recommendedId: sim.recommendation.id
  };

  it("flags 'meets the due date' on a late option (the case seen live)", () => {
    const late = opt("L11:INT-APAC");
    expect(late.onTime).toBe(false);
    const issues = checkRationale("Selected for its cost-effectiveness and ability to meet the due date.", late, ctx);
    expect(issues.join(" ")).toContain("days late");
    const direct = opt("DIRECT");
    const both = checkRationale("Selected for its cost-effectiveness and ability to meet the due date.", direct, ctx);
    expect(both).toHaveLength(2); // late, and not the cheapest
  });

  it("does not flag honest notes", () => {
    const late = opt("L11:INT-APAC");
    expect(checkRationale("Least late option; no option meets the due date.", late, ctx)).toEqual([]);
    expect(checkRationale("Planner prefers a single shipment.", late, ctx)).toEqual([]);
  });

  it("flags a false 'cheapest' claim", () => {
    const pricey = [...sim.options].sort((a, b) => b.cost.total - a.cost.total)[0];
    expect(checkRationale("This is the cheapest option.", pricey, ctx).join(" ")).toContain("costs");
  });

  it("puts rank and cheapest on the draft", () => {
    const draft = draftDecision(SEED, req, "DIRECT", "");
    expect(draft.optionCount).toBe(sim.options.length);
    expect(draft.rank).toBeGreaterThan(0);
    expect(sim.options.map((o) => o.id)).toContain(draft.cheapestOptionId);
  });
});
