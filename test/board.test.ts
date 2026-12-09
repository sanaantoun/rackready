import { describe, expect, it } from "vitest";
import { SEED } from "../src/data/seed";
import { demandBoard } from "../src/board";
import type { DecisionView } from "../src/decisions";

describe("demand board", () => {
  it("lists every demand line by due date with a verdict and gating parts", () => {
    const rows = demandBoard(SEED, []);
    expect(rows.map((r) => r.demandId)).toEqual(["DMD-003", "DMD-001", "DMD-005", "DMD-002", "DMD-004", "DMD-006"]);
    const byId = Object.fromEntries(rows.map((r) => [r.demandId, r]));
    expect(byId["DMD-003"].onTime).toBe(true);
    expect(byId["DMD-004"].onTime).toBe(false);
    expect(byId["DMD-004"].gatingSkus).toContain("GPU-INF-48G");
    expect(rows.every((r) => r.decision === null)).toBe(true);
  });

  it("shows the latest decision per demand line", () => {
    const dec = (id: string, optionId: string) =>
      ({ id, demandId: "DMD-003", optionId, optionLabel: optionId, liveReady: "2027-01-27", onTime: true }) as DecisionView;
    // newest first, as the repo returns them
    const rows = demandBoard(SEED, [dec("DEC-2", "L11:INT-AMER"), dec("DEC-1", "L11:INT-APAC")]);
    expect(rows.find((r) => r.demandId === "DMD-003")?.decision).toMatchObject({ id: "DEC-2", optionId: "L11:INT-AMER" });
  });
});
