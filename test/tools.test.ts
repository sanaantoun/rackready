import { describe, expect, it } from "vitest";
import { createTools, resolveRequest } from "../src/tools";
import { SEED } from "../src/data/seed";
import { checkReadiness, PlanInputError, type ReadinessRequest } from "../src/domain";

const ctx = {
  loadPlan: () => structuredClone(SEED),
  saveScenario: () => "SCN-test",
  // Stand-in for the Workflow: same domain steps, run inline.
  runReadiness: async (request: ReadinessRequest) => ({
    status: "complete" as const,
    runId: "RDY-test",
    result: checkReadiness(SEED, request)
  })
};
// Tools are executed directly here; the AI SDK passes (args, options).
const run = (t: { execute?: unknown }, args: unknown) =>
  (t.execute as (a: unknown, o: unknown) => Promise<Record<string, unknown>>)(args, {});

describe("resolveRequest", () => {
  it("fills a request from a demand line id", () => {
    expect(resolveRequest(SEED, { demandId: "DMD-002" })).toEqual({
      configId: "RK-STO-42",
      qty: 4,
      regionId: "NA-EAST",
      dueDate: "2027-03-01",
      demandId: "DMD-002"
    });
  });

  it("names the missing fields for a new order", () => {
    expect(() => resolveRequest(SEED, { configId: "RK-AI-42" })).toThrow(/Missing qty, regionId, dueDate/);
    expect(() => resolveRequest(SEED, { demandId: "DMD-999" })).toThrow(PlanInputError);
  });
});

describe("chat tools", () => {
  const tools = createTools(ctx);

  it("simulateAllocation by demand id leads with a due-date verdict", async () => {
    const out = await run(tools.simulateAllocation, { demandId: "DMD-003" });
    expect(out.summary).toMatch(/^Due date MET for 4 x RK-CMP-48 to EU-CENTRAL/);
    expect((out.options as unknown[]).length).toBe(4);
  });

  it("checkMaterialReadiness reports gating parts and ranked options", async () => {
    const out = await run(tools.checkMaterialReadiness, { demandId: "DMD-004" });
    expect(out.runId).toBe("RDY-test");
    expect(out.summary).toMatch(/^Due date NOT MET .*GPU-INF-48G/);
    expect((out.partsAtRisk as { sku: string }[]).map((p) => p.sku)).toContain("GPU-INF-48G");
  });

  it("returns bad input as an error object, not a thrown error", async () => {
    const out = await run(tools.simulateAllocation, { configId: "RK-AI-42" });
    expect(out.error).toMatch(/Missing/);
  });

  it("accepts numbers sent as strings (Llama does this)", () => {
    const parsed = (tools.getShortageReport.inputSchema as unknown as { parse: (v: unknown) => unknown }).parse({ limit: "10" });
    expect(parsed).toEqual({ limit: 10 });
  });

  it("tariff scenario reports added cost and saves a scenario", async () => {
    const out = await run(tools.runTariffScenario, { integratorId: "INT-APAC", tariffPct: 25 });
    expect(out.scenarioId).toBe("SCN-test");
    expect(out.summary).toMatch(/25% tariff on INT-APAC adds \$/);
  });
});
