import { Badge, Text } from "@cloudflare/kumo";
import { ListChecksIcon } from "@phosphor-icons/react";
import type { DemandBoardRow } from "../board";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const slack = (days: number) => (days >= 0 ? `${days}d early` : `${-days}d late`);

/**
 * Open demand at a glance: best option per line, due-date verdict, gating parts
 * and the approved decision. Row buttons ask the agent about that line.
 */
export function DemandBoard({
  rows,
  planAsOf,
  onAsk
}: {
  rows: DemandBoardRow[];
  planAsOf: string | null;
  /** Undefined while the agent is busy. */
  onAsk?: (text: string) => void;
}) {
  const late = rows.filter((r) => !r.onTime).length;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1.5 flex-wrap">
        <ListChecksIcon size={14} className="text-kumo-accent" />
        <Text size="xs" variant="secondary">
          Demand board{planAsOf ? ` · plan as of ${planAsOf}` : ""} · best option per line, earliest due first
        </Text>
        {rows.length > 0 && (
          <span className="ml-auto">
            {late ? <Badge variant="destructive">{late} of {rows.length} at risk</Badge> : <Badge variant="primary">All on time</Badge>}
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[620px] text-xs">
          <thead className="text-kumo-subtle text-left">
            <tr>
              <th className="font-medium py-1 pr-2">Demand</th>
              <th className="font-medium py-1 pr-2">Due</th>
              <th className="font-medium py-1 pr-2">Best option</th>
              <th className="font-medium py-1 pr-2">Live-ready</th>
              <th className="font-medium py-1 pr-2">Gating parts</th>
              <th className="font-medium py-1 pr-2">Decision</th>
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.demandId} className="border-t border-kumo-line align-top">
                <td className="py-1.5 pr-2">
                  <span className="font-mono text-kumo-default">{r.demandId}</span>
                  <span className="block text-kumo-subtle">
                    {r.qty} x {r.configId} to {r.regionId}
                  </span>
                </td>
                <td className="py-1.5 pr-2 whitespace-nowrap">{r.dueDate}</td>
                <td className="py-1.5 pr-2">
                  {r.bestOptionLabel}
                  <span className="block text-kumo-subtle">{money(r.bestCost)}</span>
                </td>
                <td className={`py-1.5 pr-2 whitespace-nowrap ${r.onTime ? "text-kumo-success" : "text-kumo-danger"}`}>
                  {r.liveReady}
                  <span className="block">{slack(r.slackDays)}</span>
                </td>
                <td className="py-1.5 pr-2 font-mono whitespace-nowrap">{r.gatingSkus.length ? r.gatingSkus.join(", ") : <span className="text-kumo-subtle font-sans">none</span>}</td>
                <td className="py-1.5 pr-2">
                  {r.decision ? (
                    <span title={r.decision.optionLabel}>
                      <Badge variant="primary">{r.decision.id}</Badge>
                      <span className="block font-mono text-[10px] text-kumo-subtle mt-0.5">{r.decision.optionId}</span>
                    </span>
                  ) : (
                    <span className="text-kumo-subtle">open</span>
                  )}
                </td>
                <td className="py-1.5 text-right whitespace-nowrap space-x-1">
                  <button
                    type="button"
                    disabled={!onAsk}
                    className="text-[11px] px-2 py-0.5 rounded-md ring ring-kumo-line text-kumo-default hover:bg-kumo-control disabled:opacity-40"
                    onClick={() => onAsk?.(`Can we deliver ${r.demandId} on time?`)}
                  >
                    Check
                  </button>
                  <button
                    type="button"
                    disabled={!onAsk}
                    className="text-[11px] px-2 py-0.5 rounded-md ring ring-kumo-line text-kumo-default hover:bg-kumo-control disabled:opacity-40"
                    onClick={() => onAsk?.(`Compare options for ${r.demandId}`)}
                  >
                    Options
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
