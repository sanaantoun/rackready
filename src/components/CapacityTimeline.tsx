import { useState } from "react";
import { Button, Text } from "@cloudflare/kumo";
import { CheckCircleIcon, WarningCircleIcon, WarningIcon } from "@phosphor-icons/react";
import type { CapacityTimeline as Timeline, IntegratorTimeline, TimelineBar } from "../capacity";

const DAY = 86_400_000;
const t = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const short = (iso: string) =>
  new Date(t(iso)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const slackText = (b: { onTime: boolean; slackDays: number }) =>
  b.onTime ? `${b.slackDays}d early` : `${-b.slackDays}d late`;

/** Bars at the same integrator whose windows overlap (planned lines competing for the same weeks). */
function clashes(g: IntegratorTimeline, bar: TimelineBar): string[] {
  return g.bars
    .filter((o) => o !== bar && o.start < bar.end && bar.start < o.end)
    .map((o) => o.demandId ?? o.decisionId ?? "")
    .filter(Boolean);
}

/** Each competing pair once, where at least one side is not booked yet. */
function clashPairs(g: IntegratorTimeline): [string, string][] {
  const out: [string, string][] = [];
  g.bars.forEach((x, i) =>
    g.bars.slice(i + 1).forEach((y) => {
      if (x.kind === "booked" && y.kind === "booked") return;
      if (x.start < y.end && y.start < x.end && x.demandId && y.demandId && x.demandId !== y.demandId) {
        out.push([x.demandId, y.demandId]);
      }
    })
  );
  return out;
}

type Hover = { bar: TimelineBar; integrator: string; x: number; y: number } | null;

/**
 * Gantt-style view of integrator capacity. Booked windows (approved decisions)
 * are solid; planned windows (each undecided line's best option) are outlined.
 * The integrator builds one order at a time, so overlapping planned bars are
 * lines competing for the same weeks: booking one pushes the other back.
 */
export function CapacityTimeline({ data, onAsk }: { data: Timeline | null; onAsk?: (text: string) => void }) {
  const [hover, setHover] = useState<Hover>(null);
  if (!data) return <Text size="sm" variant="secondary">Loading…</Text>;

  const from = t(data.asOf);
  const span = t(data.until) - from;
  const pct = (iso: string) => `${Math.max(0, Math.min(100, ((t(iso) - from) / span) * 100))}%`;
  const width = (a: string, b: string) => `${Math.max(0.6, ((t(b) - t(a)) / span) * 100)}%`;

  // Month ticks across the range.
  const ticks: string[] = [];
  const d = new Date(from);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + 1);
  while (d.getTime() < t(data.until)) {
    ticks.push(d.toISOString().slice(0, 10));
    d.setUTCMonth(d.getUTCMonth() + 1);
  }

  const LABEL = "w-40 shrink-0";
  const VERDICT = "w-24 shrink-0 text-right";

  return (
    <div data-tour="capacity" className="space-y-4">
      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-kumo-subtle">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-6 h-2.5 rounded bg-kumo-brand" /> Booked (approved decision)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-6 h-2.5 rounded border-2 border-kumo-brand bg-kumo-base" /> Planned (best option, not booked)
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-6 h-2.5 rounded hatch" /> Existing backlog
        </span>
        <span className="flex items-center gap-1.5">
          <WarningIcon size={14} className="text-kumo-warning" /> Competing for the same weeks
        </span>
      </div>

      {data.integrators.map((g) => (
        <div key={g.integratorId} className="rounded-xl ring ring-kumo-line bg-kumo-base p-4 overflow-x-auto">
          <div className="min-w-[640px]">
            <div className="flex items-baseline gap-2 mb-3">
              <span className="font-semibold text-kumo-default">{g.name}</span>
              <span className="text-xs text-kumo-subtle">
                {g.location} · {g.capacityRacksPerWeek} racks/week · one order at a time
              </span>
            </div>

            {/* Axis */}
            <div className="flex items-end gap-3 text-[11px] text-kumo-subtle">
              <div className={LABEL} />
              <div className="relative flex-1 h-4">
                <span className="absolute left-0" title="Plan date">{short(data.asOf)}</span>
                {ticks.filter((m) => (t(m) - from) / span > 0.07).map((m) => (
                  <span key={m} className="absolute -translate-x-1/2" style={{ left: pct(m) }}>
                    {new Date(t(m)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })}
                  </span>
                ))}
              </div>
              <div className={VERDICT}>Live-ready vs due</div>
            </div>

            <div className="mt-1 space-y-1.5">
              {/* Backlog row */}
              <Row label={<><span className="text-kumo-default">Existing backlog</span><span className="block text-[11px] text-kumo-subtle">{g.backlogRacks} racks</span></>} labelClass={LABEL} verdictClass={VERDICT} ticks={ticks} pct={pct}>
                {g.backlogRacks > 0 && (
                  <div
                    className="absolute top-1.5 h-3 rounded hatch"
                    style={{ left: 0, width: width(data.asOf, g.backlogUntil) }}
                    title={`Backlog of ${g.backlogRacks} racks, clears ${short(g.backlogUntil)}`}
                  />
                )}
              </Row>

              {g.bars.length === 0 && (
                <div className="text-xs text-kumo-subtle pl-1 py-2">No lines planned or booked here.</div>
              )}

              {g.bars.map((b) => {
                const clash = clashes(g, b);
                const booked = b.kind === "booked";
                return (
                  <Row
                    key={`${b.kind}-${b.decisionId ?? ""}-${b.demandId}`}
                    labelClass={LABEL}
                    verdictClass={VERDICT}
                    ticks={ticks}
                    pct={pct}
                    label={
                      <>
                        <span className="font-mono text-kumo-default">{b.demandId ?? b.decisionId}</span>
                        <span className="text-kumo-subtle"> · {b.racks} rack{b.racks === 1 ? "" : "s"}</span>
                        <span className="block text-[11px] text-kumo-subtle">
                          {booked ? `Booked · ${b.decisionId}` : "Planned, not booked"}
                        </span>
                      </>
                    }
                    verdict={
                      <span className={`inline-flex items-center gap-1 ${b.onTime ? "text-kumo-success" : "text-kumo-danger"}`}>
                        {b.onTime ? <CheckCircleIcon size={13} /> : <WarningCircleIcon size={13} />}
                        <span className="text-kumo-default">{slackText(b)}</span>
                      </span>
                    }
                  >
                    <button
                      type="button"
                      aria-label={`${b.demandId}: ${booked ? "booked" : "planned"} ${short(b.start)} to ${short(b.end)}, live-ready ${short(b.liveReady)}, ${slackText(b)}`}
                      className={`absolute top-1 h-4 rounded cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-kumo-brand ${
                        booked ? "bg-kumo-brand ring-2 ring-kumo-base" : "border-2 border-kumo-brand bg-kumo-base"
                      }`}
                      style={{ left: pct(b.start), width: width(b.start, b.end) }}
                      onMouseEnter={(e) => setHover({ bar: b, integrator: g.integratorId, x: e.clientX, y: e.clientY })}
                      onMouseMove={(e) => setHover({ bar: b, integrator: g.integratorId, x: e.clientX, y: e.clientY })}
                      onMouseLeave={() => setHover(null)}
                      onFocus={(e) => {
                        const r = e.currentTarget.getBoundingClientRect();
                        setHover({ bar: b, integrator: g.integratorId, x: r.left + r.width / 2, y: r.top });
                      }}
                      onBlur={() => setHover(null)}
                    />
                    {clash.length > 0 && !booked && (
                      <span
                        className="absolute top-0.5 text-kumo-warning"
                        style={{ left: `calc(${pct(b.end)} + 4px)` }}
                        title={`Competes with ${clash.join(", ")} for the same weeks`}
                      >
                        <WarningIcon size={14} weight="fill" />
                      </span>
                    )}
                  </Row>
                );
              })}
            </div>

            {/* Contention callouts with a one-click way to act */}
            {clashPairs(g).map(([a, b]) => (
              <div key={`c-${a}-${b}`} className="mt-3 flex flex-wrap items-center gap-2 text-xs text-kumo-default">
                <WarningIcon size={14} className="text-kumo-warning" />
                <span>
                  <span className="font-mono">{a}</span> and <span className="font-mono">{b}</span> both need {g.name} in the same
                  weeks. Whichever is booked first goes first; the other slips.
                </span>
                {onAsk &&
                  [a, b].map((id) => (
                    <Button key={id} size="xs" variant="secondary" onClick={() => onAsk(`Compare options for ${id}`)}>
                      Options for {id}
                    </Button>
                  ))}
              </div>
            ))}
          </div>
        </div>
      ))}

      {hover && (
        <div
          role="tooltip"
          className="fixed z-50 pointer-events-none rounded-lg bg-kumo-base ring ring-kumo-line shadow-lg px-3 py-2 text-xs space-y-0.5"
          style={{ left: hover.x + 12, top: hover.y + 12 }}
        >
          <div className="font-medium text-kumo-default">
            <span className="font-mono">{hover.bar.demandId}</span> · {hover.bar.racks} racks at {hover.integrator}
          </div>
          <div className="text-kumo-subtle">
            {hover.bar.kind === "booked" ? `Booked by ${hover.bar.decisionId}` : "Best option, not booked yet"}
          </div>
          <div className="text-kumo-default">
            Integration {short(hover.bar.start)} → ships {short(hover.bar.end)}
          </div>
          <div className="text-kumo-default">
            Live-ready {short(hover.bar.liveReady)}, due {short(hover.bar.dueDate)} ({slackText(hover.bar)})
          </div>
        </div>
      )}
      <p className="text-xs text-kumo-subtle">
        Bars show the integration window (start to ship). Live-ready adds transit to the region.
        Duration is ⌈racks ÷ weekly capacity⌉ weeks. Hover a bar for dates.
      </p>
      <span className="sr-only">{Math.round(span / DAY)} days shown.</span>
    </div>
  );
}

function Row({
  label,
  verdict,
  children,
  labelClass,
  verdictClass,
  ticks,
  pct
}: {
  label: React.ReactNode;
  verdict?: React.ReactNode;
  children: React.ReactNode;
  labelClass: string;
  verdictClass: string;
  ticks: string[];
  pct: (iso: string) => string;
}) {
  return (
    <div className="flex items-center gap-3 text-xs">
      <div className={labelClass}>{label}</div>
      <div className="relative flex-1 h-6 rounded bg-kumo-elevated">
        {ticks.map((m) => (
          <span key={m} className="absolute top-0 bottom-0 w-px bg-kumo-line" style={{ left: pct(m) }} />
        ))}
        {children}
      </div>
      <div className={verdictClass}>{verdict}</div>
    </div>
  );
}
