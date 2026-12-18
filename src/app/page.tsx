"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, PhoneCall, RotateCcw, Sparkles } from "lucide-react";
import { AgentTracePanel } from "@/components/AgentTracePanel";
import { CallPanel } from "@/components/CallPanel";
import { SignCamera } from "@/components/SignCamera";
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
    "Pick a scenario and click Start Call, or show a gesture in the camera to steer live.",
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

  const speakText = useCallback(
    (text: string) => {
      if (!autoSpeak || typeof window === "undefined" || !("speechSynthesis" in window)) {
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.03;
      window.speechSynthesis.speak(utter);
    },
    [autoSpeak]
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

  // Poll session state during active calls so Mazed webhooks update the UI automatically
  useEffect(() => {
    if (!session.callActive) return;
    const timer = setInterval(() => {
      fetch("/api/state")
        .then((r) => r.json())
        .then((data: { state?: SessionState }) => {
          if (data.state) setSession(data.state);
        })
        .catch(() => {});
    }, 2500);
    return () => clearInterval(timer);
  }, [session.callActive]);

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
          err instanceof Error ? err.message : "Failed to reach Grok Agent API"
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

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Top Bar */}
      <header className="border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 font-black text-zinc-950">
              SR
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-white">
                  SignRelay
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                  <Sparkles className="h-2.5 w-2.5" /> Grok + Mazed Agent
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                Steer live phone calls with webcam signs &amp; let Grok book
                and confirm autonomously
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Mode Switcher */}
            <div className="flex rounded-xl border border-zinc-800 bg-zinc-900 p-1">
              <button
                type="button"
                onClick={() => setMode("call")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  mode === "call"
                    ? "bg-emerald-500 text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <PhoneCall className="h-3.5 w-3.5" /> Mute / Deaf Call
              </button>
              <button
                type="button"
                onClick={() => setMode("vision")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  mode === "vision"
                    ? "bg-amber-400 text-zinc-950"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Eye className="h-3.5 w-3.5" /> Blind Vision (Beta)
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetDemo}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-300 hover:bg-zinc-800"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset Demo
            </button>
          </div>
        </div>
      </header>

      {errorBanner && (
        <div className="mx-auto mt-3 max-w-[1440px] px-4">
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
            {errorBanner}
          </div>
        </div>
      )}

      {/* 3-Column Mission Control */}
      <main className="mx-auto grid max-w-[1440px] grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <SignCamera
            mode={mode}
            customSigns={customSigns}
            onUpdateCustomSigns={setCustomSigns}
            suggestedSigns={session.suggestedSigns}
            busy={busy}
            onSignTrigger={(ev: SignEvent) =>
              dispatchAgent({
                inputType: "sign",
                payload: ev.meaning,
                gesture: ev.gesture,
              })
            }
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
            callActive={session.callActive}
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
            onStartCall={() =>
              dispatchAgent({
                inputType: "start_call",
                payload: `Calling ${targetBusiness}: ${goal}`,
              })
            }
            onEndCall={handleEndCall}
            onSendReceptionistLine={(text) =>
              dispatchAgent({
                inputType: "receptionist_speech",
                payload: text,
              })
            }
            onSendUserText={(text) =>
              dispatchAgent({
                inputType: "text",
                payload: text,
              })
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
