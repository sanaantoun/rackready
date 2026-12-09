import { describe, expect, it } from "vitest";
import { SEED } from "../src/data/seed";
import { draftDecision, findOption, reservationsFromDecisions } from "../src/decisions";
import { PlanRepo } from "../src/db/repo";
import { memorySql } from "./helpers/sql";
import { resolveRequest } from "../src/tools";
import { reservedRacks, simulateAllocation } from "../src/domain";

describe("decision drafts", () => {
  const req = resolveRequest(SEED, { demandId: "DMD-003" });

  it("matches loose option ids", () => {
    const { options } = simulateAllocation(SEED, req);
    expect(findOption(options, "direct")?.id).toBe("DIRECT");
    expect(findOption(options, "SPLIT")?.kind).toBe("split");
    expect(findOption(options, "INT-AMER")?.id).toBe("L11:INT-AMER");
  });

  it("flags whether the chosen option is the recommended one", () => {
    const best = draftDecision(SEED, req, simulateAllocation(SEED, req).recommendation.id, "best");
    expect(best.isRecommended).toBe(true);
    const direct = draftDecision(SEED, req, "DIRECT", "");
    expect(direct.isRecommended).toBe(false);
    expect(direct.rationale).toBe("No rationale given");
  });
});

describe("decision log repo", () => {
  it("stores decisions newest first and links a superseded decision", () => {
    const repo = new PlanRepo(memorySql());
    repo.ensureSchema();
    const req = resolveRequest(SEED, { demandId: "DMD-003" });
    const first = repo.insertDecision(draftDecision(SEED, req, "L11:INT-APAC", "cheapest"));
    const second = repo.insertDecision(draftDecision(SEED, req, "L11:INT-AMER", "closer to EU"));
    expect(first.supersedes).toBeNull();
    expect(second.supersedes).toBe(first.id);
    const list = repo.listDecisions();
    expect(list.map((d) => d.id)).toEqual([second.id, first.id]);
    expect(list[0]).toMatchObject({ demandId: "DMD-003", optionId: "L11:INT-AMER", rationale: "closer to EU" });
  });
});

describe("approved decisions reserve integrator capacity", () => {
  const setup = () => {
    const repo = new PlanRepo(memorySql());
    repo.ensureSchema();
    repo.seed(SEED);
    const opt = (demandId: string, optionId = "L11:INT-APAC") => {
      const d = repo.loadPlanData();
      return simulateAllocation(d, resolveRequest(d, { demandId })).options.find((o) => o.id === optionId)!;
    };
    const book = (demandId: string, optionId: string) => {
      const d = repo.loadPlanData();
      return repo.insertDecision(draftDecision(d, resolveRequest(d, { demandId }), optionId, "test"));
    };
    return { repo, opt, book };
  };

  it("stores the integrator window with the decision", () => {
    const { repo, book } = setup();
    const dec = book("DMD-005", "L11:INT-APAC");
    expect(dec.bookings).toEqual([{ integratorId: "INT-APAC", racks: 2, start: "2027-03-05", end: "2027-03-12" }]);
    expect(reservedRacks(repo.loadPlanData(), "INT-APAC")).toBe(2);
  });

  it("pushes an overlapping line back at the same integrator", () => {
    const { opt, book } = setup();
    const before = opt("DMD-006");
    expect(before.integrationStart).toBe("2027-02-28");
    const dec = book("DMD-005", "L11:INT-APAC");
    const after = opt("DMD-006");
    expect(after.integrationStart).toBe("2027-03-12");
    expect(after.slackDays).toBe(before.slackDays - 12);
    expect(after.notes.join(" ")).toContain(`approved decision ${dec.id} (DMD-005)`);
  });

  it("does not count a line's own decision against it, and a newer decision replaces the old booking", () => {
    const { repo, opt, book } = setup();
    const own = opt("DMD-005");
    book("DMD-005", "L11:INT-APAC");
    expect(opt("DMD-005").liveReady).toBe(own.liveReady);
    book("DMD-005", "DIRECT"); // supersedes: releases Integrator A
    expect(reservationsFromDecisions(repo.listDecisions())).toEqual([]);
    expect(opt("DMD-006").integrationStart).toBe("2027-02-28");
  });

  it("split decisions book both integrators", () => {
    const { book } = setup();
    const dec = book("DMD-003", "SPLIT");
    expect(dec.bookings.map((b) => b.integratorId).sort()).toEqual(["INT-AMER", "INT-APAC"]);
  });
});

describe("knock-on effects", () => {
  it("warns which undecided lines a booking pushes back", () => {
    const repo = new PlanRepo(memorySql());
    repo.ensureSchema();
    repo.seed(SEED);
    const d = repo.loadPlanData();
    const draft = draftDecision(d, resolveRequest(d, { demandId: "DMD-005" }), "L11:INT-APAC", "");
    expect(draft.knockOn).toEqual([
      expect.objectContaining({ demandId: "DMD-006", daysLater: 12, becomesLate: false })
    ]);
    // Once DMD-006 has its own decision, it holds its slot and is not reported.
    repo.insertDecision(draftDecision(d, resolveRequest(d, { demandId: "DMD-006" }), "L11:INT-APAC", ""));
    const d2 = repo.loadPlanData();
    const draft2 = draftDecision(d2, resolveRequest(d2, { demandId: "DMD-005" }), "L11:INT-APAC", "");
    expect(draft2.knockOn).toEqual([]);
    expect(draft2.liveReady > draft.liveReady).toBe(true); // DMD-005 now waits for DMD-006's slot instead
  });
});
