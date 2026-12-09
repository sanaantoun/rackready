import { Suspense, useCallback, useState, useEffect, useRef } from "react";
import { useAgent } from "agents/react";
import { useAgentChat } from "@cloudflare/ai-chat/react";
import { isToolUIPart, type UIMessage } from "ai";
import type { RackReadyAgent } from "./server";
import type { AgentState } from "./state";
import { WorkflowPanel } from "./components/WorkflowPanel";
import { DecisionLog } from "./components/DecisionLog";
import { DemandBoard } from "./components/DemandBoard";
import { ReviewsPanel } from "./components/ReviewsPanel";
import { Workspace, type WorkspaceTab } from "./components/Workspace";
import { CapacityTimeline } from "./components/CapacityTimeline";
import { Tour, type TourActions } from "./components/Tour";
import { ToolPartView, type PreviewDecision } from "./components/ToolCards";
import {
  Badge,
  Button,
  InputArea,
  PoweredByCloudflare,
  Switch,
  Text
} from "@cloudflare/kumo";
import { Toasty, useKumoToastManager } from "@cloudflare/kumo/components/toast";
import { Streamdown } from "streamdown";
import { code } from "@streamdown/code";
import {
  PaperPlaneRightIcon,
  StopIcon,
  TrashIcon,
  CircleIcon,
  MoonIcon,
  SunIcon,
  BrainIcon,
  CaretDownIcon,
  BugIcon,
  ScalesIcon,
  ChartBarHorizontalIcon,
  CompassIcon,
  ListChecksIcon,
  ArrowCounterClockwiseIcon,
  CalendarCheckIcon
} from "@phosphor-icons/react";

// ── Small components ──────────────────────────────────────────────────

function ThemeToggle() {
  const [dark, setDark] = useState(
    () => document.documentElement.getAttribute("data-mode") === "dark"
  );

  const toggle = useCallback(() => {
    const next = !dark;
    setDark(next);
    const mode = next ? "dark" : "light";
    document.documentElement.setAttribute("data-mode", mode);
    document.documentElement.style.colorScheme = mode;
    localStorage.setItem("theme", mode);
  }, [dark]);

  return (
    <Button
      variant="secondary"
      shape="square"
      icon={dark ? <SunIcon size={16} /> : <MoonIcon size={16} />}
      onClick={toggle}
      aria-label="Toggle theme"
    />
  );
}

// ── Main chat ─────────────────────────────────────────────────────────

function Chat() {
  const [connected, setConnected] = useState(false);
  const [input, setInput] = useState("");
  const [showDebug, setShowDebug] = useState(false);
  const [page, setPage] = useState<WorkspaceTab | null>(null);
  const closePage = useCallback(() => setPage(null), []);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const toasts = useKumoToastManager();
  const [agentState, setAgentState] = useState<AgentState | null>(null);

  const agent = useAgent<RackReadyAgent, AgentState>({
    agent: "RackReadyAgent",
    onStateUpdate: useCallback((s: AgentState) => setAgentState(s), []),
    onOpen: useCallback(() => setConnected(true), []),
    onClose: useCallback(() => setConnected(false), []),
    onError: useCallback(
      (error: Event) => console.error("WebSocket error:", error),
      []
    ),
    onMessage: useCallback(
      (message: MessageEvent) => {
        try {
          const data = JSON.parse(String(message.data));
          if (data.type === "scheduled-task") {
            toasts.add({
              title: "Scheduled task completed",
              description: data.description,
              timeout: 0
            });
          }
        } catch {
          // Not JSON or not our event
        }
      },
      [toasts]
    )
  });


  const {
    messages,
    sendMessage,
    clearHistory,
    addToolApprovalResponse,
    stop,
    status
  } = useAgentChat({
    agent,
    experimental_throttle: 100
  });

  const isStreaming = status === "streaming" || status === "submitted";

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // Re-focus the input after streaming ends
  useEffect(() => {
    if (!isStreaming && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [isStreaming]);

  const sendText = useCallback(
    (text: string) => sendMessage({ role: "user", parts: [{ type: "text", text }] }),
    [sendMessage]
  );

  const send = useCallback(() => {
    const text = input.trim();
    if (!text || isStreaming) return;
    setInput("");
    sendMessage({ role: "user", parts: [{ type: "text", text }] });
    if (textareaRef.current) textareaRef.current.style.height = "auto";
  }, [input, isStreaming, sendMessage]);

  const previewDecision: PreviewDecision = useCallback(
    (decisionInput) => agent.call("previewDecision", [decisionInput]),
    [agent]
  );
  const decisions = agentState?.decisions ?? [];
  const board = agentState?.demandBoard ?? [];
  const planAsOf = agentState?.planAsOf ?? null;
  const ask = isStreaming || !connected ? undefined : sendText;
  // From a full-screen page: go back to the chat so the answer is visible.
  const askFromPage = ask
    ? (text: string) => {
        setPage(null);
        ask(text);
      }
    : undefined;

  const reviews = agentState?.reviews ?? [];
  const runReviewNow = useCallback(async () => {
    try {
      await agent.call("runShortageReviewNow", []);
    } catch (e) {
      toasts.add({ title: "Review failed", description: e instanceof Error ? e.message : String(e) });
    }
  }, [agent, toasts]);

  const resetQuietly = useCallback(async () => {
    await agent.call("resetPlanData", []);
    clearHistory();
  }, [agent, clearHistory]);

  const resetDemo = useCallback(async () => {
    if (!window.confirm("Reset the demo? This restores the synthetic plan and clears decisions, Workflow runs and the chat.")) return;
    await resetQuietly();
    toasts.add({ title: "Demo reset", description: "Synthetic plan restored; decision log and chat cleared." });
  }, [resetQuietly, toasts]);

  // Guided tour: null when closed, otherwise the step index.
  const [tourStep, setTourStep] = useState<number | null>(null);
  const endTour = useCallback(() => setTourStep(null), []);
  const tourActions: TourActions = {
    openPage: setPage,
    closePage: () => setPage(null),
    // Like the board buttons: go back to the chat so the answer is visible.
    send: askFromPage,
    runReview: runReviewNow,
    resetDemo: resetQuietly
  };

  return (
    <div
      className="flex flex-col h-dvh overflow-hidden bg-kumo-elevated relative"
    >
      {/* Header */}
      <header className="shrink-0 px-5 py-4 bg-kumo-base border-b border-kumo-line">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="leading-tight">
              <h1 className="text-lg font-semibold text-kumo-default whitespace-nowrap">
                <span className="mr-2">🗄️</span>RackReady
              </h1>
              {planAsOf && (
                <span className="block text-[11px] text-kumo-subtle whitespace-nowrap">Plan as of {planAsOf}</span>
              )}
            </div>
            <Badge variant="secondary">
              Synthetic data
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1.5" title={connected ? "Connected" : "Disconnected"}>
              <CircleIcon
                size={8}
                weight="fill"
                className={connected ? "text-kumo-success" : "text-kumo-danger"}
              />
              <span className="hidden lg:inline text-xs text-kumo-subtle">
                {connected ? "Connected" : "Disconnected"}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <BugIcon size={14} className="text-kumo-inactive" />
              <Switch
                checked={showDebug}
                onCheckedChange={setShowDebug}
                size="sm"
                aria-label="Toggle debug mode"
              />
            </div>
            <Button
              variant="secondary"
              icon={<ListChecksIcon size={16} />}
              onClick={() => setPage("board")}
              aria-label="Open demand board"
              title="Demand board"
            >
              <span className="hidden lg:inline">Board</span>
            </Button>
            <Button
              variant="secondary"
              icon={<ChartBarHorizontalIcon size={16} />}
              onClick={() => setPage("capacity")}
              aria-label="Open capacity timeline"
              title="Integrator capacity"
            >
              <span className="hidden lg:inline">Capacity</span>
            </Button>
            <Button
              variant="secondary"
              icon={<ScalesIcon size={16} />}
              onClick={() => setPage("decisions")}
              aria-label="Open decision log"
              title="Decision log"
            >
              <span className="hidden lg:inline">Decisions</span>
              {decisions.length > 0 && <span className="text-xs">{decisions.length}</span>}
            </Button>
            <Button
              variant="secondary"
              icon={<CalendarCheckIcon size={16} />}
              onClick={() => setPage("reviews")}
              aria-label="Open weekly review"
              title="Weekly shortage review"
            >
              <span className="hidden lg:inline">Review</span>
            </Button>
            <Button
              variant={tourStep === null ? "secondary" : "primary"}
              icon={<CompassIcon size={16} />}
              onClick={() => setTourStep(tourStep === null ? 0 : null)}
              aria-label={tourStep === null ? "Take the guided tour" : "End the guided tour"}
              title="Guided tour"
            >
              <span className="hidden lg:inline">Tour</span>
            </Button>
            <ThemeToggle />
            <Button
              variant="secondary"
              shape="square"
              icon={<ArrowCounterClockwiseIcon size={16} />}
              onClick={resetDemo}
              aria-label="Reset demo data"
              title="Reset demo data"
            />
            <Button
              variant="secondary"
              shape="square"
              icon={<TrashIcon size={16} />}
              onClick={clearHistory}
              aria-label="Clear chat"
              title="Clear chat"
            />
          </div>
        </div>
      </header>

      {page && (
        <Workspace
          tab={page}
          onTab={setPage}
          onClose={closePage}
          counts={{ decisions: decisions.length }}
        >
          {page === "board" && (
            <div className="rounded-xl ring ring-kumo-line bg-kumo-base p-4">
              <DemandBoard rows={board} planAsOf={planAsOf} onAsk={askFromPage} />
            </div>
          )}
          {page === "capacity" && <CapacityTimeline data={agentState?.capacity ?? null} onAsk={askFromPage} />}
          {page === "decisions" && <DecisionLog decisions={decisions} onOpenBoard={() => setPage("board")} />}
          {page === "reviews" && (
            <ReviewsPanel
              reviews={reviews}
              nextReviewAt={agentState?.nextReviewAt ?? null}
              running={agentState?.reviewRunning ?? false}
              onRunNow={connected ? runReviewNow : undefined}
            />
          )}
        </Workspace>
      )}
      {tourStep !== null && (
        <Tour step={tourStep} onStep={setTourStep} onClose={endTour} actions={tourActions} busy={isStreaming} />
      )}
      <WorkflowPanel runs={agentState?.readinessRuns ?? []} />

      {/* Messages */}
      <div className="relative flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-5 py-6 space-y-5">
          {messages.length === 0 && (
            <div className="space-y-5">
              {tourStep === null && (
                <div className="rounded-xl bg-kumo-base ring-2 ring-kumo-brand/50 p-4 flex flex-wrap items-center gap-3">
                  <CompassIcon size={28} className="text-kumo-brand shrink-0" />
                  <div className="flex-1 min-w-[220px]">
                    <div className="font-semibold text-kumo-default">New here? Take the 3-minute tour</div>
                    <div className="text-sm text-kumo-subtle">
                      Step by step through each feature: what it does, why a planner cares, and how to use it.
                    </div>
                  </div>
                  <Button variant="primary" icon={<CompassIcon size={16} />} onClick={() => setTourStep(0)}>
                    Start the tour
                  </Button>
                </div>
              )}
              <div className="rounded-xl bg-kumo-base ring ring-kumo-line p-4">
                <DemandBoard rows={board} planAsOf={planAsOf} onAsk={ask} />
              </div>
              <div className="text-center space-y-2">
                <Text size="xs" variant="secondary">
                  Or ask the planning agent
                </Text>
                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    "Which parts are short right now?",
                    "What if a 25% tariff hits Integrator A?",
                    "Can we deliver 2 AI racks to APAC-SG by 2027-04-30?"
                  ].map((prompt) => (
                    <Button key={prompt} variant="outline" size="sm" disabled={!ask} onClick={() => ask?.(prompt)}>
                      {prompt}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((message: UIMessage, index: number) => {
            const isUser = message.role === "user";
            const isLastAssistant =
              message.role === "assistant" && index === messages.length - 1;

            return (
              <div key={message.id} className="space-y-2">
                {showDebug && (
                  <pre className="text-[11px] text-kumo-subtle bg-kumo-control rounded-lg p-3 overflow-auto max-h-64">
                    {JSON.stringify(message, null, 2)}
                  </pre>
                )}

                {/* Render parts in chronological (array) order */}
                {message.parts.map((part, i) => {
                  const key = `${message.id}-${i}`;

                  if (isToolUIPart(part)) {
                    return (
                      <ToolPartView
                        key={key}
                        part={part}
                        addToolApprovalResponse={addToolApprovalResponse}
                        previewDecision={previewDecision}
                        onAction={isStreaming || !connected ? undefined : sendText}
                      />
                    );
                  }

                  if (part.type === "reasoning") {
                    if (!part.text.trim()) return null;
                    const isDone = part.state === "done" || !isStreaming;
                    return (
                      <div key={key} className="flex justify-start">
                        <details className="max-w-[85%] w-full" open={!isDone}>
                          <summary className="flex items-center gap-2 cursor-pointer px-3 py-2 rounded-lg bg-purple-500/10 border border-purple-500/20 text-sm select-none">
                            <BrainIcon size={14} className="text-purple-400" />
                            <span className="font-medium text-kumo-default">
                              Reasoning
                            </span>
                            {isDone ? (
                              <span className="text-xs text-kumo-success">
                                Complete
                              </span>
                            ) : (
                              <span className="text-xs text-kumo-brand">
                                Thinking...
                              </span>
                            )}
                            <CaretDownIcon
                              size={14}
                              className="ml-auto text-kumo-inactive"
                            />
                          </summary>
                          <pre className="mt-2 px-3 py-2 rounded-lg bg-kumo-control text-xs text-kumo-default whitespace-pre-wrap overflow-auto max-h-64">
                            {part.text}
                          </pre>
                        </details>
                      </div>
                    );
                  }

                  if (part.type === "text") {
                    if (!part.text) return null;

                    if (isUser) {
                      return (
                        <div key={key} className="flex justify-end">
                          <div className="max-w-[85%] px-4 py-2.5 rounded-2xl rounded-br-md bg-kumo-contrast text-kumo-inverse leading-relaxed">
                            {part.text}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <div key={key} className="flex justify-start">
                        <div className="max-w-[85%] rounded-2xl rounded-bl-md bg-kumo-base text-kumo-default leading-relaxed">
                          <Streamdown
                            className="sd-theme rounded-2xl rounded-bl-md p-3"
                            plugins={{ code }}
                            controls={false}
                            isAnimating={isLastAssistant && isStreaming}
                          >
                            {part.text}
                          </Streamdown>
                        </div>
                      </div>
                    );
                  }

                  return null;
                })}
              </div>
            );
          })}

          <div ref={messagesEndRef} />
        </div>
      </div>

      {/* Input */}
      <div className="shrink-0 border-t border-kumo-line bg-kumo-base">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
          className="max-w-3xl mx-auto px-5 py-4"
        >
          <div className="flex items-end gap-3 rounded-xl border border-kumo-line bg-kumo-base p-3 shadow-sm focus-within:ring-2 focus-within:ring-kumo-ring focus-within:border-transparent transition-shadow">
            <InputArea
              ref={textareaRef}
              value={input}
              onValueChange={setInput}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              onInput={(e) => {
                const el = e.currentTarget;
                el.style.height = "auto";
                el.style.height = `${el.scrollHeight}px`;
              }}
              placeholder="Ask about readiness, shortages, options or tariffs..."
              disabled={!connected || isStreaming}
              rows={1}
              className="flex-1 ring-0! focus:ring-0! shadow-none! bg-transparent! outline-none! resize-none max-h-40"
            />
            {isStreaming ? (
              <Button
                type="button"
                variant="secondary"
                shape="square"
                aria-label="Stop generation"
                icon={<StopIcon size={18} />}
                onClick={stop}
                className="mb-0.5"
              />
            ) : (
              <Button
                type="submit"
                variant="primary"
                shape="square"
                aria-label="Send message"
                disabled={!input.trim() || !connected}
                icon={<PaperPlaneRightIcon size={18} />}
                className="mb-0.5"
              />
            )}
          </div>
        </form>
        <div className="flex justify-center pb-3">
          <PoweredByCloudflare href="https://developers.cloudflare.com/agents/" />
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <Toasty>
      <Suspense
        fallback={
          <div className="flex items-center justify-center h-screen text-kumo-inactive">
            Loading...
          </div>
        }
      >
        <Chat />
      </Suspense>
    </Toasty>
  );
}
