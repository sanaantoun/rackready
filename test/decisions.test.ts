import { describe, expect, it } from "vitest";
import { SEED } from "../src/data/seed";
import { draftDecision, findOption } from "../src/decisions";
import { PlanRepo } from "../src/db/repo";
import { memorySql } from "./helpers/sql";
import { resolveRequest } from "../src/tools";
import { simulateAllocation } from "../src/domain";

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
