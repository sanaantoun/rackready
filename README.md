# RackReady (for job application purpose)

RackReady is an AI planning agent on Cloudflare for moving server and network hardware from **L10** (server build) into **L11** (full rack integration). It answers the questions a rack integration program manager handles every week:

- Do we have the parts to build this order?
- Which integrator should build it?
- Is direct ship to the region better?
- What does a tariff change cost us?
- What is short this week?

It runs each decision past a human before saving it.

> **All data is synthetic.** Every part, supplier, integrator, cost and date is invented for this demo and describes no real company or program.

Built with Llama 3.3 on Workers AI, the Cloudflare Agents SDK (a Durable Object with SQL storage), a Cloudflare Workflow, and the Agents chat UI.

**Live demo:** https://rackready.antounsana.workers.dev

---

## What it does

| Ask or click | What happens |
|---|---|
| "Can we deliver DMD-002 on time?" | A **readiness Workflow** runs four durable steps: BOM explosion → inventory check → integrator capacity → ranked options. Progress streams into a status bar, and the result is shown as a table. |
| "Compare options for DMD-006" | `simulateAllocation` compares full rack integration at each integrator, direct ship of L10 nodes with on-site racking, and the best split across both integrators. Each option shows cost, live-ready date and slack. |
| **Book this** on an option | The agent proposes a decision, and an **approval card** shows what will be saved. That includes the integrator window it holds and any other lines it would push back. Nothing is written until you click **Approve**. |
| "What if a 25% tariff hits Integrator A?" | `runTariffScenario` re-costs every rack config and region lane with the tariff applied, and flags lanes where the cheapest integrator switches. |
| "What's short?" | `getShortageReport` lists parts short against demand, the value at risk, and the earliest fix (expedite an open PO or place a new one). |
| **Board / Capacity / Decisions / Review** | Full-screen pages: the demand board (every open line, its best option and what's holding it up), a **capacity timeline** per integrator (booked windows, planned windows, and lines competing for the same weeks), the decision log, and the weekly shortage review. |
| Every Monday 13:00 UTC | A **scheduled job** writes a shortage review with a 4-bullet executive summary and compares it with last week. **Run now** does the same on demand. |

### Approved decisions hold integrator capacity

Approving a decision books the integrator for that build window. Later checks for other lines fit around the booking, so planning stays consistent with what has already been committed.

The approval card leads with a verdict computed from the plan (on time or late, rank, cost against the cheapest), shows the model's rationale as a note, and flags the note if it contradicts the numbers. It also warns you before you commit. In the seed data, booking DMD-005 at Integrator A shows:

> Pushes back 1 other line · DMD-006: live-ready 2027-03-12 → 2027-03-24 (+12d)

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React chat UI<br/>(Agents chat starter + Kumo)<br/>Board · Decisions · Review"]
  end

  subgraph Worker["Cloudflare Worker"]
    R["routeAgentRequest"]
    subgraph DO["RackReadyAgent (AIChatAgent · Durable Object)"]
      CHAT["onChatMessage<br/>streamText + tools"]
      TOOLS["Tools<br/>getPlanOverview · checkMaterialReadiness<br/>simulateAllocation · runTariffScenario<br/>getShortageReport · proposeAllocationDecision"]
      DOMAIN["Domain model (pure TS)<br/>BOM · materials · options · capacity · tariff"]
      SQL[("Agent SQL<br/>plan tables · decision_log<br/>scenarios · readiness_runs<br/>shortage_reviews")]
      SCHED["Cron schedule<br/>0 13 * * 1"]
      STATE["Synced state<br/>board · decisions · reviews · runs"]
    end
    WF["ReadinessWorkflow<br/>(AgentWorkflow)<br/>load-plan → bom-explosion →<br/>inventory-check → integrator-capacity → rank-options"]
  end

  AI["Workers AI<br/>Llama 3.3 70B fp8-fast"]

  UI <-- "WebSocket: chat stream,<br/>state sync, RPC" --> R --> DO
  CHAT <--> AI
  CHAT --> TOOLS --> DOMAIN --> SQL
  TOOLS -- "needsApproval" --> UI
  TOOLS -- "runWorkflow" --> WF
  WF -- "progress / result" --> DO
  SCHED -- "weeklyShortageReview" --> DOMAIN
  SCHED -- "executive summary" --> AI
  DO --> STATE --> UI
```

**Design choices**
- **The model does the language and the code does the arithmetic.** Every date, cost and shortage comes from a pure TypeScript domain model under `src/domain/`, which is unit-tested. Llama chooses tools and explains results; it never computes a plan.
- **One agent instance holds the whole plan.** The Durable Object's SQLite stores the plan tables, decision log, scenarios, Workflow runs and reviews. The UI receives the board, decisions and reviews through agent state sync, so every open tab stays current.
- **The Workflow handles the multi-step check.** Each step is a durable `step.do()`, so a retry resumes where it stopped, and progress streams back to the agent and on to the UI.
- **Human approval at the decision point.** `proposeAllocationDecision` uses AI SDK `needsApproval`. The card re-drafts the decision from the current plan, so the numbers you approve are the numbers that get saved.
- **Guard rails around the model.** Several things stop the model from improvising:
  - One-click "Book this" buttons, so it doesn't have to compose a booking itself.
  - No tools on the turn after a rejection, so it doesn't propose the same decision again.
  - Precomputed suggested actions and deltas for the weekly summary, so it doesn't make them up.
  - A fallback summary if the model times out.

---

## How it maps to the role

| Rack integration responsibility | Where it shows up |
|---|---|
| Material readiness for L10 builds (BOM, on-hand, inbound POs, lead times) | `checkMaterialReadiness` and the Workflow's `bom-explosion` / `inventory-check` steps. Earlier-due demand has first claim on supply. |
| L11 integrator capacity and scheduling | The `integrator-capacity` step (weekly capacity and backlog). Approved decisions book integrator windows. |
| Direct ship vs full rack integration trade-offs | `simulateAllocation` compares cost, live-ready date and risk for each path, plus split builds across integrators. |
| Trade compliance and tariff exposure | `runTariffScenario` re-costs each lane under a tariff on cross-region shipments and flags integrator switches. |
| Shortage management and escalation | `getShortageReport`: gating parts, value at risk, and expedite vs new-PO actions. |
| Decision governance and audit trail | Human-in-the-loop approval and a decision log where newer decisions supersede older ones. |
| Executive reporting cadence | The weekly scheduled review: a 4-bullet summary with week-over-week change. |
| Cross-functional visibility | The demand board shows every line's status, gating parts and decision on one page. |

---

## Setup

Requirements:
- Node 22 or later.
- A Cloudflare account. Workers AI runs remotely even in local dev, so you need to be logged in.

```bash
npm install
```

```bash
npx wrangler login
```

```bash
npm run dev
```

Open http://localhost:5173. The agent seeds the synthetic plan on first start, and **Reset** (↺ in the header) restores it.

Tests and checks:

```bash
npm test
```

```bash
npm run check
```

### Deploy

```bash
npm run deploy
```

This builds with Vite and runs `wrangler deploy`. It creates the Worker, the Durable Object (SQLite-backed, migration `v1`), the `rackready-readiness` Workflow, and the Workers AI binding. The weekly review is scheduled by the agent itself (a Durable Object alarm), so no cron trigger config is needed.

> **Note:** the app has no authentication. Before you share a deployed URL, put it behind [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/policies/access/).

---

## Demo script (about 3 minutes)

The app has a **guided tour** built in: click **Start the tour** on the home screen, or the compass button in the header. It goes through the steps below, explaining each feature, highlighting the control you'd use, and offering a **Do it for me** button. It never approves a decision for you. To run the demo by hand:

1. The home screen shows the **demand board** with 6 lines, 4 of them at risk. Click **Options** on DMD-006.
2. Read the trade-off: Integrator A is 17 days early at the lowest cost, while the alternatives are late or cost more.
3. Ask "Can we deliver DMD-005 on time?" The **Workflow** bar steps through its stages, and the result shows DIMM-64G gating the line.
4. Click **Book this** on DMD-005 / Integrator A. The approval card warns that DMD-006 slips 12 days. Click **Approve**.
5. Open **Capacity**: DMD-005 is now a solid booked bar and DMD-006 has moved past it (now 5 days early). Open **Decisions** to see the saved entry.
6. Ask "What if a 25% tariff applies to Integrator A?"
7. Open **Review** → **Run now** for the executive summary.

---

## Project layout

```
src/
  server.ts          RackReadyAgent: chat, callables, weekly schedule, Workflow hooks
  tools.ts           AI SDK tools the model can call
  prompts.ts         System prompt and answer style
  decisions.ts       Decision drafts, capacity bookings, knock-on effects
  board.ts           Demand board rows
  review.ts          Weekly review facts, deltas, fallback summary
  domain/            Pure planning model: BOM, materials, options, allocation, tariff, shortage
  workflows/         ReadinessWorkflow (AgentWorkflow)
  db/repo.ts         SQL schema and queries
  data/seed.ts       Synthetic seed data
  app.tsx            Chat UI; components/ holds cards, board, log, review, Workflow bar
test/                Vitest: domain, tools, decisions, board, review
```

## Limitations

- **Capacity model.** Each integrator builds one order at a time at its full weekly rate, after its starting backlog. There is no partial-week packing, yield or test failure.
- **Single plan.** There is one plan per agent instance and no multi-user permissions.
- **Model choice.** Llama 3.3 sometimes phrases things loosely, so the numbers on cards and tables are the source of truth.
