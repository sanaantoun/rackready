import { maxDate, diffDays } from "./dates";
import { buildOptions, rankOptions, type FulfilmentOption } from "./options";
import { stepExplode, stepMaterials, withDemandMatch, type ReadinessRequest } from "./readiness";
import type { ISODate, PlanData } from "./types";

export interface AllocationSimulation {
  request: ReadinessRequest;
  materialReady: ISODate;
  gatingSkus: string[];
  options: FulfilmentOption[]; // ranked, includes best split if any
  recommendation: FulfilmentOption;
  cheapestTotal: number;
}

/**
 * Best way to split qty racks across two integrators (every k / qty-k split),
 * ranked with the same rule as single-path options.
 */
export function bestSplit(
  d: PlanData,
  req: ReadinessRequest,
  materialReady: ISODate,
  tariffPct?: Record<string, number>
): FulfilmentOption | null {
  const integrators = d.integrators.filter((i) => i.shipping[req.regionId]);
  if (integrators.length < 2 || req.qty < 2) return null;
  const [a, b] = integrators;
  const optionFor = (integratorId: string, qty: number) =>
    buildOptions(d, { ...req, qty, materialReady, tariffPct }).find(
      (o) => o.integratorId === integratorId
    )!;

  const candidates: FulfilmentOption[] = [];
  for (let k = 1; k < req.qty; k++) {
    const oa = optionFor(a.id, k);
    const ob = optionFor(b.id, req.qty - k);
    const liveReady = maxDate(oa.liveReady, ob.liveReady);
    const slackDays = diffDays(liveReady, req.dueDate);
    const total = oa.cost.total + ob.cost.total;
    candidates.push({
      id: `SPLIT:${a.id}=${k},${b.id}=${req.qty - k}`,
      kind: "split",
      allocation: { [a.id]: k, [b.id]: req.qty - k },
      label: `Split: ${k} racks at ${a.name}, ${req.qty - k} at ${b.name}`,
      qty: req.qty,
      materialReady,
      l10Complete: oa.l10Complete,
      integrationStart: oa.integrationStart < ob.integrationStart ? oa.integrationStart : ob.integrationStart,
      liveReady,
      dueDate: req.dueDate,
      slackDays,
      onTime: slackDays >= 0,
      cost: {
        integration: oa.cost.integration + ob.cost.integration,
        freight: oa.cost.freight + ob.cost.freight,
        tariff: oa.cost.tariff + ob.cost.tariff,
        total,
        perRack: Math.round(total / req.qty)
      },
      notes: [
        "Uses both integrators' capacity in parallel; two shipments to manage",
        ...[...oa.notes, ...ob.notes].filter((n) => n.startsWith("Integrator already booked"))
      ],
      bookings: [...(oa.bookings ?? []), ...(ob.bookings ?? [])]
    });
  }
  return rankOptions(candidates)[0];
}

/** Compare direct ship vs L11 at each integrator vs the best split, for one request. */
export function simulateAllocation(d: PlanData, request: ReadinessRequest): AllocationSimulation {
  const req = withDemandMatch(d, request);
  const bom = stepExplode(d, req);
  const { materials } = stepMaterials(d, req, bom);
  const options = buildOptions(d, { ...req, materialReady: materials.materialReady });
  const split = bestSplit(d, req, materials.materialReady);
  if (split) options.push(split);
  const ranked = rankOptions(options);
  return {
    request: req,
    materialReady: materials.materialReady,
    gatingSkus: materials.gating.map((g) => g.sku),
    options: ranked,
    recommendation: ranked[0],
    cheapestTotal: Math.min(...ranked.map((o) => o.cost.total))
  };
}
