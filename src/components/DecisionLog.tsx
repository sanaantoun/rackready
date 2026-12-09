import { Badge, Button, Text } from "@cloudflare/kumo";
import { ScalesIcon } from "@phosphor-icons/react";
import type { DecisionView } from "../decisions";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** Approved allocation decisions, newest first, from synced agent state. */
export function DecisionLog({ decisions, onOpenBoard }: { decisions: DecisionView[]; onOpenBoard?: () => void }) {
  const superseded = new Set(decisions.map((d) => d.supersedes).filter(Boolean));
  return (
    <div>
      <div className="space-y-2">
        {decisions.length === 0 && (
          <div className="rounded-xl ring ring-kumo-line bg-kumo-base p-6 text-center space-y-3">
            <ScalesIcon size={28} className="mx-auto text-kumo-inactive" />
            <Text size="sm" variant="secondary">
              No decisions yet. Compare options for a demand line, click Book this, then approve it.
            </Text>
            {onOpenBoard && (
              <Button size="sm" variant="secondary" onClick={onOpenBoard}>
                Go to the demand board
              </Button>
            )}
          </div>
        )}
        {decisions.length > 0 && (
          <div className="overflow-x-auto rounded-xl ring ring-kumo-line bg-kumo-base px-4 py-2">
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
