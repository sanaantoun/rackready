import type { Integrator, Part, PlanData, RackConfig, Region } from "./types";

export class PlanInputError extends Error {}

function lookup<T>(items: T[], key: (t: T) => string, id: string, kind: string): T {
  const found = items.find((t) => key(t) === id);
  if (!found) {
    throw new PlanInputError(
      `Unknown ${kind} "${id}". Valid values: ${items.map(key).join(", ")}`
    );
  }
  return found;
}

export const getRack = (d: PlanData, id: string): RackConfig =>
  lookup(d.racks, (r) => r.id, id, "rack config");
export const getRegion = (d: PlanData, id: string): Region =>
  lookup(d.regions, (r) => r.id, id, "region");
export const getIntegrator = (d: PlanData, id: string): Integrator =>
  lookup(d.integrators, (i) => i.id, id, "integrator");
export const getPart = (d: PlanData, sku: string): Part =>
  lookup(d.parts, (p) => p.sku, sku, "part");

export interface BomExplosion {
  configId: string;
  racks: number;
  nodes: { assemblyId: string; name: string; qty: number }[];
  parts: { sku: string; qty: number }[];
}

/** Flatten rack config -> L10 nodes -> parts, multiplied by rack quantity. */
export function explodeBom(d: PlanData, configId: string, racks: number): BomExplosion {
  if (!Number.isInteger(racks) || racks <= 0) {
    throw new PlanInputError(`Rack quantity must be a positive integer, got ${racks}`);
  }
  const rack = getRack(d, configId);
  const partQty = new Map<string, number>();
  const nodes: BomExplosion["nodes"] = [];
  const add = (sku: string, qty: number) => {
    getPart(d, sku); // validates
    partQty.set(sku, (partQty.get(sku) ?? 0) + qty);
  };

  for (const line of rack.bom) {
    const assembly = d.assemblies.find((a) => a.id === line.item);
    if (assembly) {
      const nodeQty = line.qty * racks;
      nodes.push({ assemblyId: assembly.id, name: assembly.name, qty: nodeQty });
      for (const sub of assembly.bom) add(sub.item, sub.qty * nodeQty);
    } else {
      add(line.item, line.qty * racks);
    }
  }

  return {
    configId,
    racks,
    nodes,
    parts: [...partQty].map(([sku, qty]) => ({ sku, qty }))
  };
}

/** Hardware (parts) value of one rack, USD. */
export function rackHardwareValue(d: PlanData, configId: string): number {
  return explodeBom(d, configId, 1).parts.reduce(
    (sum, l) => sum + l.qty * getPart(d, l.sku).unitCost,
    0
  );
}
