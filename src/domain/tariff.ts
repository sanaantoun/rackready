import { getIntegrator, PlanInputError, rackHardwareValue } from "./bom";
import { tariffApplies } from "./options";
import type { PlanData } from "./types";

export interface LaneCost {
  integratorId: string;
  baselinePerRack: number;
  scenarioPerRack: number;
}

export interface TariffLaneResult {
  configId: string;
  regionId: string;
  hardwareValuePerRack: number;
  lanes: LaneCost[];
  cheapestBaseline: string;
  cheapestScenario: string;
  switchesIntegrator: boolean;
}

export interface TariffScenarioResult {
  integratorId: string;
  tariffPct: number;
  assumption: string;
  lanes: TariffLaneResult[];
  /** Cost impact on current open demand if it stays with this integrator. */
  demandImpact: {
    demandId: string;
    regionId: string;
    configId: string;
    qty: number;
    addedCost: number;
    cheapestScenario: string;
  }[];
  totalAddedCostOnDemand: number;
  lanesThatSwitch: number;
}

/** Landed cost per rack through an integrator: integration fee + freight + tariff. */
function landedPerRack(d: PlanData, integratorId: string, configId: string, regionId: string, tariffPct: number): number | null {
  const integ = getIntegrator(d, integratorId);
  const lane = integ.shipping[regionId];
  if (!lane) return null;
  const tariff = tariffApplies(integ.homeRegion, regionId)
    ? rackHardwareValue(d, configId) * (tariffPct / 100)
    : 0;
  return Math.round(integ.costPerRack + lane.freightPerRack + tariff);
}

/**
 * What-if: a tariff of tariffPct% on hardware value applies to racks one
 * integrator ships into regions other than its home region. Compare landed
 * cost per rack for every config x region lane against the baseline (no tariff).
 */
export function runTariffScenario(d: PlanData, integratorId: string, tariffPct: number): TariffScenarioResult {
  getIntegrator(d, integratorId);
  if (!Number.isFinite(tariffPct) || tariffPct < 0 || tariffPct > 200) {
    throw new PlanInputError(`tariffPct must be between 0 and 200, got ${tariffPct}`);
  }

  const lanes: TariffLaneResult[] = [];
  for (const rack of d.racks) {
    for (const region of d.regions) {
      const costs: LaneCost[] = [];
      for (const integ of d.integrators) {
        const baseline = landedPerRack(d, integ.id, rack.id, region.id, 0);
        const scenario = landedPerRack(d, integ.id, rack.id, region.id, integ.id === integratorId ? tariffPct : 0);
        if (baseline !== null && scenario !== null) {
          costs.push({ integratorId: integ.id, baselinePerRack: baseline, scenarioPerRack: scenario });
        }
      }
      const cheapest = (key: "baselinePerRack" | "scenarioPerRack") =>
        costs.reduce((m, c) => (c[key] < m[key] ? c : m)).integratorId;
      const cheapestBaseline = cheapest("baselinePerRack");
      const cheapestScenario = cheapest("scenarioPerRack");
      lanes.push({
        configId: rack.id,
        regionId: region.id,
        hardwareValuePerRack: rackHardwareValue(d, rack.id),
        lanes: costs,
        cheapestBaseline,
        cheapestScenario,
        switchesIntegrator: cheapestBaseline !== cheapestScenario
      });
    }
  }

  const demandImpact = d.demand.map((dm) => {
    const lane = lanes.find((l) => l.configId === dm.configId && l.regionId === dm.regionId)!;
    const c = lane.lanes.find((x) => x.integratorId === integratorId);
    return {
      demandId: dm.id,
      regionId: dm.regionId,
      configId: dm.configId,
      qty: dm.qty,
      addedCost: c ? (c.scenarioPerRack - c.baselinePerRack) * dm.qty : 0,
      cheapestScenario: lane.cheapestScenario
    };
  });

  return {
    integratorId,
    tariffPct,
    assumption:
      "Tariff is applied to rack hardware value on shipments from the integrator into regions other than its home region. Other integrators unchanged.",
    lanes,
    demandImpact,
    totalAddedCostOnDemand: demandImpact.reduce((s, x) => s + x.addedCost, 0),
    lanesThatSwitch: lanes.filter((l) => l.switchesIntegrator).length
  };
}
