import { Badge, Text } from "@cloudflare/kumo";
import { ScalesIcon } from "@phosphor-icons/react";
import type { DecisionView } from "../decisions";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** Approved allocation decisions, newest first, from synced agent state. */
export function DecisionLog({ decisions }: { decisions: DecisionView[] }) {
  const superseded = new Set(decisions.map((d) => d.supersedes).filter(Boolean));
  return (
    <div className="relative z-10 px-5 py-3 bg-kumo-base border-b border-kumo-line shadow-sm max-h-[40vh] overflow-y-auto">
      <div className="max-w-3xl mx-auto pl-3 border-l-2 border-kumo-success space-y-2">
        <div className="flex items-center gap-1.5">
          <ScalesIcon size={14} className="text-kumo-success" />
          <Text size="xs" variant="secondary">
            Decision log · approved allocations only
          </Text>
        </div>
        {decisions.length === 0 && (
          <Text size="xs" variant="secondary">
            No decisions yet. Ask the agent to commit an option, then approve it.
          </Text>
        )}
        {decisions.length > 0 && (
          <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-xs">
            <thead className="text-kumo-subtle text-left">
              <tr>
                <th className="font-medium py-1 pr-2">Decision</th>
                <th className="font-medium py-1 pr-2">Order</th>
                <th className="font-medium py-1 pr-2">Option</th>
                <th className="font-medium py-1 pr-2">Live-ready</th>
                <th className="font-medium py-1 text-right">Cost</th>
              </tr>
            </thead>
            <tbody>
              {decisions.map((d) => {
                const old = superseded.has(d.id);
                return (
                  <tr key={d.id} className={`border-t border-kumo-line align-top ${old ? "opacity-50" : ""}`}>
                    <td className="py-1.5 pr-2 whitespace-nowrap">
                      <span className="font-mono">{d.id}</span>
                      <span className="block text-kumo-subtle">{new Date(d.createdAt).toLocaleString()}</span>
                      {old && <Badge variant="secondary">Superseded</Badge>}
                    </td>
                    <td className="py-1.5 pr-2">
                      {d.demandId ? `${d.demandId}: ` : ""}
                      {d.qty} x {d.configId} to {d.regionId}
                      <span className="block text-kumo-subtle">due {d.dueDate}</span>
                    </td>
                    <td className="py-1.5 pr-2">
                      {d.optionLabel}
                      <span className="block text-kumo-subtle italic">“{d.rationale}”</span>
                    </td>
                    <td className={`py-1.5 pr-2 whitespace-nowrap ${d.onTime ? "text-kumo-success" : "text-kumo-danger"}`}>
                      {d.liveReady}
                      <span className="block">{d.onTime ? `${d.slackDays}d early` : `${-d.slackDays}d late`}</span>
                    </td>
                    <td className="py-1.5 text-right whitespace-nowrap">{money(d.totalCost)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        )}
      </div>
    </div>
  );
}
