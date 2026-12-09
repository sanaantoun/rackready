import { useState } from "react";
import { Badge, Text } from "@cloudflare/kumo";
import {
  CheckCircleIcon,
  CircleIcon,
  CircleNotchIcon,
  FlowArrowIcon,
  WarningCircleIcon,
  CaretDownIcon
} from "@phosphor-icons/react";
import type { ReadinessRunView } from "../state";

function StepIcon({ status }: { status: string }) {
  if (status === "complete") return <CheckCircleIcon size={16} weight="fill" className="text-kumo-success shrink-0" />;
  if (status === "running") return <CircleNotchIcon size={16} className="text-kumo-accent animate-spin shrink-0" />;
  return <CircleIcon size={16} className="text-kumo-inactive shrink-0" />;
}

function RunCard({ run }: { run: ReadinessRunView }) {
  const r = run.request;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Text size="sm" bold>
          {r.demandId ? `${r.demandId}: ` : ""}
          {r.qty} x {r.configId} to {r.regionId}, due {r.dueDate}
        </Text>
        {run.status === "running" && <Badge variant="secondary">Running</Badge>}
        {run.status === "error" && <Badge variant="destructive">Error</Badge>}
        {run.status === "complete" &&
          (run.canMeetDueDate ? <Badge variant="primary">Due date met</Badge> : <Badge variant="destructive">Due date at risk</Badge>)}
      </div>
      <ol className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {run.steps.map((s, i) => (
          <li key={s.key} className="flex items-start gap-1.5 min-w-0">
            <StepIcon status={s.status} />
            <div className="min-w-0">
              <span className="text-xs font-medium text-kumo-default block">
                {i + 1}. {s.label}
              </span>
              {s.detail && <span className="text-xs text-kumo-subtle block truncate" title={s.detail}>{s.detail}</span>}
            </div>
          </li>
        ))}
      </ol>
      {run.status === "error" && (
        <div className="flex items-center gap-1.5 text-xs text-kumo-danger">
          <WarningCircleIcon size={14} /> {run.error}
        </div>
      )}
    </div>
  );
}

/** Live view of ReadinessWorkflow runs, driven by agent state sync. */
export function WorkflowPanel({ runs }: { runs: ReadinessRunView[] }) {
  const [showOlder, setShowOlder] = useState(false);
  if (runs.length === 0) return null;
  const [latest, ...older] = runs;
  return (
    <div className="relative z-10 px-5 py-3 bg-kumo-base border-b border-kumo-line shadow-sm">
      <div className="max-w-3xl mx-auto pl-3 border-l-2 border-kumo-accent space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <FlowArrowIcon size={14} className="text-kumo-accent" />
            <Text size="xs" variant="secondary">
              Readiness Workflow · {latest.runId}
            </Text>
          </div>
          {older.length > 0 && (
            <button
              type="button"
              className="text-xs text-kumo-subtle flex items-center gap-1"
              onClick={() => setShowOlder(!showOlder)}
            >
              {older.length} earlier <CaretDownIcon size={10} className={showOlder ? "rotate-180" : ""} />
            </button>
          )}
        </div>
        <RunCard run={latest} />
        {showOlder &&
          older.map((run) => (
            <div key={run.runId} className="pt-3 border-t border-kumo-line">
              <RunCard run={run} />
            </div>
          ))}
      </div>
    </div>
  );
}
