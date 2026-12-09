import { useEffect, useState } from "react";
import { Button } from "@cloudflare/kumo";
import { ArrowLeftIcon, ArrowRightIcon, CaretDownIcon, CaretUpIcon, CircleNotchIcon, CompassIcon, HandPointingIcon, XIcon } from "@phosphor-icons/react";
import type { WorkspaceTab } from "./Workspace";

/** What a tour step can do on the user's behalf. */
export interface TourActions {
  openPage: (tab: WorkspaceTab) => void;
  closePage: () => void;
  /** Undefined while the agent is busy or disconnected. */
  send?: (text: string) => void;
  runReview: () => void;
  resetDemo: () => Promise<void>;
}

interface TourStep {
  title: string;
  /** Why a planner cares. */
  why: string;
  /** How to do it yourself. */
  how: string;
  /** Button label for the automated action, if any. */
  doLabel?: string;
  /** True when the action sends a chat message (needs the agent to be free). */
  needsAgent?: boolean;
  run?: (a: TourActions) => void;
  /** Element to highlight: the control you'd use, or the result to look at. */
  target?: () => Element | null;
}

const $ = (sel: string) => document.querySelector(sel);
const lastTour = (name: string) => [...document.querySelectorAll(`[data-tour="${name}"]`)].at(-1) ?? null;

const STEPS: TourStep[] = [
  {
    title: "Welcome to RackReady",
    why: "RackReady plans how server hardware gets from L10 (server build) to L11 (full rack integration) and into each region. It checks parts, compares integrators against direct ship, books capacity, and reports shortages every week.",
    how: "This tour takes about 3 minutes. Each step explains a feature and has a button that does it for you, or you can click the highlighted control yourself. All data is synthetic.",
    doLabel: "Start with fresh demo data",
    run: (a) => void a.resetDemo()
  },
  {
    title: "1 · The demand board",
    why: "Every open demand line on one page: when it's due, the best way to fulfil it, whether it lands on time, and which parts are holding it up. This is where a planner starts the day.",
    how: "Click Board in the header. Each row has Check (run a readiness check) and Options (compare ways to fulfil it).",
    doLabel: "Open the board",
    run: (a) => a.openPage("board"),
    target: () => $("dialog table")?.closest(".rounded-xl") ?? $('button[aria-label="Open demand board"]')
  },
  {
    title: "2 · Compare fulfilment options",
    why: "For one line, the agent compares full rack integration at each integrator, direct ship of L10 nodes with racking on site, and splitting the order across both. On-time options rank first (cheapest first), then the least late.",
    how: "Click Options on a board row, or type a question like the one below in the chat box. Each option has a Book this button.",
    doLabel: "Ask: Compare options for DMD-006",
    needsAgent: true,
    run: (a) => a.send?.("Compare options for DMD-006"),
    target: () => $("textarea")
  },
  {
    title: "3 · Readiness check (a Cloudflare Workflow)",
    why: "A full readiness check runs as a durable, multi-step Workflow: BOM explosion → inventory check → integrator capacity → ranked options. Each step is saved, so it survives restarts, and you can watch it progress.",
    how: "Click Check on a board row, or ask 'Can we deliver DMD-005 on time?'. Watch the Workflow bar under the header.",
    doLabel: "Ask: Can we deliver DMD-005 on time?",
    needsAgent: true,
    run: (a) => a.send?.("Can we deliver DMD-005 on time?"),
    target: () => lastTour("workflow") ?? $("textarea")
  },
  {
    title: "4 · Book a decision (you approve)",
    why: "The agent proposes, and you decide. The approval card shows a verdict computed from the plan, the integrator window it books, and any other line it would push back. Nothing is saved until you click Approve.",
    how: "Click Book this on an option. Read the card, then click Approve and save yourself; the tour never approves for you.",
    doLabel: "Ask: Book DMD-005 with Integrator A",
    needsAgent: true,
    run: (a) => a.send?.("Book DMD-005 with option L11:INT-APAC."),
    target: () => lastTour("approval") ?? $("textarea")
  },
  {
    title: "5 · Integrator capacity",
    why: "An integrator builds one order at a time. Solid bars are booked by approved decisions; outlined bars are where undecided lines would go. If you approved DMD-005, DMD-006 has moved behind it.",
    how: "Click Capacity in the header. Lines competing for the same weeks get a ⚠ and an Options button.",
    doLabel: "Open Capacity",
    run: (a) => a.openPage("capacity"),
    target: () => $("dialog [data-tour=capacity]") ?? $('button[aria-label="Open capacity timeline"]')
  },
  {
    title: "6 · Tariff what-if",
    why: "Tariffs on cross-region shipments change which integrator is cheapest. The scenario re-costs every rack config and region lane and flags where the cheapest integrator switches.",
    how: "Ask in the chat, for example: 'What if a 25% tariff hits Integrator A?'",
    doLabel: "Ask: 25% tariff on Integrator A",
    needsAgent: true,
    run: (a) => {
      a.closePage();
      a.send?.("What if a 25% tariff hits Integrator A?");
    },
    target: () => $("textarea")
  },
  {
    title: "7 · Weekly shortage review",
    why: "Every Monday the agent checks all demand against stock and open POs, then writes a 4-bullet executive summary: status, biggest risk, actions, and what changed since last week.",
    how: "Click Review in the header, then Run now for a fresh one.",
    doLabel: "Open Review and run it",
    run: (a) => {
      a.openPage("reviews");
      setTimeout(() => a.runReview(), 300);
    },
    target: () => $("dialog [data-tour=review-run]") ?? $('button[aria-label="Open weekly review"]')
  },
  {
    title: "That's RackReady",
    why: "You've seen the demand board, option comparison, the readiness Workflow, approval-gated decisions that book capacity, the capacity timeline, a tariff what-if and the weekly review.",
    how: "Keep exploring in the chat, or reset so the next person starts clean. You can take the tour again from the compass button in the header.",
    doLabel: "Reset demo data",
    run: (a) => {
      a.closePage();
      void a.resetDemo();
    }
  }
];

/** Outline the step's target and keep it in view; re-check while the agent is still producing it. */
function useHighlight(find: (() => Element | null) | undefined, key: number) {
  useEffect(() => {
    if (!find) return;
    let current: Element | null = null;
    let scrolled = false;
    const apply = () => {
      const el = find();
      if (el === current) return;
      current?.classList.remove("tour-highlight");
      current = el;
      if (el) {
        el.classList.add("tour-highlight");
        if (!scrolled) {
          el.scrollIntoView({ block: "center", behavior: "smooth" });
          scrolled = true;
        }
      }
    };
    apply();
    const id = window.setInterval(apply, 600);
    return () => {
      window.clearInterval(id);
      current?.classList.remove("tour-highlight");
    };
  }, [find, key]);
}

export function Tour({ step, onStep, onClose, actions, busy }: {
  step: number;
  onStep: (n: number) => void;
  onClose: () => void;
  actions: TourActions;
  /** Agent is answering: chat actions wait. */
  busy: boolean;
}) {
  const s = STEPS[step];
  const last = step === STEPS.length - 1;
  const [done, setDone] = useState(false);
  const [minimised, setMinimised] = useState(false);
  useEffect(() => {
    setDone(false);
    setMinimised(false);
  }, [step]);
  useHighlight(s.target, step);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const blocked = Boolean(s.needsAgent && (busy || !actions.send));
  const doIt = () => {
    s.run?.(actions);
    setDone(true);
  };

  const position = "fixed z-50 right-4 bottom-28";
  if (minimised) {
    return (
      <button
        type="button"
        onClick={() => setMinimised(false)}
        className={`${position} flex items-center gap-2 rounded-full bg-kumo-base ring-2 ring-kumo-brand shadow-lg px-3 py-2 text-sm text-kumo-default`}
        aria-label="Show the guided tour"
      >
        <CompassIcon size={16} className="text-kumo-brand" />
        Tour · {step === 0 ? "start" : last ? "done" : `step ${step} of ${STEPS.length - 2}`}
        <CaretUpIcon size={14} />
      </button>
    );
  }

  return (
    <section
      aria-label="Guided tour"
      aria-live="polite"
      className={`${position} w-[360px] max-w-[calc(100vw-2rem)] rounded-xl bg-kumo-base ring-2 ring-kumo-brand shadow-xl p-4 space-y-3`}
    >
      <div className="flex items-center gap-2">
        <CompassIcon size={16} className="text-kumo-brand" />
        <span className="text-xs text-kumo-subtle">
          {step === 0 ? "Guided tour" : last ? "Tour complete" : `Step ${step} of ${STEPS.length - 2}`}
        </span>
        <div className="ml-auto flex gap-1" aria-hidden>
          {STEPS.map((_, i) => (
            <span key={i} className={`h-1.5 w-3 rounded-full ${i <= step ? "bg-kumo-brand" : "bg-kumo-line"}`} />
          ))}
        </div>
        <Button variant="ghost" shape="square" size="xs" icon={<CaretDownIcon size={14} />} onClick={() => setMinimised(true)} aria-label="Minimise tour" title="Minimise so you can click underneath" />
        <Button variant="ghost" shape="square" size="xs" icon={<XIcon size={14} />} onClick={onClose} aria-label="End tour" title="End tour" />
      </div>

      <div className="space-y-1.5">
        <h2 className="text-base font-semibold text-kumo-default">{s.title}</h2>
        <p className="text-sm text-kumo-default">{s.why}</p>
        <p className="text-xs text-kumo-subtle flex gap-1.5">
          <HandPointingIcon size={14} className="shrink-0 mt-px text-kumo-brand" />
          <span>{s.how}</span>
        </p>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {s.run && (
          <Button
            size="sm"
            variant={done ? "secondary" : "primary"}
            disabled={blocked}
            icon={blocked && busy ? <CircleNotchIcon size={14} className="animate-spin" /> : undefined}
            onClick={doIt}
          >
            {blocked && busy ? "Agent is answering…" : done ? "Done · do it again" : s.doLabel}
          </Button>
        )}
        <div className="ml-auto flex gap-1.5">
          {step > 0 && (
            <Button size="sm" variant="ghost" icon={<ArrowLeftIcon size={14} />} onClick={() => onStep(step - 1)} aria-label="Previous step" />
          )}
          {last ? (
            <Button size="sm" variant={done ? "primary" : "secondary"} onClick={onClose}>
              Finish
            </Button>
          ) : (
            <Button
              size="sm"
              variant={done || !s.run ? "primary" : "secondary"}
              icon={<ArrowRightIcon size={14} />}
              onClick={() => onStep(step + 1)}
            >
              Next
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
