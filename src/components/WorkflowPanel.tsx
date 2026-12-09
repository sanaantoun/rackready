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
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Text size="sm" bold>
          {orderText(run)}
        </Text>
        <span className="text-xs text-kumo-subtle font-mono ml-auto">{run.runId}</span>
        <StatusBadge run={run} />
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

function StatusBadge({ run }: { run: ReadinessRunView }) {
  if (run.status === "running") return <Badge variant="secondary">Running</Badge>;
  if (run.status === "error") return <Badge variant="destructive">Error</Badge>;
  return run.canMeetDueDate ? <Badge variant="primary">Due date met</Badge> : <Badge variant="destructive">Due date at risk</Badge>;
}

const orderText = (run: ReadinessRunView) => {
  const r = run.request;
  return `${r.demandId ? `${r.demandId}: ` : ""}${r.qty} x ${r.configId} to ${r.regionId}, due ${r.dueDate}`;
};

/**
 * Live view of ReadinessWorkflow runs, driven by agent state sync. Expanded
 * while a run is in progress; a single line once it has finished.
 */
export function WorkflowPanel({ runs }: { runs: ReadinessRunView[] }) {
  const [expanded, setExpanded] = useState(false);
  if (runs.length === 0) return null;
  const [latest, ...older] = runs;
  const open = expanded || latest.status === "running";
  return (
    <div data-tour="workflow" className="shrink-0 relative z-10 px-5 py-2.5 bg-kumo-base border-b border-kumo-line shadow-sm">
      <div className="max-w-3xl mx-auto pl-3 border-l-2 border-kumo-accent space-y-3">
        <button
          type="button"
          className="w-full flex items-center gap-2 text-left"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={open}
        >
          <FlowArrowIcon size={14} className="text-kumo-accent shrink-0" />
          <Text size="xs" variant="secondary">
            Readiness Workflow
          </Text>
          {!open && <span className="text-xs text-kumo-default truncate min-w-0">{orderText(latest)}</span>}
          <span className="ml-auto flex items-center gap-2 shrink-0">
            {!open && <StatusBadge run={latest} />}
            <span className="text-xs text-kumo-subtle flex items-center gap-1">
              {open ? "Hide" : "Details"}
              <CaretDownIcon size={10} className={open ? "rotate-180" : ""} />
            </span>
          </span>
        </button>
        {open && (
          <>
            <RunCard run={latest} />
            {older.length > 0 && (
              <details className="text-xs">
                <summary className="text-kumo-subtle cursor-pointer select-none">{older.length} earlier run(s)</summary>
                <div className="mt-2 space-y-3">
                  {older.map((run) => (
                    <div key={run.runId} className="pt-3 border-t border-kumo-line">
                      <RunCard run={run} />
                    </div>
                  ))}
                </div>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}
