"use client";

import { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import { Eye, Phone, PhoneOff, RotateCcw } from "lucide-react";
import { AgentTracePanel } from "@/components/AgentTracePanel";
import { CallPanel } from "@/components/CallPanel";
import { SignCamera } from "@/components/SignCamera";
import { useLiveKitPercept } from "@/lib/useLiveKitPercept";
import {
  createInitialCalendarEvents,
  DEFAULT_CUSTOM_SIGNS,
  DEMO_PRESETS,
} from "@/lib/presets";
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
  lastGuidance:
    "Connect Percept-1 or click Start Local Call to check your calendar and begin.",
  suggestedSigns: ["Thumb_Up", "Fingers_5", "Victory"],
};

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
            prev.lastGuidance.startsWith("Connected to Mazed Percept-1")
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

  // Poll session state during active calls or live Percept-1 sessions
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

  const handleEndCall = async () => {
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
  };

  const perceptBusy =
    percept.status === "connected" || percept.status === "connecting";

  return (
    <div className="studio-ambient min-h-screen bg-[#FAF9F6] text-[#141413]">
      {/* Slim Floating Studio Header */}
      <header className="sticky top-0 z-20 border-b border-stone-200/70 bg-[#FAF9F6]/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-5 py-3">
          {/* Brand + Live Status */}
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#141413] text-[#FAF9F6]">
              <svg
                viewBox="0 0 20 20"
                className="h-4 w-4"
                fill="none"
                aria-hidden="true"
              >
                <rect x="3" y="7" width="2.4" height="6" rx="1.2" fill="currentColor" />
                <rect x="8.8" y="3.5" width="2.4" height="13" rx="1.2" fill="currentColor" />
                <rect x="14.6" y="6" width="2.4" height="8" rx="1.2" fill="currentColor" />
              </svg>
            </div>
            <div className="flex items-baseline gap-2.5">
              <h1 className="font-serif text-2xl leading-none tracking-tight text-[#141413]">
                Unmute
              </h1>
              <span className="hidden items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#63615C] sm:inline-flex">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    percept.status === "connected"
                      ? "animate-pulse bg-emerald-500"
                      : session.callActive
                        ? "animate-pulse bg-amber-500"
                        : "bg-stone-400"
                  }`}
                />
                {percept.status === "connected"
                  ? "Percept-1 Live"
                  : session.callActive
                    ? "Local Call Active"
                    : "Studio Ready"}
              </span>
            </div>
          </div>

          {/* Center Segmented Mode Toggle */}
          <div className="inline-flex rounded-full border border-stone-200/80 bg-[#F3F1EC] p-1">
            <button
              type="button"
              onClick={() => void handleModeChange("call")}
              className={`relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                mode === "call"
                  ? "text-[#141413]"
                  : "text-[#63615C] hover:text-[#141413]"
              }`}
            >
              {mode === "call" && (
                <motion.span
                  layoutId="mode-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-white shadow-xs"
                />
              )}
              <Phone className="relative z-10 h-3.5 w-3.5" />
              <span className="relative z-10">Live Call</span>
            </button>

            <button
              type="button"
              onClick={() => void handleModeChange("vision")}
              className={`relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                mode === "vision"
                  ? "text-[#141413]"
                  : "text-[#63615C] hover:text-[#141413]"
              }`}
            >
              {mode === "vision" && (
                <motion.span
                  layoutId="mode-pill"
                  transition={{ type: "spring", stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-full bg-white shadow-xs"
                />
              )}
              <Eye className="relative z-10 h-3.5 w-3.5" />
              <span className="relative z-10">Vision Assist</span>
            </button>
          </div>

          {/* Right Actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3.5 py-1.5 text-xs font-medium text-[#63615C] transition hover:border-stone-300 hover:text-[#141413]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              disabled={busy || (!session.callActive && perceptBusy)}
              title={
                perceptBusy
                  ? "Percept-1 is active. Disconnect Percept-1 before starting a local fallback call."
                  : undefined
              }
              onClick={
                session.callActive
                  ? () => void handleEndCall()
                  : () => {
                      if (perceptBusy) return;
                      void dispatchAgent({
                        inputType: "start_call",
                        payload: `Calling ${targetBusiness}: ${goal}`,
                      });
                    }
              }
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition disabled:opacity-45 ${
                session.callActive
                  ? "bg-rose-600 text-white hover:bg-rose-500"
                  : perceptBusy
                    ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "bg-[#141413] text-[#FAF9F6] hover:bg-[#2a2a28]"
              }`}
            >
              {session.callActive ? (
                <>
                  <PhoneOff className="h-3.5 w-3.5" /> End Local Call
                </>
              ) : perceptBusy ? (
                <>
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  Percept-1 Live
                </>
              ) : (
                <>
                  <Phone className="h-3.5 w-3.5" /> Start Local Call
                </>
              )}
            </motion.button>
          </div>
        </div>
      </header>

      {errorBanner && (
        <div className="mx-auto mt-3 max-w-[1440px] px-5">
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-900">
            <strong className="font-semibold">Error: </strong>
            {errorBanner}
          </div>
        </div>
      )}

      {/* Immediate 3-Column Studio Workspace */}
      <main className="mx-auto grid max-w-[1440px] grid-cols-1 items-start gap-5 p-5 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <SignCamera
            connected={percept.status === "connected"}
            onAslMessage={(phrase) => handleUserWhisper(phrase, true)}
            mode={mode}
            customSigns={customSigns}
            onUpdateCustomSigns={setCustomSigns}
            suggestedSigns={session.suggestedSigns}
            busy={busy}
            onSignTrigger={(ev: SignEvent) => void handleSignTrigger(ev)}
            onCameraSnap={(imageBase64, prompt) =>
              dispatchAgent({
                inputType: "camera_frame",
                payload: prompt,
                imageBase64,
              })
            }
          />
        </div>

        <div className="lg:col-span-5">
          <CallPanel
            targetBusiness={targetBusiness}
            goal={goal}
            messages={session.messages}
            lastGuidance={session.lastGuidance}
            suggestedSigns={session.suggestedSigns}
            busy={busy}
            autoSpeak={autoSpeak}
            onToggleAutoSpeak={() => setAutoSpeak((v) => !v)}
            onSelectPreset={handleSelectPreset}
            onChangeTargetBusiness={setTargetBusiness}
            onChangeGoal={setGoal}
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
            onSendUserText={(text) => void handleUserWhisper(text)}
            perceptConfigured={percept.configured}
            perceptStatus={percept.status}
            perceptError={percept.error}
            perceptMicEnabled={percept.micEnabled}
            perceptCameraShared={percept.cameraShared}
            perceptAgentJoined={percept.agentJoined}
            onConnectPercept={async () => {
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
                  lastGuidance:
                    "Connected to Mazed Percept-1 — speak as the receptionist or hold up a sign to steer.",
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
            }}
            onDisconnectPercept={() => void percept.disconnect()}
            onTogglePerceptMic={() => void percept.toggleMic()}
            onTogglePerceptCamera={() =>
              void percept.setCameraSharing(!percept.cameraShared)
            }
          />
        </div>

        <div className="lg:col-span-3">
          <AgentTracePanel
            toolTraces={session.toolTraces}
            calendar={session.calendar}
            emails={session.emails}
          />
        </div>
      </main>
    </div>
  );
}
