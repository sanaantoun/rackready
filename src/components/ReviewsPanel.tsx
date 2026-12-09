import { Badge, Button, Text } from "@cloudflare/kumo";
import { CalendarCheckIcon, CircleNotchIcon, PlayIcon } from "@phosphor-icons/react";
import { Streamdown } from "streamdown";
import type { ReviewView } from "../review";

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Delta({ value, money: isMoney, goodWhenDown = true }: { value: number; money?: boolean; goodWhenDown?: boolean }) {
  if (value === 0) return <span className="text-kumo-subtle"> (no change)</span>;
  const good = goodWhenDown ? value < 0 : value > 0;
  const text = `${value > 0 ? "+" : "−"}${isMoney ? money(Math.abs(value)) : Math.abs(value)}`;
  return <span className={good ? "text-kumo-success" : "text-kumo-danger"}> ({text})</span>;
}

function Kpi({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg ring ring-kumo-line px-3 py-2 min-w-0">
      <span className="block text-[11px] text-kumo-subtle">{label}</span>
      <span className="block text-sm text-kumo-default font-medium">{children}</span>
    </div>
  );
}

function ReviewBody({ review }: { review: ReviewView }) {
  const f = review.facts;
  const c = review.change;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-mono text-xs text-kumo-default">{review.id}</span>
        <span className="text-xs text-kumo-subtle">{when(review.createdAt)}</span>
        <Badge variant="secondary">{review.trigger === "weekly" ? "Weekly (scheduled)" : "Run manually"}</Badge>
        {review.summarySource === "fallback" && <Badge variant="secondary">Rule-based summary (LLM unavailable)</Badge>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Kpi label="Demand lines on time">
          {f.linesOnTime} of {f.demandLines}
          {c && <Delta value={-c.linesAtRisk} goodWhenDown={false} />}
        </Kpi>
        <Kpi label="Parts short or late">
          {f.skusShort}
          {c && <Delta value={c.skusShort} />}
        </Kpi>
        <Kpi label="Hardware value at risk">
          {money(f.valueAtRisk)}
          {c && <Delta value={c.valueAtRisk} money />}
        </Kpi>
      </div>
      <Streamdown className="sd-theme text-sm" controls={false}>
        {review.summary}
      </Streamdown>
    </div>
  );
}

/** Weekly shortage reviews (scheduled by the agent) with a Run now button. */
export function ReviewsPanel({
  reviews,
  nextReviewAt,
  running,
  onRunNow
}: {
  reviews: ReviewView[];
  nextReviewAt: string | null;
  running: boolean;
  /** Undefined while disconnected. */
  onRunNow?: () => void;
}) {
  const [latest, ...older] = reviews;
  return (
    <div className="relative z-10 px-5 py-3 bg-kumo-base border-b border-kumo-line shadow-sm max-h-[55vh] overflow-y-auto">
      <div className="max-w-3xl mx-auto pl-3 border-l-2 border-kumo-warning space-y-3">
        <div className="flex items-center gap-2 flex-wrap">
          <CalendarCheckIcon size={14} className="text-kumo-warning" />
          <Text size="xs" variant="secondary">
            Weekly shortage review{nextReviewAt ? ` · next scheduled ${when(nextReviewAt)}` : ""}
          </Text>
          <span className="ml-auto">
            <Button
              size="sm"
              variant="primary"
              icon={running ? <CircleNotchIcon size={14} className="animate-spin" /> : <PlayIcon size={14} />}
              disabled={running || !onRunNow}
              onClick={onRunNow}
            >
              {running ? "Running…" : "Run now"}
            </Button>
          </span>
        </div>
        {!latest && (
          <Text size="xs" variant="secondary">
            No reviews yet. The agent runs one every Monday, or click Run now.
          </Text>
        )}
        {latest && <ReviewBody review={latest} />}
        {older.length > 0 && (
          <details className="text-xs">
            <summary className="text-kumo-subtle cursor-pointer select-none">{older.length} earlier review(s)</summary>
            <div className="mt-2 space-y-4">
              {older.map((r) => (
                <div key={r.id} className="pt-3 border-t border-kumo-line">
                  <ReviewBody review={r} />
                </div>
              ))}
            </div>
          </details>
        )}
      </div>
    </div>
  );
}
