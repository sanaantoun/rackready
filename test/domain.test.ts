import { describe, expect, it } from "vitest";
import {
  addDays,
  buildOptions,
  checkMaterials,
  checkReadiness,
  diffDays,
  explodeBom,
  PlanInputError,
  rankOptions,
  rackHardwareValue,
  runTariffScenario,
  shortageReport,
  simulateAllocation,
  bestSplit,
  type FulfilmentOption,
  type PlanData
} from "../src/domain";
import { SEED } from "../src/data/seed";

/** Tiny hand-checkable plan. One rack = 2 nodes x 2 P1 + 1 P2 => 4 P1, 1 P2. */
function fixture(): PlanData {
  return {
    asOf: "2027-01-01",
    l10BuildDays: 5,
    parts: [
      { sku: "P1", description: "Part 1", category: "cpu", supplier: "S", onHand: 10, leadTimeDays: 30, unitCost: 100 },
      { sku: "P2", description: "Part 2", category: "memory", supplier: "S", onHand: 0, leadTimeDays: 20, unitCost: 50 }
    ],
    inbound: [{ poNumber: "PO-1", sku: "P2", qty: 8, eta: "2027-01-10" }],
    assemblies: [{ id: "N1", name: "Node 1", bom: [{ item: "P1", qty: 2 }] }],
    racks: [{ id: "R1", name: "Rack 1", description: "", bom: [{ item: "N1", qty: 2 }, { item: "P2", qty: 1 }] }],
    integrators: [
      {
        id: "I1",
        name: "Int 1",
        location: "X",
        homeRegion: "RA",
        capacityRacksPerWeek: 2,
        backlogRacks: 0,
        costPerRack: 1000,
        l10ToIntegratorDays: 0,
        shipping: { RA: { transitDays: 2, freightPerRack: 100 }, RB: { transitDays: 10, freightPerRack: 500 } }
      }
    ],
    regions: [
      { id: "RA", name: "Region A", directShip: { transitDays: 1, freightPerRack: 50, onsiteCostPerRack: 3000, onsiteBaseDays: 2, onsiteRacksPerWeek: 1 } },
      { id: "RB", name: "Region B", directShip: { transitDays: 8, freightPerRack: 400, onsiteCostPerRack: 3500, onsiteBaseDays: 2, onsiteRacksPerWeek: 1 } }
    ],
    demand: []
  };
}

describe("dates", () => {
  it("adds and diffs days across month and year boundaries", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(diffDays("2027-01-01", "2027-03-01")).toBe(59);
  });
});

describe("BOM explosion", () => {
  it("flattens rack -> L10 node -> parts and multiplies by rack qty", () => {
    const bom = explodeBom(fixture(), "R1", 2);
    expect(bom.nodes).toEqual([{ assemblyId: "N1", name: "Node 1", qty: 4 }]);
    expect(bom.parts).toEqual([
      { sku: "P1", qty: 8 },
      { sku: "P2", qty: 2 }
    ]);
  });

  it("rejects unknown configs with the list of valid ids", () => {
    expect(() => explodeBom(fixture(), "NOPE", 1)).toThrow(PlanInputError);
    expect(() => explodeBom(fixture(), "NOPE", 1)).toThrow(/Valid values: R1/);
  });

  it("rejects non-positive quantities", () => {
    expect(() => explodeBom(fixture(), "R1", 0)).toThrow(PlanInputError);
  });

  it("computes rack hardware value from part costs", () => {
    expect(rackHardwareValue(fixture(), "R1")).toBe(4 * 100 + 1 * 50);
  });

  it("seed rack configs all explode against known parts", () => {
    for (const r of SEED.racks) expect(explodeBom(SEED, r.id, 1).parts.length).toBeGreaterThan(5);
  });
});

describe("material check", () => {
  it("classifies on-hand, inbound, late and short", () => {
    const d = fixture();
    const onTime = checkMaterials(d, [{ sku: "P1", qty: 8 }, { sku: "P2", qty: 2 }], "2027-01-15");
    expect(onTime.lines.map((l) => l.status)).toEqual(["on-hand", "inbound"]);
    expect(onTime.materialReady).toBe("2027-01-10");
    expect(onTime.gating.map((g) => g.sku)).toEqual(["P2"]);

    const late = checkMaterials(d, [{ sku: "P2", qty: 2 }], "2027-01-05");
    expect(late.lines[0].status).toBe("late");

    const short = checkMaterials(d, [{ sku: "P2", qty: 10 }], "2027-03-01");
    expect(short.lines[0]).toMatchObject({ status: "short", shortfall: 2, coverDate: "2027-01-21" });
  });
});

describe("fulfilment options", () => {
  const req = { configId: "R1", qty: 2, regionId: "RA", dueDate: "2027-01-31", materialReady: "2027-01-10" };

  it("computes L11 and direct-ship timelines and costs", () => {
    const [l11, direct] = buildOptions(fixture(), req);
    // L10 done 01-15, integrate 1 week (cap 2/wk) -> ship 01-22, +2 transit
    expect(l11).toMatchObject({ kind: "l11", l10Complete: "2027-01-15", liveReady: "2027-01-24", onTime: true, slackDays: 7 });
    expect(l11.cost).toMatchObject({ integration: 2000, freight: 200, tariff: 0, total: 2200 });
    // Arrive 01-16, +2 base days + 2 weeks on site (1 rack/wk)
    expect(direct).toMatchObject({ kind: "direct-ship", liveReady: "2027-02-01", onTime: false });
    expect(direct.cost.total).toBe(2 * 3000 + 2 * 50);
  });

  it("waits for integrator backlog", () => {
    const d = fixture();
    d.integrators[0].backlogRacks = 6; // 3 weeks of work ahead
    const [l11] = buildOptions(d, req);
    expect(l11.integrationStart).toBe("2027-01-22");
  });

  it("applies tariff only on cross-region shipments", () => {
    const d = fixture();
    const home = buildOptions(d, { ...req, tariffPct: { I1: 25 } })[0];
    const cross = buildOptions(d, { ...req, regionId: "RB", tariffPct: { I1: 25 } })[0];
    expect(home.cost.tariff).toBe(0);
    expect(cross.cost.tariff).toBe(Math.round(2 * 450 * 0.25));
  });

  it("ranks on-time options by cost, late options by lateness", () => {
    const mk = (id: string, onTime: boolean, total: number, liveReady: string) =>
      ({ id, onTime, liveReady, cost: { total } }) as FulfilmentOption;
    expect(rankOptions([mk("a", true, 300, "2027-01-05"), mk("b", true, 100, "2027-01-09"), mk("c", false, 50, "2027-02-01")]).map((o) => o.id)).toEqual(["b", "a", "c"]);
    expect(rankOptions([mk("x", false, 100, "2027-03-01"), mk("y", false, 900, "2027-02-01")]).map((o) => o.id)).toEqual(["y", "x"]);
  });
});

describe("shortage report", () => {
  it("gives earlier-due demand first claim on supply", () => {
    const d = fixture();
    d.demand = [
      { id: "LATE-DUE", regionId: "RA", configId: "R1", qty: 2, dueDate: "2027-03-01" }, // needs 8 P1
      { id: "EARLY-DUE", regionId: "RA", configId: "R1", qty: 2, dueDate: "2027-02-01" } // needs 8 P1
    ];
    const r = shortageReport(d);
    const byId = Object.fromEntries(r.demand.map((x) => [x.demandId, x]));
    expect(byId["EARLY-DUE"].gatingSkus).not.toContain("P1");
    expect(byId["LATE-DUE"].status).toBe("short");
    const p1 = r.shortages.find((s) => s.sku === "P1")!;
    expect(p1).toMatchObject({ uncoveredQty: 6, impactedDemand: ["LATE-DUE"], newPoEta: "2027-01-31" });
  });

  it("on seed data, accelerators are the critical shortage", () => {
    const r = shortageReport(SEED);
    expect(r.shortages[0]).toMatchObject({ sku: "GPU-INF-48G", severity: "critical" });
    expect(r.totals.demandLines).toBe(SEED.demand.length);
  });
});

describe("readiness check (seed)", () => {
  it("EU compute order is on time; EU inference order is gated by accelerators", () => {
    const eu = checkReadiness(SEED, { configId: "RK-CMP-48", qty: 4, regionId: "EU-CENTRAL", dueDate: "2027-02-01" });
    expect(eu.canMeetDueDate).toBe(true);
    expect(eu.request.demandId).toBe("DMD-003");

    const ai = checkReadiness(SEED, { configId: "RK-AI-42", qty: 3, regionId: "EU-CENTRAL", dueDate: "2027-03-15" });
    expect(ai.canMeetDueDate).toBe(false);
    expect(ai.materials.gating.map((g) => g.sku)).toContain("GPU-INF-48G");
  });

  it("plans a new request behind earlier-due open demand", () => {
    const r = checkReadiness(SEED, { configId: "RK-STO-42", qty: 1, regionId: "APAC-SG", dueDate: "2027-03-10" });
    expect(r.request.demandId).toBeUndefined();
    expect(r.plannedBehind).toContain("DMD-002");
    expect(r.plannedBehind).not.toContain("DMD-006"); // due later
  });

  it("validates inputs", () => {
    expect(() => checkReadiness(SEED, { configId: "RK-CMP-48", qty: 1, regionId: "MARS", dueDate: "2027-02-01" })).toThrow(/Unknown region/);
    expect(() => checkReadiness(SEED, { configId: "RK-CMP-48", qty: 1, regionId: "NA-EAST", dueDate: "Feb 1" })).toThrow(/YYYY-MM-DD/);
  });
});

describe("tariff scenario (seed)", () => {
  it("0% changes nothing", () => {
    const r = runTariffScenario(SEED, "INT-APAC", 0);
    expect(r.totalAddedCostOnDemand).toBe(0);
    expect(r.lanesThatSwitch).toBe(0);
  });

  it("leaves home-region lanes untouched and can flip the cheapest integrator", () => {
    const r = runTariffScenario(SEED, "INT-APAC", 25);
    const home = r.lanes.filter((l) => l.regionId === "APAC-SG");
    for (const l of home) {
      const c = l.lanes.find((x) => x.integratorId === "INT-APAC")!;
      expect(c.scenarioPerRack).toBe(c.baselinePerRack);
    }
    expect(r.lanesThatSwitch).toBeGreaterThan(0);
    expect(r.totalAddedCostOnDemand).toBeGreaterThan(0);
  });

  it("rejects unknown integrators and bad percentages", () => {
    expect(() => runTariffScenario(SEED, "INT-NOPE", 10)).toThrow(/Unknown integrator/);
    expect(() => runTariffScenario(SEED, "INT-APAC", -5)).toThrow(PlanInputError);
  });
});

describe("allocation simulation", () => {
  it("splitting across two integrators beats either one alone when capacity is the bottleneck", () => {
    const d = fixture();
    d.integrators[0].capacityRacksPerWeek = 1;
    d.integrators.push({ ...d.integrators[0], id: "I2", name: "Int 2" });
    const req = { configId: "R1", qty: 2, regionId: "RA", dueDate: "2027-01-31" };
    const split = bestSplit(d, req, "2027-01-10")!;
    expect(split.allocation).toEqual({ I1: 1, I2: 1 });
    // Each builds 1 rack in 1 week: L10 done 01-15 -> ship 01-22 -> live 01-24 (alone: 2 weeks -> 01-31)
    expect(split.liveReady).toBe("2027-01-24");

    const sim = simulateAllocation(d, req);
    expect(sim.options.map((o) => o.kind).sort()).toEqual(["direct-ship", "l11", "l11", "split"]);
    expect(sim.options[0].rank).toBe(1);
  });

  it("returns no split for a single rack", () => {
    const d = fixture();
    d.integrators.push({ ...d.integrators[0], id: "I2" });
    expect(bestSplit(d, { configId: "R1", qty: 1, regionId: "RA", dueDate: "2027-01-31" }, "2027-01-10")).toBeNull();
  });

  it("on seed data, compares direct ship, both integrators and a split", () => {
    const sim = simulateAllocation(SEED, { configId: "RK-CMP-48", qty: 6, regionId: "NA-EAST", dueDate: "2027-02-15" });
    expect(sim.request.demandId).toBe("DMD-001");
    expect(sim.options).toHaveLength(4);
    expect(sim.options.some((o) => o.kind === "split")).toBe(true);
  });
});
