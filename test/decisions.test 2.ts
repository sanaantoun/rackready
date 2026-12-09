import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { SEED } from "../src/data/seed";
import { draftDecision, findOption } from "../src/decisions";
import { PlanRepo, type Sql } from "../src/db/repo";
import { resolveRequest } from "../src/tools";
import { simulateAllocation } from "../src/domain";

/** Adapter from node:sqlite to the agent's this.sql tagged template. */
function memorySql(): Sql {
  const db = new DatabaseSync(":memory:");
  return ((strings: TemplateStringsArray, ...values: unknown[]) => {
    const stmt = db.prepare(strings.join("?"));
    return /^\s*(SELECT|WITH)/i.test(strings[0]) ? stmt.all(...(values as never[])) : (stmt.run(...(values as never[])), []);
  }) as Sql;
}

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
