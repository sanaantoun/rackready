/**
 * Persistence for the supply plan, decision log, scenarios and review runs,
 * on the agent's embedded SQLite (this.sql).
 */
import type { PlanData } from "../domain/types";
import { reservationsFromDecisions, type DecisionDraft, type DecisionView } from "../decisions";
import type { ReviewView } from "../review";

function toDecisionView(id: string, createdAt: string, p: DecisionDraft & { supersedes: string | null }): DecisionView {
  return {
    id,
    createdAt,
    demandId: p.request.demandId ?? null,
    configId: p.request.configId,
    regionId: p.request.regionId,
    qty: p.request.qty,
    dueDate: p.request.dueDate,
    optionId: p.optionId,
    optionLabel: p.optionLabel,
    integratorId: p.integratorId,
    totalCost: p.totalCost,
    liveReady: p.liveReady,
    onTime: p.onTime,
    slackDays: p.slackDays,
    rationale: p.rationale,
    supersedes: p.supersedes,
    bookings: p.bookings ?? []
  };
}

type SqlValue = string | number | boolean | null;
export type Sql = <T = Record<string, SqlValue>>(
  strings: TemplateStringsArray,
  ...values: SqlValue[]
) => T[];

/** Content hash of a seed, so editing the seed file reseeds on next start. */
export function seedVersionOf(data: PlanData): string {
  const text = JSON.stringify(data);
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `seed-${h.toString(16)}`;
}

export class PlanRepo {
  constructor(private sql: Sql) {}

  ensureSchema(): void {
    const sql = this.sql;
    sql`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
    sql`CREATE TABLE IF NOT EXISTS parts (
      sku TEXT PRIMARY KEY, description TEXT NOT NULL, category TEXT NOT NULL,
      supplier TEXT NOT NULL, on_hand INTEGER NOT NULL,
      lead_time_days INTEGER NOT NULL, unit_cost REAL NOT NULL)`;
    sql`CREATE TABLE IF NOT EXISTS inbound_supply (
      po_number TEXT PRIMARY KEY, sku TEXT NOT NULL, qty INTEGER NOT NULL, eta TEXT NOT NULL)`;
    sql`CREATE TABLE IF NOT EXISTS assemblies (id TEXT PRIMARY KEY, name TEXT NOT NULL, bom_json TEXT NOT NULL)`;
    sql`CREATE TABLE IF NOT EXISTS rack_configs (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, bom_json TEXT NOT NULL)`;
    sql`CREATE TABLE IF NOT EXISTS integrators (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, location TEXT NOT NULL, home_region TEXT NOT NULL,
      capacity_per_week INTEGER NOT NULL, backlog_racks INTEGER NOT NULL, cost_per_rack REAL NOT NULL,
      l10_to_integrator_days INTEGER NOT NULL, shipping_json TEXT NOT NULL)`;
    sql`CREATE TABLE IF NOT EXISTS regions (id TEXT PRIMARY KEY, name TEXT NOT NULL, direct_ship_json TEXT NOT NULL)`;
    sql`CREATE TABLE IF NOT EXISTS demand (
      id TEXT PRIMARY KEY, region_id TEXT NOT NULL, config_id TEXT NOT NULL,
      qty INTEGER NOT NULL, due_date TEXT NOT NULL)`;
    // Approved allocation decisions only (human-in-the-loop, M4)
    sql`CREATE TABLE IF NOT EXISTS decision_log (
      id TEXT PRIMARY KEY, created_at TEXT NOT NULL, demand_id TEXT, config_id TEXT NOT NULL,
      region_id TEXT NOT NULL, qty INTEGER NOT NULL, option_id TEXT NOT NULL,
      integrator_id TEXT, total_cost REAL NOT NULL, live_ready TEXT NOT NULL,
      rationale TEXT NOT NULL, payload_json TEXT NOT NULL)`;
    sql`CREATE TABLE IF NOT EXISTS scenarios (
      id TEXT PRIMARY KEY, created_at TEXT NOT NULL, kind TEXT NOT NULL,
      input_json TEXT NOT NULL, result_json TEXT NOT NULL)`;
    sql`CREATE TABLE IF NOT EXISTS readiness_runs (
      id TEXT PRIMARY KEY, created_at TEXT NOT NULL, status TEXT NOT NULL,
      input_json TEXT NOT NULL, result_json TEXT)`;
    sql`CREATE TABLE IF NOT EXISTS shortage_reviews (
      id TEXT PRIMARY KEY, created_at TEXT NOT NULL, report_json TEXT NOT NULL, summary TEXT NOT NULL)`;
  }

  seedVersion(): string | null {
    const row = this.sql<{ value: string }>`SELECT value FROM meta WHERE key = 'seed_version'`[0];
    return row?.value ?? null;
  }

  /** Replace all plan tables with the given data. Decision log and history are left alone unless clearHistory. */
  seed(data: PlanData, opts: { clearHistory?: boolean } = {}): void {
    const sql = this.sql;
    for (const t of ["parts", "inbound_supply", "assemblies", "rack_configs", "integrators", "regions", "demand", "meta"]) {
      // Table names can't be bound parameters; these are constants.
      sql([`DELETE FROM ${t}`] as unknown as TemplateStringsArray);
    }
    if (opts.clearHistory) {
      for (const t of ["decision_log", "scenarios", "readiness_runs", "shortage_reviews"]) {
        sql([`DELETE FROM ${t}`] as unknown as TemplateStringsArray);
      }
    }

    sql`INSERT INTO meta (key, value) VALUES ('seed_version', ${seedVersionOf(data)})`;
    sql`INSERT INTO meta (key, value) VALUES ('as_of', ${data.asOf})`;
    sql`INSERT INTO meta (key, value) VALUES ('l10_build_days', ${String(data.l10BuildDays)})`;
    for (const p of data.parts) {
      sql`INSERT INTO parts VALUES (${p.sku}, ${p.description}, ${p.category}, ${p.supplier}, ${p.onHand}, ${p.leadTimeDays}, ${p.unitCost})`;
    }
    for (const i of data.inbound) {
      sql`INSERT INTO inbound_supply VALUES (${i.poNumber}, ${i.sku}, ${i.qty}, ${i.eta})`;
    }
    for (const a of data.assemblies) {
      sql`INSERT INTO assemblies VALUES (${a.id}, ${a.name}, ${JSON.stringify(a.bom)})`;
    }
    for (const r of data.racks) {
      sql`INSERT INTO rack_configs VALUES (${r.id}, ${r.name}, ${r.description}, ${JSON.stringify(r.bom)})`;
    }
    for (const g of data.integrators) {
      sql`INSERT INTO integrators VALUES (${g.id}, ${g.name}, ${g.location}, ${g.homeRegion}, ${g.capacityRacksPerWeek}, ${g.backlogRacks}, ${g.costPerRack}, ${g.l10ToIntegratorDays}, ${JSON.stringify(g.shipping)})`;
    }
    for (const r of data.regions) {
      sql`INSERT INTO regions VALUES (${r.id}, ${r.name}, ${JSON.stringify(r.directShip)})`;
    }
    for (const dm of data.demand) {
      sql`INSERT INTO demand VALUES (${dm.id}, ${dm.regionId}, ${dm.configId}, ${dm.qty}, ${dm.dueDate})`;
    }
  }

  /** Load the full plan from SQL into the shape the domain functions use. */
  loadPlanData(): PlanData {
    const sql = this.sql;
    const meta = Object.fromEntries(
      sql<{ key: string; value: string }>`SELECT key, value FROM meta`.map((r) => [r.key, r.value])
    );
    return {
      asOf: meta.as_of,
      l10BuildDays: Number(meta.l10_build_days),
      parts: sql<{ sku: string; description: string; category: string; supplier: string; on_hand: number; lead_time_days: number; unit_cost: number }>`SELECT * FROM parts ORDER BY sku`.map((r) => ({
        sku: r.sku,
        description: r.description,
        category: r.category as PlanData["parts"][number]["category"],
        supplier: r.supplier,
        onHand: r.on_hand,
        leadTimeDays: r.lead_time_days,
        unitCost: r.unit_cost
      })),
      inbound: sql<{ po_number: string; sku: string; qty: number; eta: string }>`SELECT * FROM inbound_supply ORDER BY eta`.map((r) => ({
        poNumber: r.po_number,
        sku: r.sku,
        qty: r.qty,
        eta: r.eta
      })),
      assemblies: sql<{ id: string; name: string; bom_json: string }>`SELECT * FROM assemblies ORDER BY id`.map((r) => ({
        id: r.id,
        name: r.name,
        bom: JSON.parse(r.bom_json)
      })),
      racks: sql<{ id: string; name: string; description: string; bom_json: string }>`SELECT * FROM rack_configs ORDER BY id`.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        bom: JSON.parse(r.bom_json)
      })),
      integrators: sql<{ id: string; name: string; location: string; home_region: string; capacity_per_week: number; backlog_racks: number; cost_per_rack: number; l10_to_integrator_days: number; shipping_json: string }>`SELECT * FROM integrators ORDER BY id`.map((r) => ({
        id: r.id,
        name: r.name,
        location: r.location,
        homeRegion: r.home_region,
        capacityRacksPerWeek: r.capacity_per_week,
        backlogRacks: r.backlog_racks,
        costPerRack: r.cost_per_rack,
        l10ToIntegratorDays: r.l10_to_integrator_days,
        shipping: JSON.parse(r.shipping_json)
      })),
      regions: sql<{ id: string; name: string; direct_ship_json: string }>`SELECT * FROM regions ORDER BY id`.map((r) => ({
        id: r.id,
        name: r.name,
        directShip: JSON.parse(r.direct_ship_json)
      })),
      demand: sql<{ id: string; region_id: string; config_id: string; qty: number; due_date: string }>`SELECT * FROM demand ORDER BY id`.map((r) => ({
        id: r.id,
        regionId: r.region_id,
        configId: r.config_id,
        qty: r.qty,
        dueDate: r.due_date
      })),
      // Approved decisions hold integrator capacity, so later checks see it as taken.
      reservations: reservationsFromDecisions(this.listDecisions(500))
    };
  }

  saveScenario(kind: string, input: unknown, result: unknown): string {
    const id = `SCN-${crypto.randomUUID().slice(0, 8)}`;
    this.sql`INSERT INTO scenarios VALUES (${id}, ${new Date().toISOString()}, ${kind}, ${JSON.stringify(input)}, ${JSON.stringify(result)})`;
    return id;
  }

  // ── Decision log (approved allocations only) ───────────────────────

  /** Append an approved decision. A later decision for the same demand line supersedes the earlier one. */
  insertDecision(draft: DecisionDraft): DecisionView {
    const id = `DEC-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    const r = draft.request;
    const prev = r.demandId
      ? this.sql<{ id: string }>`SELECT id FROM decision_log WHERE demand_id = ${r.demandId} ORDER BY created_at DESC, rowid DESC LIMIT 1`[0]
      : undefined;
    const supersedes = prev?.id ?? null;
    this.sql`INSERT INTO decision_log (id, created_at, demand_id, config_id, region_id, qty, option_id,
        integrator_id, total_cost, live_ready, rationale, payload_json)
      VALUES (${id}, ${createdAt}, ${r.demandId ?? null}, ${r.configId}, ${r.regionId}, ${r.qty}, ${draft.optionId},
        ${draft.integratorId}, ${draft.totalCost}, ${draft.liveReady}, ${draft.rationale},
        ${JSON.stringify({ ...draft, supersedes })})`;
    return toDecisionView(id, createdAt, { ...draft, supersedes });
  }

  /** Newest first. */
  listDecisions(limit = 50): DecisionView[] {
    return this.sql<{ id: string; created_at: string; payload_json: string }>`
      SELECT id, created_at, payload_json FROM decision_log ORDER BY created_at DESC, rowid DESC LIMIT ${limit}`.map((row) =>
      toDecisionView(row.id, row.created_at, JSON.parse(row.payload_json))
    );
  }

  // ── Shortage reviews (weekly job) ───────────────────────────────────

  insertReview(review: Omit<ReviewView, "id" | "createdAt">): ReviewView {
    const id = `REV-${crypto.randomUUID().slice(0, 8)}`;
    const createdAt = new Date().toISOString();
    const full: ReviewView = { id, createdAt, ...review };
    this.sql`INSERT INTO shortage_reviews (id, created_at, report_json, summary)
      VALUES (${id}, ${createdAt}, ${JSON.stringify(full)}, ${review.summary})`;
    return full;
  }

  /** Newest first. */
  listReviews(limit = 10): ReviewView[] {
    return this.sql<{ report_json: string }>`
      SELECT report_json FROM shortage_reviews ORDER BY created_at DESC, rowid DESC LIMIT ${limit}`.map((r) =>
      JSON.parse(r.report_json) as ReviewView
    );
  }

  // ── Readiness runs (Workflow) ──────────────────────────────────────

  insertReadinessRun(runId: string, input: unknown): void {
    this.sql`INSERT INTO readiness_runs (id, created_at, status, input_json, result_json)
      VALUES (${runId}, ${new Date().toISOString()}, 'running', ${JSON.stringify(input)}, NULL)`;
  }

  finishReadinessRun(runId: string, status: "complete" | "error", result: unknown): void {
    this.sql`UPDATE readiness_runs SET status = ${status}, result_json = ${JSON.stringify(result)} WHERE id = ${runId}`;
  }

  getReadinessRun(runId: string): { status: string; result: unknown } | null {
    const row = this.sql<{ status: string; result_json: string | null }>`
      SELECT status, result_json FROM readiness_runs WHERE id = ${runId}`[0];
    if (!row) return null;
    return { status: row.status, result: row.result_json ? JSON.parse(row.result_json) : null };
  }

  counts(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const t of ["parts", "inbound_supply", "assemblies", "rack_configs", "integrators", "regions", "demand", "decision_log", "scenarios", "readiness_runs", "shortage_reviews"]) {
      const row = this.sql<{ n: number }>([`SELECT COUNT(*) AS n FROM ${t}`] as unknown as TemplateStringsArray)[0];
      out[t] = row.n;
    }
    return out;
  }
}
