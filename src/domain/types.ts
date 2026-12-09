/**
 * RackReady domain model. All data is synthetic.
 *
 * Flow modelled: components -> L10 (server node built by the ODM) -> L11 (full
 * rack integration at an integrator) -> shipped to a demand region.
 * Alternative "direct ship": L10 nodes ship loose to the region and are racked
 * on site.
 */

export type ISODate = string; // "YYYY-MM-DD"

export type PartCategory =
  | "cpu"
  | "memory"
  | "storage"
  | "accelerator"
  | "network"
  | "power"
  | "mechanical"
  | "cabling";

export interface Part {
  sku: string;
  description: string;
  category: PartCategory;
  supplier: string;
  onHand: number;
  leadTimeDays: number;
  unitCost: number; // USD
}

export interface InboundSupply {
  poNumber: string;
  sku: string;
  qty: number;
  eta: ISODate;
}

export interface BomLine {
  /** Part SKU or assembly id */
  item: string;
  qty: number;
}

/** L10 server node built by the ODM from parts. */
export interface Assembly {
  id: string;
  name: string;
  bom: BomLine[]; // parts only
}

/** L11 rack configuration: assemblies plus rack-level parts. */
export interface RackConfig {
  id: string;
  name: string;
  description: string;
  bom: BomLine[]; // assemblies and parts
}

export interface Integrator {
  id: string;
  name: string;
  location: string;
  homeRegion: string;
  capacityRacksPerWeek: number;
  backlogRacks: number; // already committed work ahead of new orders
  costPerRack: number; // integration labour + test, USD
  l10ToIntegratorDays: number; // transit of built nodes from L10 to this integrator
  shipping: Record<string, { transitDays: number; freightPerRack: number }>;
}

export interface Region {
  id: string;
  name: string;
  /** Direct ship: loose nodes from L10, racked and cabled on site. */
  directShip: {
    transitDays: number;
    freightPerRack: number; // per rack-equivalent of loose nodes + rack parts
    onsiteCostPerRack: number;
    onsiteBaseDays: number; // mobilisation + site prep
    onsiteRacksPerWeek: number;
  };
}

export interface DemandLine {
  id: string;
  regionId: string;
  configId: string;
  qty: number; // racks
  dueDate: ISODate; // racks live-ready in region
}

export interface PlanData {
  asOf: ISODate;
  l10BuildDays: number;
  parts: Part[];
  inbound: InboundSupply[];
  assemblies: Assembly[];
  racks: RackConfig[];
  integrators: Integrator[];
  regions: Region[];
  demand: DemandLine[];
  /** Integrator capacity held by approved decisions (latest per demand line). */
  reservations?: Reservation[];
}

/** Integration window an option would occupy at an integrator: [start, end). */
export interface Booking {
  integratorId: string;
  racks: number;
  start: ISODate;
  end: ISODate;
}

/** A booking held by an approved decision. Other orders at that integrator must fit around it. */
export interface Reservation extends Booking {
  decisionId: string;
  demandId: string | null;
  /** The decision's verdict when approved (for display). */
  liveReady?: ISODate;
  slackDays?: number;
  onTime?: boolean;
}
