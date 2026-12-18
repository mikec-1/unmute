"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Calendar,
  Eye,
  Phone,
  PhoneOff,
  RotateCcw,
} from "lucide-react";
import { AgentTracePanel } from "@/components/AgentTracePanel";
import { CallPanel } from "@/components/CallPanel";
import { SignCamera } from "@/components/SignCamera";
import {
  createInitialCalendarEvents,
  DEFAULT_CUSTOM_SIGNS,
  DEMO_PRESETS,
} from "@/lib/presets";
import { useLiveKitPercept } from "@/lib/useLiveKitPercept";
import type {
  AgentInputType,
  AgentResponse,
  AppMode,
  CustomSignMap,
  GestureKey,
  SessionState,
  SignEvent,
} from "@/lib/types";

const INITIAL_UI_STATE: SessionState = {
  activeMode: "call",
  activeGoal: DEMO_PRESETS[0].goal,
  targetBusiness: DEMO_PRESETS[0].targetBusiness,
  userName: "Mike",
  userEmail: "mike@example.com",
  callActive: false,
  messages: [],
  toolTraces: [],
  calendar: createInitialCalendarEvents(),
  emails: [],
  pendingUserSigns: [],
  lastGuidance: "14:00–15:30 busy · 17:00 free",
  suggestedSigns: ["Thumb_Up", "Fingers_5", "Closed_Fist"],
};

function getPresetShortLabel(id: string, fallback: string): string {
  if (id === "doctor-huber") return "Dr. Huber";
  if (id === "figlmueller") return "Figlmüller";
  if (id === "heating-tech") return "WienTherm";
  return fallback;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const s = (seconds % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

export default function HomePage() {
  const [session, setSession] = useState<SessionState>(INITIAL_UI_STATE);
  const [mode, setMode] = useState<AppMode>("call");
  const [targetBusiness, setTargetBusiness] = useState(
    DEMO_PRESETS[0].targetBusiness
  );
  const [goal, setGoal] = useState(DEMO_PRESETS[0].goal);
  const [customSigns, setCustomSigns] = useState<CustomSignMap>(
    DEFAULT_CUSTOM_SIGNS
  );
  const [busy, setBusy] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [startCameraSignal, setStartCameraSignal] = useState(0);

  const refreshState = useCallback(async () => {
    try {
      const r = await fetch("/api/state");
      const data = (await r.json()) as { state?: SessionState };
      if (data.state) {
        setSession((prev) => ({
          ...data.state!,
          lastGuidance:
            data.state!.toolTraces.length === 0 &&
            data.state!.messages.length === 0 &&
            prev.lastGuidance.startsWith("Live call active")
              ? prev.lastGuidance
              : data.state!.lastGuidance,
          messages:
            data.state!.messages.length >= prev.messages.length
              ? data.state!.messages
              : prev.messages,
        }));
      }
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  const percept = useLiveKitPercept({
    onTranscript: (entry) => {
      if (!entry.isFinal) return;
      setSession((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          {
            id: `lk-${entry.id}-${Date.now()}`,
            speaker: entry.speaker,
            text: entry.text,
            timestamp: new Date().toISOString(),
            tone: "neutral",
          },
        ],
      }));
    },
    onAgentEvent: () => {
      void refreshState();
    },
  });

  const isCallLive = percept.status === "connected" || session.callActive;

  // Live call duration timer
  useEffect(() => {
    if (!isCallLive) {
      setElapsedSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isCallLive]);

  const speakText = useCallback(
    (text: string) => {
      if (
        percept.status === "connected" ||
        !autoSpeak ||
        typeof window === "undefined" ||
        !("speechSynthesis" in window)
      ) {
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.03;
      window.speechSynthesis.speak(utter);
    },
    [autoSpeak, percept.status]
  );

  // Initial sync from server session store
  useEffect(() => {
    fetch("/api/state")
      .then((r) => r.json())
      .then((data: { state?: SessionState }) => {
        if (data.state) {
          setSession(data.state);
          setMode(data.state.activeMode);
          setTargetBusiness(data.state.targetBusiness);
          setGoal(data.state.activeGoal);
        }
      })
      .catch(() => {
        // Ignore initial fetch errors
      });
  }, []);

  // Poll session state during active calls
  useEffect(() => {
    if (!session.callActive && percept.status !== "connected") return;
    const timer = setInterval(() => {
      void refreshState();
    }, 2500);
    return () => clearInterval(timer);
  }, [session.callActive, percept.status, refreshState]);

  const dispatchAgent = useCallback(
    async (params: {
      inputType: AgentInputType;
      payload: string;
      gesture?: GestureKey;
      imageBase64?: string;
    }) => {
      setBusy(true);
      setErrorBanner(null);
      try {
        const res = await fetch("/api/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode,
            inputType: params.inputType,
            payload: params.payload,
            gesture: params.gesture,
            goal,
            targetBusiness,
            customSigns,
            imageBase64: params.imageBase64,
          }),
        });
        const data = (await res.json()) as {
          response?: AgentResponse;
          state?: SessionState;
          error?: string;
        };
        if (!res.ok || data.error) {
          throw new Error(data.error || "Agent request failed");
        }
        if (data.state) {
          setSession(data.state);
        }
        if (data.response?.spokenReply) {
          speakText(data.response.spokenReply);
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Failed to reach Agent API"
        );
      } finally {
        setBusy(false);
      }
    },
    [mode, goal, targetBusiness, customSigns, speakText]
  );

  const handleSelectPreset = (presetId: string) => {
    const found = DEMO_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setTargetBusiness(found.targetBusiness);
    setGoal(found.goal);
  };

  const handleResetDemo = async () => {
    setErrorBanner(null);
    if (percept.status === "connected") {
      await percept.disconnect();
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    const res = await fetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reset",
        activeMode: mode,
        targetBusiness,
        activeGoal: goal,
      }),
    });
    const data = (await res.json()) as { state?: SessionState };
    if (data.state) setSession(data.state);
  };

  const handleModeChange = async (nextMode: AppMode) => {
    setMode(nextMode);
    if (percept.status === "connected") {
      await percept.sendMode(nextMode);
      if (nextMode === "vision" && !percept.cameraShared) {
        await percept.setCameraSharing(true);
      }
    }
  };

  const handleSignTrigger = async (ev: SignEvent) => {
    if (percept.status === "connected") {
      await percept.sendSign(ev.gesture, ev.meaning);
      setSession((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          {
            id: `sign-${Date.now()}`,
            speaker: "user_sign",
            text: ev.meaning,
            timestamp: new Date().toISOString(),
            tone: "neutral",
            gesture: ev.gesture,
          },
        ],
      }));
      return;
    }
    await dispatchAgent({
      inputType: "sign",
      payload: ev.meaning,
      gesture: ev.gesture,
    });
  };

  const handleUserWhisper = async (text: string, fromASL = false) => {
    if (percept.status === "connected") {
      if (!(await percept.sendWhisper(text))) return false;
      setSession((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          {
            id: `whisper-${Date.now()}`,
            speaker: "user_sign",
            text: `"${text}"`,
            timestamp: new Date().toISOString(),
            tone: "neutral",
          },
        ],
      }));
      return true;
    }
    if (fromASL) return false;
    await dispatchAgent({
      inputType: "text",
      payload: text,
    });
    return true;
  };

  const startPerceptSession = useCallback(async () => {
    if (
      !percept.configured ||
      percept.status === "connected" ||
      percept.status === "connecting"
    ) {
      return;
    }
    setErrorBanner(null);
    const res = await fetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reset",
        activeMode: mode,
        targetBusiness,
        activeGoal: goal,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      state?: SessionState;
    };
    if (data.state) {
      setSession({
        ...data.state,
        lastGuidance: `On call with ${targetBusiness}.`,
      });
    }
    await percept.connect({
      mode,
      targetBusiness,
      goal,
      userName: session.userName,
      userEmail: session.userEmail,
      publishCamera: mode === "vision",
    });
  }, [
    percept,
    mode,
    targetBusiness,
    goal,
    session.userName,
    session.userEmail,
  ]);

  const handlePrimaryCallClick = async () => {
    if (percept.status === "connecting") return;

    if (percept.status === "connected") {
      await percept.disconnect();
      return;
    }

    if (session.callActive) {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
      const res = await fetch("/api/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callActive: false }),
      });
      const data = (await res.json()) as { state?: SessionState };
      if (data.state) setSession(data.state);
      return;
    }

    setStartCameraSignal((n) => n + 1);

    if (percept.configured) {
      await startPerceptSession();
      return;
    }

    await dispatchAgent({
      inputType: "start_call",
      payload: `Calling ${targetBusiness}: ${goal}`,
    });
  };

  const activePreset = DEMO_PRESETS.find(
    (p) => p.targetBusiness === targetBusiness
  );
  const shortTargetName = activePreset
    ? getPresetShortLabel(activePreset.id, targetBusiness)
    : targetBusiness.split(" ").slice(0, 2).join(" ");

  const bookedCount = session.calendar.filter((c) => c.bookedByAgent).length;

  return (
    <div className="flex min-h-screen flex-col bg-[var(--canvas)] text-[var(--ink)] lg:h-dvh lg:overflow-hidden">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] bg-[var(--panel)] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-3 sm:gap-5">
          <h1 className="font-display text-[1.75rem] font-bold leading-none tracking-[-0.03em] text-[var(--ink)]">
            Unmute
          </h1>

          <select
            aria-label="Call destination"
            value={activePreset?.id ?? DEMO_PRESETS[0].id}
            onChange={(e) => handleSelectPreset(e.target.value)}
            className="max-w-[12rem] truncate border border-[var(--hairline)] bg-[var(--panel)] px-2.5 py-1.5 text-sm text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--tally)]"
          >
            {DEMO_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {getPresetShortLabel(p.id, p.label)}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-0.5 bg-[var(--canvas)] p-0.5">
            <button
              type="button"
              onClick={() => void handleModeChange("call")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors ${
                mode === "call"
                  ? "bg-[var(--ink)] text-white"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              <Phone className="h-3.5 w-3.5" strokeWidth={1.9} />
              Call
            </button>
            <button
              type="button"
              onClick={() => void handleModeChange("vision")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors ${
                mode === "vision"
                  ? "bg-[var(--ink)] text-white"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              <Eye className="h-3.5 w-3.5" strokeWidth={1.9} />
              Vision
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isCallLive && (
            <span className="hidden items-center gap-2 text-xs font-semibold text-[var(--ink)] sm:inline-flex">
              <span className="tally-live h-2.5 w-2.5 bg-[var(--tally)]" />
              {formatTimer(elapsedSeconds)}
            </span>
          )}

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-1.5 border border-[var(--hairline)] bg-[var(--panel)] px-2.5 py-1.5 text-sm font-medium text-[var(--ink)] transition hover:bg-[var(--canvas)]"
          >
            <Calendar className="h-3.5 w-3.5 text-[var(--ink-muted)]" strokeWidth={1.75} />
            Schedule
            {bookedCount > 0 && (
              <span className="tabular-nums text-[var(--live)]">{bookedCount}</span>
            )}
          </button>

          <button
            type="button"
            onClick={handleResetDemo}
            className="inline-flex items-center gap-1.5 px-2 py-1.5 text-sm font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
            title="Reset session"
          >
            <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>

          <button
            type="button"
            disabled={busy || percept.status === "connecting"}
            onClick={() => void handlePrimaryCallClick()}
            className={`inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold transition disabled:opacity-50 ${
              isCallLive
                ? "bg-[var(--danger)] text-white hover:opacity-90"
                : "bg-[var(--tally)] text-[var(--booth)] hover:brightness-105"
            }`}
          >
            {isCallLive ? (
              <>
                <PhoneOff className="h-3.5 w-3.5" strokeWidth={1.9} />
                End
              </>
            ) : percept.status === "connecting" ? (
              <span>Connecting…</span>
            ) : (
              <>
                <Phone className="h-3.5 w-3.5" strokeWidth={1.9} />
                Call {shortTargetName}
              </>
            )}
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="border-b border-rose-200 bg-rose-50 px-5 py-2 text-xs text-rose-900">
          <strong className="font-semibold">Error: </strong>
          {errorBanner}
        </div>
      )}

      <main className="grid flex-1 grid-cols-1 lg:grid-cols-12 lg:overflow-hidden">
        <div className="border-b border-[var(--hairline)] lg:col-span-9 lg:border-b-0 lg:border-r lg:overflow-hidden">
          <SignCamera
            connected={percept.status === "connected"}
            onAslMessage={(phrase) => handleUserWhisper(phrase, true)}
            mode={mode}
            customSigns={customSigns}
            onUpdateCustomSigns={setCustomSigns}
            suggestedSigns={session.suggestedSigns}
            busy={busy}
            perceptCameraShared={percept.cameraShared}
            startCameraSignal={startCameraSignal}
            onCameraStarted={() => {
              if (percept.configured && percept.status === "disconnected") {
                void startPerceptSession();
              }
            }}
            onSignTrigger={(ev: SignEvent) => void handleSignTrigger(ev)}
            onSendWhisper={(text) => void handleUserWhisper(text)}
            onCameraSnap={(imageBase64, prompt) =>
              dispatchAgent({
                inputType: "camera_frame",
                payload: prompt,
                imageBase64,
              })
            }
          />
        </div>

        <div className="lg:col-span-3 lg:overflow-hidden">
          <CallPanel
            targetBusiness={targetBusiness}
            goal={goal}
            callActive={session.callActive}
            elapsedLabel={formatTimer(elapsedSeconds)}
            messages={session.messages}
            calendar={session.calendar}
            emails={session.emails}
            toolTraces={session.toolTraces}
            lastGuidance={session.lastGuidance}
            suggestedSigns={session.suggestedSigns}
            busy={busy}
            autoSpeak={autoSpeak}
            onToggleAutoSpeak={() => setAutoSpeak((v) => !v)}
            onChangeTargetBusiness={setTargetBusiness}
            onChangeGoal={setGoal}
            onOpenScheduleDrawer={() => setDrawerOpen(true)}
            onSendReceptionistLine={(text) => {
              if (percept.status === "connecting") return;
              if (percept.status === "connected") {
                void percept.sendReceptionistText(text);
                setSession((prev) => ({
                  ...prev,
                  messages: [
                    ...prev.messages,
                    {
                      id: `rx-${Date.now()}`,
                      speaker: "receptionist",
                      text,
                      timestamp: new Date().toISOString(),
                      tone: "question",
                    },
                  ],
                }));
                return;
              }
              void dispatchAgent({
                inputType: "receptionist_speech",
                payload: text,
              });
            }}
            perceptStatus={percept.status}
            perceptError={percept.error}
            perceptMicEnabled={percept.micEnabled}
            perceptCameraShared={percept.cameraShared}
            perceptAgentJoined={percept.agentJoined}
            onTogglePerceptMic={() => void percept.toggleMic()}
            onTogglePerceptCamera={() =>
              void percept.setCameraSharing(!percept.cameraShared)
            }
          />
        </div>
      </main>

      <AgentTracePanel
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        toolTraces={session.toolTraces}
        calendar={session.calendar}
        emails={session.emails}
      />
    </div>
  );
}
