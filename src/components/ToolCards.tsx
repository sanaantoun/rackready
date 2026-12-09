import { useEffect, useState } from "react";
import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { Badge, Button, Surface, Text } from "@cloudflare/kumo";
import {
  CheckCircleIcon,
  CircleNotchIcon,
  GearIcon,
  ScalesIcon,
  WarningCircleIcon,
  XCircleIcon
} from "@phosphor-icons/react";
import type { DecisionDraft, DecisionInput } from "../decisions";

export type PreviewDecision = (input: DecisionInput) => Promise<{ draft: DecisionDraft } | { error: string }>;
type ApprovalResponse = (response: { id: string; approved: boolean }) => void;

const TOOL_LABELS: Record<string, string> = {
  checkMaterialReadiness: "Readiness check",
  simulateAllocation: "Allocation options",
  getShortageReport: "Shortage report",
  runTariffScenario: "Tariff scenario",
  getPlanOverview: "Plan overview",
  proposeAllocationDecision: "Allocation decision"
};
const labelFor = (name: string) => TOOL_LABELS[name] ?? name;

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const slack = (days: number) => (days >= 0 ? `${days}d early` : `${-days}d late`);

function Card({ tone = "default", tour, children }: { tone?: "default" | "warning" | "danger"; tour?: string; children: React.ReactNode }) {
  const ring = tone === "warning" ? "ring-2 ring-kumo-warning" : tone === "danger" ? "ring-2 ring-kumo-danger" : "ring ring-kumo-line";
  return (
    <div className="flex justify-start">
      <Surface data-tour={tour} className={`w-full max-w-[85%] px-4 py-3 rounded-xl ${ring}`}>{children}</Surface>
    </div>
  );
}

function CardHeader({ icon, title, badge }: { icon: React.ReactNode; title: string; badge?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 mb-1.5">
      {icon}
      <Text size="xs" variant="secondary" bold>
        {title}
      </Text>
      {badge}
    </div>
  );
}

function RawData({ input, output }: { input: unknown; output?: unknown }) {
  return (
    <details className="mt-2">
      <summary className="text-xs text-kumo-subtle cursor-pointer select-none">Show raw data</summary>
      <pre className="mt-1 font-mono text-[11px] text-kumo-subtle whitespace-pre-wrap overflow-auto max-h-64">
        {JSON.stringify({ input, output }, null, 2)}
      </pre>
    </details>
  );
}

type OptionRow = { rank?: number; optionId: string; label: string; liveReady: string; onTime: boolean; slackDays: number; totalCostUsd: number };
type ShortageRow = { sku: string; severity: string; lateQty: number; uncoveredQty: number; impactedDemand: string[]; valueAtRiskUsd: number };

function OptionsTable({ options, onBook }: { options: OptionRow[]; onBook?: (optionId: string) => void }) {
  return (
    <div className="overflow-x-auto">
    <table className="w-full min-w-[480px] mt-2 text-xs">
      <thead className="text-kumo-subtle text-left">
        <tr>
          <th className="font-medium py-1 pr-2">#</th>
          <th className="font-medium py-1 pr-2">Option</th>
          <th className="font-medium py-1 pr-2">Live-ready</th>
          <th className="font-medium py-1 pr-2">vs due</th>
          <th className="font-medium py-1 text-right">Cost</th>
          {onBook && <th><span className="sr-only">Action</span></th>}
        </tr>
      </thead>
      <tbody>
        {options.map((o) => (
          <tr key={o.optionId} className="border-t border-kumo-line align-top">
            <td className="py-1 pr-2 text-kumo-subtle">{o.rank}</td>
            <td className="py-1 pr-2 text-kumo-default">
              {o.label}
              <span className="block font-mono text-[10px] text-kumo-subtle">{o.optionId}</span>
            </td>
            <td className="py-1 pr-2 whitespace-nowrap">{o.liveReady}</td>
            <td className={`py-1 pr-2 whitespace-nowrap ${o.onTime ? "text-kumo-success" : "text-kumo-danger"}`}>{slack(o.slackDays)}</td>
            <td className="py-1 text-right whitespace-nowrap">{money(o.totalCostUsd)}</td>
            {onBook && (
              <td className="py-1 pl-2 text-right">
                <button
                  type="button"
                  className="text-[11px] px-2 py-0.5 rounded-md ring ring-kumo-line text-kumo-default hover:bg-kumo-control whitespace-nowrap"
                  onClick={() => onBook(o.optionId)}
                >
                  Book this
                </button>
              </td>
            )}
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

function ShortageTable({ rows }: { rows: ShortageRow[] }) {
  return (
    <div className="overflow-x-auto">
    <table className="w-full min-w-[480px] mt-2 text-xs">
      <thead className="text-kumo-subtle text-left">
        <tr>
          <th className="font-medium py-1 pr-2">Part</th>
          <th className="font-medium py-1 pr-2">Severity</th>
          <th className="font-medium py-1 pr-2">Issue</th>
          <th className="font-medium py-1 pr-2">Demand hit</th>
          <th className="font-medium py-1 text-right">At risk</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.sku} className="border-t border-kumo-line align-top">
            <td className="py-1 pr-2 font-mono">{s.sku}</td>
            <td className={`py-1 pr-2 ${s.severity === "critical" ? "text-kumo-danger" : "text-kumo-default"}`}>{s.severity}</td>
            <td className="py-1 pr-2">{s.uncoveredQty ? `${s.uncoveredQty} need new PO` : `${s.lateQty} late`}</td>
            <td className="py-1 pr-2">{s.impactedDemand.join(", ")}</td>
            <td className="py-1 text-right whitespace-nowrap">{money(s.valueAtRiskUsd)}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

type OrderFields = { demandId?: string; configId?: string; qty?: number; regionId?: string; dueDate?: string };

/** The order a result was about, as a phrase the model can act on. */
function orderPhrase(input: unknown, output: Record<string, unknown>): string | null {
  const i = (input ?? {}) as OrderFields;
  const matched = typeof output.isExistingDemandLine === "string" && output.isExistingDemandLine.startsWith("DMD-") ? output.isExistingDemandLine : undefined;
  const r = (output.request ?? {}) as OrderFields;
  const demandId = i.demandId ?? r.demandId ?? matched;
  if (demandId) return demandId;
  const f = { ...i, ...r };
  if (!f.configId || !f.qty || !f.regionId || !f.dueDate) return null;
  return `${f.qty} x ${f.configId} to ${f.regionId} due ${f.dueDate}`;
}

function ResultCard({
  toolName,
  input,
  output,
  onAction
}: {
  toolName: string;
  input: unknown;
  output: unknown;
  onAction?: (text: string) => void;
}) {
  const o = (output ?? {}) as Record<string, unknown>;
  if (typeof o.error === "string") {
    return (
      <Card>
        <CardHeader icon={<WarningCircleIcon size={14} className="text-kumo-warning" />} title={labelFor(toolName)} badge={<Badge variant="secondary">Needs different input</Badge>} />
        <Text size="xs" variant="secondary">{o.error}</Text>
        <RawData input={input} output={output} />
      </Card>
    );
  }
  const saved = toolName === "proposeAllocationDecision" && typeof o.decisionId === "string";
  return (
    <Card>
      <CardHeader
        icon={saved ? <CheckCircleIcon size={14} weight="fill" className="text-kumo-success" /> : <GearIcon size={14} className="text-kumo-inactive" />}
        title={labelFor(toolName)}
        badge={saved ? <Badge variant="primary">Saved {o.decisionId as string}</Badge> : <Badge variant="secondary">Done</Badge>}
      />
      {typeof o.summary === "string" && <p className="text-sm text-kumo-default leading-snug">{o.summary}</p>}
      {Array.isArray(o.options) && (
        <OptionsTable
          options={o.options as OptionRow[]}
          onBook={
            onAction && orderPhrase(input, o)
              ? (optionId) => onAction(`Book ${orderPhrase(input, o)} with option ${optionId}.`)
              : undefined
          }
        />
      )}
      {Array.isArray(o.shortages) && <ShortageTable rows={o.shortages as ShortageRow[]} />}
      <RawData input={input} output={output} />
    </Card>
  );
}

function DecisionApprovalCard({
  input,
  approvalId,
  previewDecision,
  respond
}: {
  input: DecisionInput;
  approvalId?: string;
  previewDecision: PreviewDecision;
  respond: ApprovalResponse;
}) {
  const [preview, setPreview] = useState<{ draft: DecisionDraft } | { error: string } | null>(null);
  const key = JSON.stringify(input);
  useEffect(() => {
    let live = true;
    previewDecision(input)
      .then((p) => live && setPreview(p))
      .catch((e: unknown) => live && setPreview({ error: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const draft = preview && "draft" in preview ? preview.draft : null;
  const decide = (approved: boolean) => approvalId && respond({ id: approvalId, approved });

  return (
    <Card tone="warning" tour="approval">
      <CardHeader icon={<ScalesIcon size={14} className="text-kumo-warning" />} title="Approve allocation decision?" />
      {!preview && (
        <div className="flex items-center gap-1.5 text-xs text-kumo-subtle py-2">
          <CircleNotchIcon size={14} className="animate-spin" /> Checking against the current plan…
        </div>
      )}
      {preview && "error" in preview && (
        <p className="text-sm text-kumo-danger py-1">This decision can't be saved as proposed: {preview.error}</p>
      )}
      {draft && (
        <div className="space-y-2 text-sm">
          <div className="text-kumo-default font-medium">
            {draft.request.demandId ? `${draft.request.demandId}: ` : ""}
            {draft.request.qty} x {draft.request.configId} to {draft.request.regionId}, due {draft.request.dueDate}
          </div>
          <VerdictLine draft={draft} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
            <dt className="text-kumo-subtle">Option</dt>
            <dd className="text-kumo-default">
              {draft.optionLabel} <span className="font-mono text-kumo-subtle">({draft.optionId})</span>
            </dd>
            <dt className="text-kumo-subtle">Live-ready</dt>
            <dd className={draft.onTime ? "text-kumo-success" : "text-kumo-danger"}>
              {draft.liveReady} ({slack(draft.slackDays)})
            </dd>
            <dt className="text-kumo-subtle">Total cost</dt>
            <dd className="text-kumo-default">
              {money(draft.totalCost)} ({money(draft.costPerRack)} per rack)
            </dd>
            <dt className="text-kumo-subtle">Agent's note</dt>
            <dd className="text-kumo-subtle italic">“{draft.rationale}”</dd>
          </dl>
          {draft.rationaleIssues?.length > 0 && (
            <div className="rounded-lg bg-kumo-warning-tint ring ring-kumo-warning/40 px-3 py-2 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-medium text-kumo-default">
                <WarningCircleIcon size={14} className="text-kumo-warning" /> The agent's note doesn't match the numbers
              </div>
              {draft.rationaleIssues.map((i) => (
                <div key={i} className="text-kumo-default">{i}</div>
              ))}
              <div className="text-kumo-subtle">The figures above come from the plan and are what will be saved.</div>
            </div>
          )}
          {draft.bookings?.length > 0 && (
            <div className="text-xs text-kumo-subtle">
              Holds{" "}
              {draft.bookings
                .map((b) => `${b.integratorId} for ${b.racks} rack${b.racks === 1 ? "" : "s"}, ${b.start} to ${b.end}`)
                .join("; ")}
              .
            </div>
          )}
          {draft.knockOn?.length > 0 && (
            <div className="rounded-lg bg-kumo-warning/10 ring ring-kumo-warning/30 px-3 py-2 text-xs space-y-1">
              <div className="flex items-center gap-1.5 font-medium text-kumo-warning">
                <WarningCircleIcon size={14} /> Pushes back {draft.knockOn.length} other line{draft.knockOn.length === 1 ? "" : "s"}
              </div>
              {draft.knockOn.map((k) => (
                <div key={k.demandId} className="text-kumo-default">
                  <span className="font-mono">{k.demandId}</span>: live-ready {k.liveReadyBefore} → {k.liveReadyAfter} (+{k.daysLater}d)
                  {k.becomesLate && <span className="text-kumo-danger font-medium"> · becomes late</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="flex gap-2 mt-3">
        <Button variant="primary" size="sm" icon={<CheckCircleIcon size={14} />} disabled={!draft} onClick={() => decide(true)}>
          Approve and save
        </Button>
        <Button variant="secondary" size="sm" icon={<XCircleIcon size={14} />} onClick={() => decide(false)}>
          Reject
        </Button>
      </div>
    </Card>
  );
}

export function ToolPartView({
  part,
  addToolApprovalResponse,
  previewDecision,
  onAction
}: {
  part: UIMessage["parts"][number];
  addToolApprovalResponse: ApprovalResponse;
  previewDecision: PreviewDecision;
  /** Send a follow-up chat message; undefined while a reply is streaming. */
  onAction?: (text: string) => void;
}) {
  if (!isToolUIPart(part)) return null;
  const toolName = getToolName(part);

  if (part.state === "output-available") {
    return <ResultCard toolName={toolName} input={part.input} output={part.output} onAction={onAction} />;
  }

  if ("approval" in part && part.state === "approval-requested") {
    const approvalId = (part.approval as { id?: string })?.id;
    if (toolName === "proposeAllocationDecision") {
      return (
        <DecisionApprovalCard
          input={part.input as DecisionInput}
          approvalId={approvalId}
          previewDecision={previewDecision}
          respond={addToolApprovalResponse}
        />
      );
    }
    return (
      <Card tone="warning">
        <CardHeader icon={<GearIcon size={14} className="text-kumo-warning" />} title={`Approval needed: ${labelFor(toolName)}`} />
        <RawData input={part.input} />
        <div className="flex gap-2 mt-3">
          <Button variant="primary" size="sm" onClick={() => approvalId && addToolApprovalResponse({ id: approvalId, approved: true })}>
            Approve
          </Button>
          <Button variant="secondary" size="sm" onClick={() => approvalId && addToolApprovalResponse({ id: approvalId, approved: false })}>
            Reject
          </Button>
        </div>
      </Card>
    );
  }

  if (
    part.state === "output-denied" ||
    ("approval" in part && (part.approval as { approved?: boolean })?.approved === false)
  ) {
    return (
      <Card>
        <CardHeader icon={<XCircleIcon size={14} className="text-kumo-danger" />} title={labelFor(toolName)} badge={<Badge variant="secondary">Rejected, not saved</Badge>} />
      </Card>
    );
  }

  if (part.state === "output-error") {
    return (
      <Card tone="danger">
        <CardHeader icon={<XCircleIcon size={14} className="text-kumo-danger" />} title={labelFor(toolName)} badge={<Badge variant="destructive">Error</Badge>} />
        <Text size="xs" variant="secondary">{part.errorText || "Tool call failed"}</Text>
      </Card>
    );
  }

  if (part.state === "input-available" || part.state === "input-streaming" || part.state === "approval-responded") {
    return (
      <Card>
        <div className="flex items-center gap-2">
          <GearIcon size={14} className="text-kumo-inactive animate-spin" />
          <Text size="xs" variant="secondary">Running {labelFor(toolName)}…</Text>
        </div>
      </Card>
    );
  }

  return null;
}

/** One-line verdict computed from the plan, so the card never depends on the model's wording. */
function VerdictLine({ draft }: { draft: DecisionDraft }) {
  const chips: { text: string; tone: "good" | "bad" | "neutral" }[] = [
    {
      text: draft.onTime ? `On time · ${draft.slackDays}d early` : `Late · ${-draft.slackDays}d after due date`,
      tone: draft.onTime ? "good" : "bad"
    },
    {
      text: draft.isRecommended ? `Top-ranked of ${draft.optionCount}` : `Rank ${draft.rank} of ${draft.optionCount} · top is ${draft.recommendedOptionId}`,
      tone: draft.isRecommended ? "good" : "neutral"
    },
    {
      text:
        draft.cheapestOptionId === draft.optionId
          ? "Cheapest option"
          : `${money(draft.totalCost - draft.cheapestTotal)} more than cheapest (${draft.cheapestOptionId})`,
      tone: "neutral"
    }
  ];
  return (
    <div className="flex flex-wrap gap-1.5" aria-label="Verdict">
      {chips.map((c) => (
        <span
          key={c.text}
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ring ${
            c.tone === "good"
              ? "ring-kumo-success/40 bg-kumo-success-tint text-kumo-default"
              : c.tone === "bad"
                ? "ring-kumo-danger/40 bg-kumo-danger-tint text-kumo-default"
                : "ring-kumo-line bg-kumo-elevated text-kumo-default"
          }`}
        >
          {c.tone === "good" && <CheckCircleIcon size={12} className="text-kumo-success" />}
          {c.tone === "bad" && <WarningCircleIcon size={12} className="text-kumo-danger" />}
          {c.text}
        </span>
      ))}
    </div>
  );
}
