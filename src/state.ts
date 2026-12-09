/** Agent state, synced to every connected client (useAgent onStateUpdate). */
import type { ReadinessRequest } from "./domain";
import type { DecisionView } from "./decisions";
import type { DemandBoardRow } from "./board";
import type { ReviewView } from "./review";
import type { CapacityTimeline } from "./capacity";
import { READINESS_STEPS, type ReadinessProgress } from "./workflows/readiness";

export interface ReadinessRunView {
  runId: string;
  request: ReadinessRequest;
  status: "running" | "complete" | "error";
  startedAt: string;
  steps: { key: string; label: string; status: "pending" | "running" | "complete"; detail?: string }[];
  summary?: string;
  canMeetDueDate?: boolean;
  error?: string;
}

export interface AgentState {
  readinessRuns: ReadinessRunView[]; // newest first, capped
  decisions: DecisionView[]; // approved allocation decisions, newest first
  planAsOf: string | null; // planning date of the loaded plan
  demandBoard: DemandBoardRow[]; // one row per open demand line, by due date
  reviews: ReviewView[]; // weekly shortage reviews, newest first
  nextReviewAt: string | null; // next scheduled weekly review (ISO)
  reviewRunning: boolean;
  capacity: CapacityTimeline | null; // integrator bookings and planned windows
}

export const INITIAL_STATE: AgentState = { readinessRuns: [], decisions: [], planAsOf: null, demandBoard: [], reviews: [], nextReviewAt: null, reviewRunning: false, capacity: null };
const MAX_RUNS = 5;

export function newRunView(runId: string, request: ReadinessRequest): ReadinessRunView {
  return {
    runId,
    request,
    status: "running",
    startedAt: new Date().toISOString(),
    steps: READINESS_STEPS.map((s) => ({ key: s.key, label: s.label, status: "pending" }))
  };
}

export function addRun(state: AgentState, run: ReadinessRunView): AgentState {
  return { ...state, readinessRuns: [run, ...state.readinessRuns].slice(0, MAX_RUNS) };
}

export function updateRun(
  state: AgentState,
  runId: string,
  fn: (r: ReadinessRunView) => ReadinessRunView
): AgentState {
  return { ...state, readinessRuns: state.readinessRuns.map((r) => (r.runId === runId ? fn(r) : r)) };
}

export function applyProgress(run: ReadinessRunView, p: ReadinessProgress): ReadinessRunView {
  return {
    ...run,
    steps: run.steps.map((s) => (s.key === p.step ? { ...s, status: p.status, detail: p.detail ?? s.detail } : s))
  };
}
