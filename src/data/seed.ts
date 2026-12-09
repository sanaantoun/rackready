/**
 * SYNTHETIC SEED DATA. Every part, supplier, integrator, cost and date below is
 * invented for this demo and does not describe any real company or program.
 */
import type { PlanData } from "../domain/types";

export const SEED: PlanData = {
  asOf: "2026-12-07",
  l10BuildDays: 10,

  // ── Parts (30) ────────────────────────────────────────────────────────
  parts: [
    // CPU
    { sku: "CPU-96C", description: "96-core server CPU", category: "cpu", supplier: "Synthetic Silicon Co", onHand: 420, leadTimeDays: 84, unitCost: 7800 },
    { sku: "CPU-64C", description: "64-core server CPU", category: "cpu", supplier: "Synthetic Silicon Co", onHand: 160, leadTimeDays: 84, unitCost: 4200 },
    // Memory
    { sku: "DIMM-64G", description: "64GB DDR5 RDIMM", category: "memory", supplier: "Example Memory Ltd", onHand: 3000, leadTimeDays: 56, unitCost: 260 },
    { sku: "DIMM-32G", description: "32GB DDR5 RDIMM", category: "memory", supplier: "Example Memory Ltd", onHand: 1100, leadTimeDays: 56, unitCost: 120 },
    // Storage
    { sku: "SSD-3.84T", description: "3.84TB NVMe SSD", category: "storage", supplier: "Demo Flash Inc", onHand: 900, leadTimeDays: 42, unitCost: 380 },
    { sku: "SSD-7.68T", description: "7.68TB NVMe SSD", category: "storage", supplier: "Demo Flash Inc", onHand: 260, leadTimeDays: 42, unitCost: 690 },
    { sku: "HDD-22T", description: "22TB nearline HDD", category: "storage", supplier: "Mock Media Corp", onHand: 800, leadTimeDays: 70, unitCost: 410 },
    // Accelerator
    { sku: "GPU-INF-48G", description: "48GB inference accelerator", category: "accelerator", supplier: "Placeholder Accel", onHand: 60, leadTimeDays: 112, unitCost: 9500 },
    // Network (node + rack level)
    { sku: "NIC-2x100G", description: "Dual-port 100GbE NIC", category: "network", supplier: "Sample Networks", onHand: 300, leadTimeDays: 35, unitCost: 900 },
    { sku: "NIC-2x25G", description: "Dual-port 25GbE NIC", category: "network", supplier: "Sample Networks", onHand: 140, leadTimeDays: 35, unitCost: 320 },
    { sku: "SW-TOR-100G", description: "32x100G top-of-rack switch", category: "network", supplier: "Sample Networks", onHand: 18, leadTimeDays: 63, unitCost: 21000 },
    { sku: "SW-TOR-25G", description: "48x25G top-of-rack switch", category: "network", supplier: "Sample Networks", onHand: 14, leadTimeDays: 63, unitCost: 9000 },
    { sku: "SW-MGMT-1G", description: "48x1G management switch", category: "network", supplier: "Sample Networks", onHand: 24, leadTimeDays: 42, unitCost: 1800 },
    // Power
    { sku: "PSU-1600W", description: "1600W server PSU", category: "power", supplier: "Fictional Power", onHand: 840, leadTimeDays: 28, unitCost: 210 },
    { sku: "PSU-1200W", description: "1200W server PSU", category: "power", supplier: "Fictional Power", onHand: 260, leadTimeDays: 28, unitCost: 170 },
    { sku: "PSU-2400W", description: "2400W server PSU", category: "power", supplier: "Fictional Power", onHand: 90, leadTimeDays: 28, unitCost: 340 },
    { sku: "PDU-3P-60A", description: "3-phase 60A rack PDU", category: "power", supplier: "Fictional Power", onHand: 20, leadTimeDays: 49, unitCost: 2400 },
    // Mechanical
    { sku: "CHS-1U", description: "1U compute chassis", category: "mechanical", supplier: "Generic Metalworks", onHand: 300, leadTimeDays: 21, unitCost: 450 },
    { sku: "CHS-2U-12B", description: "2U 12-bay storage chassis", category: "mechanical", supplier: "Generic Metalworks", onHand: 60, leadTimeDays: 21, unitCost: 780 },
    { sku: "CHS-2U-GPU", description: "2U accelerator chassis", category: "mechanical", supplier: "Generic Metalworks", onHand: 45, leadTimeDays: 21, unitCost: 1500 },
    { sku: "FAN-STD", description: "Standard fan kit", category: "mechanical", supplier: "Generic Metalworks", onHand: 500, leadTimeDays: 21, unitCost: 60 },
    { sku: "FAN-HP", description: "High-pressure fan kit", category: "mechanical", supplier: "Generic Metalworks", onHand: 45, leadTimeDays: 21, unitCost: 140 },
    { sku: "BOOT-M2", description: "M.2 boot drive", category: "storage", supplier: "Demo Flash Inc", onHand: 520, leadTimeDays: 28, unitCost: 70 },
    { sku: "RACK-48U", description: "48U rack enclosure", category: "mechanical", supplier: "Generic Metalworks", onHand: 6, leadTimeDays: 35, unitCost: 1900 },
    { sku: "RACK-42U", description: "42U rack enclosure", category: "mechanical", supplier: "Generic Metalworks", onHand: 12, leadTimeDays: 35, unitCost: 1600 },
    { sku: "RAIL-1U", description: "1U rail kit", category: "mechanical", supplier: "Generic Metalworks", onHand: 400, leadTimeDays: 14, unitCost: 45 },
    { sku: "RAIL-2U", description: "2U rail kit", category: "mechanical", supplier: "Generic Metalworks", onHand: 160, leadTimeDays: 14, unitCost: 65 },
    // Cabling
    { sku: "CBL-DAC-100G", description: "100G DAC cable", category: "cabling", supplier: "Sample Networks", onHand: 900, leadTimeDays: 14, unitCost: 85 },
    { sku: "CBL-DAC-25G", description: "25G DAC cable", category: "cabling", supplier: "Sample Networks", onHand: 240, leadTimeDays: 14, unitCost: 35 },
    { sku: "CBL-CAT6", description: "Cat6 patch cable", category: "cabling", supplier: "Sample Networks", onHand: 800, leadTimeDays: 14, unitCost: 6 }
  ],

  // ── Open purchase orders ──────────────────────────────────────────────
  inbound: [
    { poNumber: "PO-SYN-1001", sku: "CPU-96C", qty: 400, eta: "2026-12-29" },
    { poNumber: "PO-SYN-1002", sku: "CPU-64C", qty: 60, eta: "2027-01-19" },
    { poNumber: "PO-SYN-1003", sku: "DIMM-64G", qty: 1400, eta: "2027-01-06" },
    { poNumber: "PO-SYN-1013", sku: "DIMM-64G", qty: 1000, eta: "2027-02-20" },
    { poNumber: "PO-SYN-1004", sku: "SSD-7.68T", qty: 80, eta: "2027-01-08" },
    { poNumber: "PO-SYN-1005", sku: "HDD-22T", qty: 400, eta: "2027-02-10" },
    { poNumber: "PO-SYN-1006", sku: "GPU-INF-48G", qty: 60, eta: "2027-01-20" },
    { poNumber: "PO-SYN-1007", sku: "SW-TOR-100G", qty: 16, eta: "2026-12-30" },
    { poNumber: "PO-SYN-1008", sku: "PDU-3P-60A", qty: 10, eta: "2027-01-15" },
    { poNumber: "PO-SYN-1009", sku: "RACK-48U", qty: 6, eta: "2026-12-28" },
    { poNumber: "PO-SYN-1010", sku: "CHS-1U", qty: 80, eta: "2026-12-28" },
    { poNumber: "PO-SYN-1011", sku: "CHS-2U-12B", qty: 60, eta: "2027-01-04" },
    { poNumber: "PO-SYN-1012", sku: "NIC-2x100G", qty: 120, eta: "2026-12-30" }
  ],

  // ── L10 server nodes ──────────────────────────────────────────────────
  assemblies: [
    {
      id: "NODE-CMP-G5",
      name: "Compute node G5 (1U)",
      bom: [
        { item: "CPU-96C", qty: 2 },
        { item: "DIMM-64G", qty: 12 },
        { item: "SSD-3.84T", qty: 2 },
        { item: "NIC-2x100G", qty: 1 },
        { item: "PSU-1600W", qty: 2 },
        { item: "CHS-1U", qty: 1 },
        { item: "FAN-STD", qty: 1 },
        { item: "BOOT-M2", qty: 1 }
      ]
    },
    {
      id: "NODE-STO-G3",
      name: "Storage node G3 (2U, 12-bay)",
      bom: [
        { item: "CPU-64C", qty: 1 },
        { item: "DIMM-32G", qty: 8 },
        { item: "HDD-22T", qty: 12 },
        { item: "SSD-7.68T", qty: 2 },
        { item: "NIC-2x25G", qty: 1 },
        { item: "PSU-1200W", qty: 2 },
        { item: "CHS-2U-12B", qty: 1 },
        { item: "FAN-STD", qty: 1 },
        { item: "BOOT-M2", qty: 1 }
      ]
    },
    {
      id: "NODE-AI-G1",
      name: "Inference node G1 (2U, 4 accelerators)",
      bom: [
        { item: "CPU-64C", qty: 2 },
        { item: "DIMM-64G", qty: 16 },
        { item: "GPU-INF-48G", qty: 4 },
        { item: "SSD-7.68T", qty: 2 },
        { item: "NIC-2x100G", qty: 1 },
        { item: "PSU-2400W", qty: 2 },
        { item: "CHS-2U-GPU", qty: 1 },
        { item: "FAN-HP", qty: 1 },
        { item: "BOOT-M2", qty: 1 }
      ]
    }
  ],

  // ── L11 rack configurations ───────────────────────────────────────────
  racks: [
    {
      id: "RK-CMP-48",
      name: "Compute rack (48U, 36 nodes)",
      description: "General compute: 36 x Compute node G5, dual 100G ToR",
      bom: [
        { item: "NODE-CMP-G5", qty: 36 },
        { item: "SW-TOR-100G", qty: 2 },
        { item: "SW-MGMT-1G", qty: 1 },
        { item: "PDU-3P-60A", qty: 2 },
        { item: "RACK-48U", qty: 1 },
        { item: "RAIL-1U", qty: 36 },
        { item: "CBL-DAC-100G", qty: 72 },
        { item: "CBL-CAT6", qty: 40 }
      ]
    },
    {
      id: "RK-STO-42",
      name: "Storage rack (42U, 16 nodes)",
      description: "Object storage: 16 x Storage node G3, dual 25G ToR",
      bom: [
        { item: "NODE-STO-G3", qty: 16 },
        { item: "SW-TOR-25G", qty: 2 },
        { item: "SW-MGMT-1G", qty: 1 },
        { item: "PDU-3P-60A", qty: 2 },
        { item: "RACK-42U", qty: 1 },
        { item: "RAIL-2U", qty: 16 },
        { item: "CBL-DAC-25G", qty: 32 },
        { item: "CBL-CAT6", qty: 18 }
      ]
    },
    {
      id: "RK-AI-42",
      name: "Inference rack (42U, 8 nodes)",
      description: "AI inference: 8 x Inference node G1, dual 100G ToR",
      bom: [
        { item: "NODE-AI-G1", qty: 8 },
        { item: "SW-TOR-100G", qty: 2 },
        { item: "SW-MGMT-1G", qty: 1 },
        { item: "PDU-3P-60A", qty: 2 },
        { item: "RACK-42U", qty: 1 },
        { item: "RAIL-2U", qty: 8 },
        { item: "CBL-DAC-100G", qty: 16 },
        { item: "CBL-CAT6", qty: 10 }
      ]
    }
  ],

  // ── L11 integrators ───────────────────────────────────────────────────
  integrators: [
    {
      id: "INT-APAC",
      name: "Integrator A",
      location: "Penang, MY (synthetic)",
      homeRegion: "APAC-SG",
      capacityRacksPerWeek: 6,
      backlogRacks: 12,
      costPerRack: 4200,
      l10ToIntegratorDays: 3,
      shipping: {
        "NA-EAST": { transitDays: 35, freightPerRack: 6500 },
        "EU-CENTRAL": { transitDays: 30, freightPerRack: 5800 },
        "APAC-SG": { transitDays: 5, freightPerRack: 1200 }
      }
    },
    {
      id: "INT-AMER",
      name: "Integrator B",
      location: "Guadalajara, MX (synthetic)",
      homeRegion: "NA-EAST",
      capacityRacksPerWeek: 4,
      backlogRacks: 4,
      costPerRack: 5600,
      l10ToIntegratorDays: 14,
      shipping: {
        "NA-EAST": { transitDays: 6, freightPerRack: 2200 },
        "EU-CENTRAL": { transitDays: 24, freightPerRack: 6200 },
        "APAC-SG": { transitDays: 38, freightPerRack: 7400 }
      }
    }
  ],

  // ── Demand regions ────────────────────────────────────────────────────
  regions: [
    {
      id: "NA-EAST",
      name: "North America East",
      directShip: { transitDays: 30, freightPerRack: 3800, onsiteCostPerRack: 9800, onsiteBaseDays: 10, onsiteRacksPerWeek: 3 }
    },
    {
      id: "EU-CENTRAL",
      name: "Europe Central",
      directShip: { transitDays: 28, freightPerRack: 3400, onsiteCostPerRack: 11200, onsiteBaseDays: 12, onsiteRacksPerWeek: 2 }
    },
    {
      id: "APAC-SG",
      name: "APAC Singapore",
      directShip: { transitDays: 4, freightPerRack: 900, onsiteCostPerRack: 7600, onsiteBaseDays: 7, onsiteRacksPerWeek: 3 }
    }
  ],

  // ── Demand (racks live-ready by due date) ─────────────────────────────
  demand: [
    { id: "DMD-001", regionId: "NA-EAST", configId: "RK-CMP-48", qty: 6, dueDate: "2027-02-15" },
    { id: "DMD-002", regionId: "NA-EAST", configId: "RK-STO-42", qty: 4, dueDate: "2027-03-01" },
    { id: "DMD-003", regionId: "EU-CENTRAL", configId: "RK-CMP-48", qty: 4, dueDate: "2027-02-01" },
    { id: "DMD-004", regionId: "EU-CENTRAL", configId: "RK-AI-42", qty: 3, dueDate: "2027-03-15" },
    { id: "DMD-005", regionId: "APAC-SG", configId: "RK-AI-42", qty: 2, dueDate: "2027-02-22" },
    { id: "DMD-006", regionId: "APAC-SG", configId: "RK-STO-42", qty: 3, dueDate: "2027-03-29" }
  ]
};
