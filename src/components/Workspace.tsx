import { useEffect, useRef } from "react";
import { Button } from "@cloudflare/kumo";
import { CalendarCheckIcon, ChartBarHorizontalIcon, ListChecksIcon, ScalesIcon, XIcon } from "@phosphor-icons/react";

export type WorkspaceTab = "board" | "capacity" | "decisions" | "reviews";

const TABS: { key: WorkspaceTab; label: string; icon: typeof ListChecksIcon; blurb: string }[] = [
  {
    key: "board",
    label: "Demand board",
    icon: ListChecksIcon,
    blurb:
      "Every open demand line with its best fulfilment option, live-ready date against the due date, and the parts holding it up. Check or Options asks the agent and takes you back to the chat."
  },
  {
    key: "capacity",
    label: "Capacity",
    icon: ChartBarHorizontalIcon,
    blurb:
      "When each integrator is busy. Solid bars are booked by approved decisions; outlined bars are where undecided lines would go with their best option. An integrator builds one order at a time, so overlapping bars compete: whichever you book first goes first."
  },
  {
    key: "decisions",
    label: "Decision log",
    icon: ScalesIcon,
    blurb:
      "Allocations you approved. Nothing lands here without your approval, and a newer decision for the same demand line supersedes the older one."
  },
  {
    key: "reviews",
    label: "Weekly review",
    icon: CalendarCheckIcon,
    blurb:
      "Every Monday the agent checks all open demand against stock and open POs and writes a short executive summary. Run now for a fresh one."
  }
];

/**
 * Full-screen view over the chat for the planning pages (board, decisions,
 * review). Tabs switch pages; X or Esc returns to the chat.
 */
export function Workspace({
  tab,
  onTab,
  onClose,
  counts = {},
  children
}: {
  tab: WorkspaceTab;
  onTab: (t: WorkspaceTab) => void;
  onClose: () => void;
  counts?: Partial<Record<WorkspaceTab, number>>;
  children: React.ReactNode;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const current = TABS.find((t) => t.key === tab)!;
  return (
    <dialog open className="fixed inset-0 z-40 m-0 p-0 border-0 w-full h-full max-w-none max-h-none flex flex-col bg-kumo-elevated text-kumo-default" aria-label={current.label}>
      <div className="bg-kumo-base border-b border-kumo-line shadow-sm">
        <div className="max-w-5xl mx-auto px-5 flex items-center gap-1">
          <div role="tablist" className="flex items-center gap-1 overflow-x-auto">
            {TABS.map((t) => {
              const active = t.key === tab;
              const Icon = t.icon;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onTab(t.key)}
                  className={`flex items-center gap-2 px-3 py-3.5 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors ${
                    active
                      ? "border-kumo-brand text-kumo-default font-medium"
                      : "border-transparent text-kumo-subtle hover:text-kumo-default"
                  }`}
                >
                  <Icon size={16} />
                  {t.label}
                  {counts[t.key] ? (
                    <span className="text-[11px] rounded-full px-1.5 py-px bg-kumo-control text-kumo-default">{counts[t.key]}</span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <Button
            ref={closeRef}
            variant="ghost"
            className="ml-auto shrink-0"
            icon={<XIcon size={18} />}
            onClick={onClose}
            aria-label="Back to chat (Esc)"
            title="Back to chat (Esc)"
          >
            <span className="hidden sm:inline">Back to chat</span>
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-5xl mx-auto px-5 py-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-kumo-default">{current.label}</h2>
            <p className="text-sm text-kumo-subtle max-w-3xl">{current.blurb}</p>
          </div>
          {children}
        </div>
      </div>
    </dialog>
  );
}
