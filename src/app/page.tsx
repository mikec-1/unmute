"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Eye,
  Phone,
  PhoneCall,
  PhoneOff,
  RotateCcw,
} from "lucide-react";
import {
  CallPanel,
  type DemoPhase,
  type ProductTab,
} from "@/components/CallPanel";
import { DemoLoadingScreen } from "@/components/DemoLoadingScreen";
import { SignCamera } from "@/components/SignCamera";
import {
  playConnectChime,
  playDialRingtone,
  speakDemoTurns,
  type DemoTurn,
} from "@/lib/audioCues";
import {
  createInitialCalendarEvents,
  DEFAULT_CUSTOM_SIGNS,
} from "@/lib/presets";
import { useLiveKitPercept } from "@/lib/useLiveKitPercept";
import type {
  AgentInputType,
  AgentResponse,
  AppMode,
  CustomSignMap,
  GestureKey,
  MessageTone,
  SessionState,
  SignEvent,
} from "@/lib/types";

const INITIAL_UI_STATE: SessionState = {
  activeMode: "call",
  activeGoal: "",
  targetBusiness: "Live Call",
  userName: "Mike",
  userEmail: "mike@example.com",
  callActive: false,
  messages: [],
  toolTraces: [],
  calendar: createInitialCalendarEvents(),
  emails: [],
  pendingUserSigns: [],
  lastGuidance:
    "Start a Live Call or Demo a Call — your signs, head nods, and ASL phrases will speak for you.",
  suggestedSigns: ["Thumb_Up", "Thumb_Down", "Closed_Fist"],
};

interface DemoCallApiResponse {
  stage: string;
  turns: DemoTurn[];
  guidance: string;
  suggestedSigns: GestureKey[];
  tone: MessageTone;
  state: SessionState;
  error?: string;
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
  const [activeTab, setActiveTab] = useState<ProductTab>("live");
  const [mode, setMode] = useState<AppMode>("call");
  const [targetBusiness, setTargetBusiness] = useState("Live Call");
  const [goal, setGoal] = useState("");
  const [customSigns, setCustomSigns] = useState<CustomSignMap>(
    DEFAULT_CUSTOM_SIGNS
  );
  const [busy, setBusy] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [startCameraSignal, setStartCameraSignal] = useState(0);
  const [liveCaption, setLiveCaption] = useState<string | null>(null);
  const [liveCaptionSpeaker, setLiveCaptionSpeaker] = useState<
    "agent" | "receptionist" | null
  >(null);
  const [agentSpeaking, setAgentSpeaking] = useState(false);
  const [showDemoLoader, setShowDemoLoader] = useState(true);
  const [demoPhase, setDemoPhase] = useState<DemoPhase>("idle");
  const [, setDemoStage] = useState("");

  const speakingClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const demoCancelRef = useRef<(() => void) | null>(null);
  const ringtoneStopRef = useRef<(() => void) | null>(null);
  const ringTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const demoRunIdRef = useRef(0);

  const markAgentSpeaking = useCallback((active: boolean, holdMs = 2800) => {
    if (speakingClearRef.current) {
      clearTimeout(speakingClearRef.current);
      speakingClearRef.current = null;
    }
    if (!active) {
      setAgentSpeaking(false);
      return;
    }
    setAgentSpeaking(true);
    speakingClearRef.current = setTimeout(() => {
      setAgentSpeaking(false);
      speakingClearRef.current = null;
    }, holdMs);
  }, []);

  const stopDemoPlayback = useCallback(() => {
    if (ringTimerRef.current) {
      clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (ringtoneStopRef.current) {
      ringtoneStopRef.current();
      ringtoneStopRef.current = null;
    }
    if (demoCancelRef.current) {
      demoCancelRef.current();
      demoCancelRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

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
            (prev.lastGuidance.startsWith("Live call") ||
              prev.lastGuidance.startsWith("Waiting for them") ||
              prev.lastGuidance.startsWith("Connected to"))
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
      setLiveCaption(entry.text);
      setLiveCaptionSpeaker(entry.speaker);
      if (entry.speaker === "agent") {
        markAgentSpeaking(true, entry.isFinal ? 3200 : 1800);
      }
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
    onAgentEvent: (event) => {
      if (event.type === "callee_joined") {
        playConnectChime();
        setLiveCaption("Phone connected — Unmute is greeting them now.");
        setLiveCaptionSpeaker("agent");
        setSession((prev) => ({
          ...prev,
          lastGuidance:
            "Caller connected — use signs, head nods, or ASL words to respond.",
        }));
      } else if (event.type === "callee_left") {
        setLiveCaption("Caller disconnected.");
        setLiveCaptionSpeaker("agent");
      }
      void refreshState();
    },
  });

  useEffect(() => {
    return () => {
      if (speakingClearRef.current) clearTimeout(speakingClearRef.current);
      stopDemoPlayback();
    };
  }, [stopDemoPlayback]);

  const isCallLive =
    percept.status === "connected" ||
    demoPhase === "connected" ||
    (activeTab !== "demo" && session.callActive);

  const isAnyCallActive =
    isCallLive || demoPhase === "dialing" || demoPhase === "ringing";

  // Live call duration timer
  useEffect(() => {
    if (!isCallLive) {
      setElapsedSeconds(0);
      if (demoPhase === "idle" && percept.status === "disconnected") {
        setLiveCaption(null);
        setLiveCaptionSpeaker(null);
      }
      markAgentSpeaking(false);
      return;
    }
    const timer = setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isCallLive, demoPhase, percept.status, markAgentSpeaking]);

  const speakText = useCallback(
    (text: string, opts?: { force?: boolean }) => {
      if (
        (!opts?.force && percept.status === "connected") ||
        !autoSpeak ||
        typeof window === "undefined" ||
        !("speechSynthesis" in window) ||
        !text.trim()
      ) {
        return;
      }
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.03;
      utter.onstart = () => markAgentSpeaking(true, 12000);
      utter.onend = () => markAgentSpeaking(false);
      window.speechSynthesis.speak(utter);
      markAgentSpeaking(true, Math.min(12000, Math.max(2500, text.length * 55)));
    },
    [autoSpeak, percept.status, markAgentSpeaking]
  );

  // Initial sync from server session store
  useEffect(() => {
    fetch("/api/state")
      .then((r) => r.json())
      .then((data: { state?: SessionState }) => {
        if (data.state) {
          setSession(data.state);
          if (data.state.activeMode === "vision") {
            setMode("vision");
            setActiveTab("vision");
          }
          if (data.state.targetBusiness) {
            setTargetBusiness(data.state.targetBusiness);
          }
          if (typeof data.state.activeGoal === "string") {
            setGoal(data.state.activeGoal);
          }
        }
      })
      .catch(() => {
        // Ignore initial fetch errors
      });
  }, []);

  // Poll session state during active LiveKit calls (not during demo turn playback)
  useEffect(() => {
    if (percept.status !== "connected") return;
    const timer = setInterval(() => {
      void refreshState();
    }, 2500);
    return () => clearInterval(timer);
  }, [percept.status, refreshState]);

  const dispatchAgent = useCallback(
    async (params: {
      inputType: AgentInputType;
      payload: string;
      gesture?: GestureKey;
      imageBase64?: string;
    }) => {
      setBusy(true);
      setErrorBanner(null);
      const forceSpeak =
        params.inputType === "camera_frame" || mode === "vision";
      if (forceSpeak) {
        markAgentSpeaking(true, 15000);
      }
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
        const spoken =
          data.response?.spokenReply || data.response?.guidanceForUser;
        if (spoken) {
          setLiveCaption(spoken);
          setLiveCaptionSpeaker("agent");
          speakText(spoken, { force: forceSpeak });
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : "Failed to reach Agent API"
        );
        if (forceSpeak) markAgentSpeaking(false);
      } finally {
        setBusy(false);
      }
    },
    [mode, goal, targetBusiness, customSigns, speakText, markAgentSpeaking]
  );

  const endDemoCall = useCallback(async () => {
    demoRunIdRef.current += 1;
    stopDemoPlayback();
    setDemoPhase("idle");
    setDemoStage("");
    setLiveCaption(null);
    setLiveCaptionSpeaker(null);
    markAgentSpeaking(false);
    try {
      const res = await fetch("/api/state", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callActive: false }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        state?: SessionState;
      };
      if (data.state) {
        setSession(data.state);
      }
    } catch {
      // ignore reset errors
    }
  }, [markAgentSpeaking, stopDemoPlayback]);

  const playDemoTurnsProgressively = useCallback(
    (
      runId: number,
      turns: DemoTurn[],
      finalState: SessionState,
      finalStage: string
    ) => {
      const baseCount = Math.max(0, finalState.messages.length - turns.length);
      setSession({
        ...finalState,
        messages: finalState.messages.slice(0, baseCount),
      });

      demoCancelRef.current = speakDemoTurns(turns, {
        enabled: autoSpeak,
        onTurnStart: (turn, index) => {
          if (demoRunIdRef.current !== runId) return;
          setLiveCaption(turn.text);
          setLiveCaptionSpeaker(turn.speaker);
          markAgentSpeaking(turn.speaker === "agent", 12000);
          const nextSliceEnd = Math.min(
            finalState.messages.length,
            baseCount + index + 1
          );
          setSession((prev) => ({
            ...prev,
            messages: finalState.messages.slice(0, nextSliceEnd),
          }));
        },
        onAllDone: () => {
          if (demoRunIdRef.current !== runId) return;
          demoCancelRef.current = null;
          markAgentSpeaking(false);
          setSession(finalState);
          if (finalStage === "ended") {
            setDemoPhase("ended");
          }
        },
      });
    },
    [autoSpeak, markAgentSpeaking]
  );

  const startDemoCall = useCallback(async () => {
    demoRunIdRef.current += 1;
    const runId = demoRunIdRef.current;

    if (percept.status === "connected") {
      await percept.disconnect();
    }
    stopDemoPlayback();

    setActiveTab("demo");
    setMode("call");
    setErrorBanner(null);
    setStartCameraSignal((n) => n + 1);

    setDemoPhase("dialing");
    setDemoStage("");
    setLiveCaption("Dialing demo call…");
    setLiveCaptionSpeaker("agent");
    setSession((prev) => ({
      ...prev,
      messages: [],
      callActive: false,
      lastGuidance: "Dialing demo call…",
    }));

    ringTimerRef.current = setTimeout(() => {
      if (demoRunIdRef.current !== runId) return;
      setDemoPhase("ringing");
      setLiveCaption("Ringing…");
      ringtoneStopRef.current = playDialRingtone({ rings: 2 });
    }, 450);

    try {
      const fetchPromise = fetch("/api/demo-call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "dial",
          userName: session.userName,
          userEmail: session.userEmail,
        }),
      });
      const minRingWait = new Promise<void>((resolve) => {
        setTimeout(resolve, 1600);
      });

      const [res] = await Promise.all([fetchPromise, minRingWait]);
      if (demoRunIdRef.current !== runId) return;

      if (ringTimerRef.current) {
        clearTimeout(ringTimerRef.current);
        ringTimerRef.current = null;
      }
      if (ringtoneStopRef.current) {
        ringtoneStopRef.current();
        ringtoneStopRef.current = null;
      }

      const data = (await res.json().catch(() => ({}))) as Partial<DemoCallApiResponse>;
      if (!res.ok || !data.state || !Array.isArray(data.turns)) {
        throw new Error(data.error || "Could not start demo call");
      }

      playConnectChime();
      setDemoPhase("connected");
      setDemoStage(data.stage || "greeting");
      playDemoTurnsProgressively(
        runId,
        data.turns,
        data.state,
        data.stage || "greeting"
      );
    } catch (err) {
      if (demoRunIdRef.current !== runId) return;
      stopDemoPlayback();
      setDemoPhase("idle");
      setLiveCaption(null);
      setLiveCaptionSpeaker(null);
      setErrorBanner(
        err instanceof Error ? err.message : "Could not start demo call"
      );
    }
  }, [
    percept,
    playDemoTurnsProgressively,
    session.userEmail,
    session.userName,
    stopDemoPlayback,
  ]);

  const sendDemoSignal = useCallback(
    async (payload: { gesture?: GestureKey; text?: string }) => {
      if (demoPhase !== "connected") return;
      const runId = demoRunIdRef.current;
      stopDemoPlayback();
      setBusy(true);
      setErrorBanner(null);

      setSession((prev) => ({
        ...prev,
        messages: [
          ...prev.messages,
          {
            id: `demo-sign-${Date.now()}`,
            speaker: "user_sign",
            text: payload.text || payload.gesture || "Signal",
            timestamp: new Date().toISOString(),
            tone: "neutral",
            gesture: payload.gesture,
          },
        ],
      }));

      try {
        const res = await fetch("/api/demo-call", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "user_signal",
            gesture: payload.gesture,
            text: payload.text,
          }),
        });
        if (demoRunIdRef.current !== runId) return;

        const data = (await res.json().catch(() => ({}))) as Partial<DemoCallApiResponse>;
        if (!res.ok || !data.state || !Array.isArray(data.turns)) {
          throw new Error(data.error || "Demo call signal failed");
        }

        setDemoStage(data.stage || "");
        playDemoTurnsProgressively(
          runId,
          data.turns,
          data.state,
          data.stage || ""
        );
      } catch (err) {
        if (demoRunIdRef.current !== runId) return;
        setErrorBanner(
          err instanceof Error ? err.message : "Demo call signal failed"
        );
      } finally {
        if (demoRunIdRef.current === runId) {
          setBusy(false);
        }
      }
    },
    [demoPhase, playDemoTurnsProgressively, stopDemoPlayback]
  );

  const startLiveCall = useCallback(async () => {
    if (
      !percept.configured ||
      percept.status === "connected" ||
      percept.status === "connecting"
    ) {
      return;
    }
    await endDemoCall();
    setActiveTab("live");
    setMode("call");
    setErrorBanner(null);
    setStartCameraSignal((n) => n + 1);

    const cleanTarget = targetBusiness.trim() || "Live Call";
    const res = await fetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reset",
        activeMode: "call",
        targetBusiness: cleanTarget,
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
          "Waiting for them to answer — share the QR code or open the phone tab.",
      });
    }

    await percept.connect({
      mode: "call",
      targetBusiness: cleanTarget,
      goal,
      userName: session.userName,
      userEmail: session.userEmail,
      publishCamera: false,
      callKind: "live",
      listenIdentity: "receptionist",
      startMicMuted: true,
    });
  }, [
    endDemoCall,
    goal,
    percept,
    session.userEmail,
    session.userName,
    targetBusiness,
  ]);

  const startVisionSession = useCallback(async () => {
    await endDemoCall();
    setActiveTab("vision");
    setMode("vision");
    setErrorBanner(null);
    setStartCameraSignal((n) => n + 1);

    if (
      percept.configured &&
      percept.status !== "connected" &&
      percept.status !== "connecting"
    ) {
      await percept.connect({
        mode: "vision",
        targetBusiness,
        goal,
        userName: session.userName,
        userEmail: session.userEmail,
        publishCamera: true,
        callKind: "demo",
        startMicMuted: false,
      });
    }
  }, [
    endDemoCall,
    goal,
    percept,
    session.userEmail,
    session.userName,
    targetBusiness,
  ]);

  const handleResetDemo = async () => {
    setErrorBanner(null);
    await endDemoCall();
    if (percept.status === "connected") {
      await percept.disconnect();
    }
    const res = await fetch("/api/state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reset",
        activeMode: mode,
        targetBusiness: targetBusiness.trim() || "Live Call",
        activeGoal: goal,
      }),
    });
    const data = (await res.json()) as { state?: SessionState };
    if (data.state) setSession(data.state);
  };

  const handleTabChange = async (nextTab: ProductTab) => {
    if (nextTab === activeTab) return;

    if (activeTab === "demo" && demoPhase !== "idle") {
      await endDemoCall();
    }

    setActiveTab(nextTab);
    const nextMode: AppMode = nextTab === "vision" ? "vision" : "call";
    setMode(nextMode);
    setErrorBanner(null);

    if (percept.status === "connected") {
      await percept.sendMode(nextMode);
      if (nextMode === "vision" && !percept.cameraShared) {
        await percept.setCameraSharing(true);
      }
    }
  };

  const handleSignTrigger = useCallback(
    async (ev: SignEvent) => {
      if (!isCallLive) {
        setSession((prev) => ({
          ...prev,
          lastGuidance:
            activeTab === "demo"
              ? "Click Demo a Call first — then your signs will speak for you."
              : "Click Start Live Call first to open a call room.",
        }));
        return;
      }

      if (demoPhase === "connected") {
        await sendDemoSignal({ gesture: ev.gesture, text: ev.meaning });
        return;
      }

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
      }
    },
    [activeTab, demoPhase, isCallLive, percept, sendDemoSignal]
  );

  const handleUserWhisper = async (text: string, fromASL = false) => {
    if (demoPhase === "connected") {
      await sendDemoSignal({ text });
      return true;
    }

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
    setSession((prev) => ({
      ...prev,
      lastGuidance: "Start a Live Call or Demo a Call above first.",
    }));
    return false;
  };

  const handlePrimaryCallClick = async () => {
    if (percept.status === "connecting") return;

    if (
      demoPhase === "dialing" ||
      demoPhase === "ringing" ||
      demoPhase === "connected"
    ) {
      await endDemoCall();
      return;
    }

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

    if (activeTab === "live") {
      await startLiveCall();
      return;
    }
    if (activeTab === "demo") {
      await startDemoCall();
      return;
    }
    await startVisionSession();
  };

  const handleDemoLoaderDone = useCallback(() => {
    setShowDemoLoader(false);
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--canvas)] text-[var(--ink)] lg:h-dvh lg:overflow-hidden">
      {showDemoLoader && (
        <DemoLoadingScreen onComplete={handleDemoLoaderDone} />
      )}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-[var(--hairline)] bg-[var(--panel)] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-3 sm:gap-5">
          <h1 className="font-display text-[1.75rem] font-bold leading-none tracking-[-0.03em] text-[var(--ink)]">
            Unmute
          </h1>

          <div
            role="tablist"
            aria-label="Unmute mode"
            className="flex items-center gap-0.5 bg-[var(--canvas)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "live"}
              onClick={() => void handleTabChange("live")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors ${
                activeTab === "live"
                  ? "bg-[var(--ink)] text-white"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              <Phone className="h-3.5 w-3.5" strokeWidth={1.9} />
              Live Call
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "demo"}
              onClick={() => void handleTabChange("demo")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors ${
                activeTab === "demo"
                  ? "bg-[var(--ink)] text-white"
                  : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
              }`}
            >
              <PhoneCall className="h-3.5 w-3.5" strokeWidth={1.9} />
              Demo Call
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "vision"}
              onClick={() => void handleTabChange("vision")}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium transition-colors ${
                activeTab === "vision"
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
            onClick={() => void handleResetDemo()}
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
              isAnyCallActive
                ? "bg-[#b91c1c] text-white hover:bg-[#991b1b]"
                : "bg-[var(--ink)] text-white hover:opacity-90"
            }`}
          >
            {isAnyCallActive ? (
              <>
                <PhoneOff className="h-3.5 w-3.5" strokeWidth={1.9} />
                End Call
              </>
            ) : percept.status === "connecting" ? (
              <span>Connecting…</span>
            ) : activeTab === "live" ? (
              <>
                <Phone className="h-3.5 w-3.5" strokeWidth={1.9} />
                Start Live Call
              </>
            ) : activeTab === "demo" ? (
              <>
                <PhoneCall className="h-3.5 w-3.5" strokeWidth={1.9} />
                Demo a Call
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5" strokeWidth={1.9} />
                Start Vision
              </>
            )}
          </button>
        </div>
      </header>

      {errorBanner && (
        <div className="border-b border-[var(--ink)] bg-[var(--ink)] px-5 py-2 text-xs text-white">
          <strong className="font-semibold">Notice: </strong>
          {errorBanner}
        </div>
      )}

      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12 lg:overflow-hidden">
        <div className="flex min-h-[72vh] flex-col border-b border-[var(--hairline)] lg:col-span-9 lg:min-h-0 lg:border-b-0 lg:border-r lg:overflow-hidden">
          <SignCamera
            connected={
              percept.status === "connected" || demoPhase === "connected"
            }
            onAslMessage={(phrase) => handleUserWhisper(phrase, true)}
            mode={mode}
            customSigns={customSigns}
            onUpdateCustomSigns={setCustomSigns}
            suggestedSigns={session.suggestedSigns}
            busy={busy}
            callLive={isCallLive}
            perceptCameraShared={percept.cameraShared}
            startCameraSignal={startCameraSignal}
            onSignTrigger={(ev: SignEvent) => void handleSignTrigger(ev)}
            onSendWhisper={(text) => void handleUserWhisper(text)}
            onCameraSnap={(imageBase64, prompt) => {
              if (percept.status === "connected") {
                void percept.sendWhisper(prompt);
                setSession((prev) => ({
                  ...prev,
                  messages: [
                    ...prev.messages,
                    {
                      id: `vision-${Date.now()}`,
                      speaker: "user_sign",
                      text: prompt,
                      timestamp: new Date().toISOString(),
                      tone: "neutral",
                    },
                  ],
                }));
                return;
              }
              void dispatchAgent({
                inputType: "camera_frame",
                payload: prompt,
                imageBase64,
              });
            }}
          />
        </div>

        <div className="flex min-h-0 flex-col lg:col-span-3 lg:overflow-hidden">
          <CallPanel
            activeTab={activeTab}
            demoPhase={demoPhase}
            callerName={session.userName}
            targetBusiness={targetBusiness}
            goal={goal}
            callActive={session.callActive}
            elapsedLabel={formatTimer(elapsedSeconds)}
            messages={session.messages}
            lastGuidance={session.lastGuidance}
            suggestedSigns={session.suggestedSigns}
            busy={busy}
            autoSpeak={autoSpeak}
            onToggleAutoSpeak={() => setAutoSpeak((v) => !v)}
            onChangeTargetBusiness={setTargetBusiness}
            onChangeGoal={setGoal}
            onStartLiveCall={() => void startLiveCall()}
            onStartDemoCall={() => void startDemoCall()}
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
              }
            }}
            perceptStatus={percept.status}
            perceptError={percept.error}
            perceptMicEnabled={percept.micEnabled}
            perceptCameraShared={percept.cameraShared}
            perceptAgentJoined={percept.agentJoined}
            perceptRoomName={percept.roomName}
            perceptCalleeJoined={percept.calleeJoined}
            perceptSpeakerMuted={percept.speakerMuted}
            onTogglePerceptMic={() => void percept.toggleMic()}
            onTogglePerceptSpeaker={percept.toggleSpeakerMute}
            onTogglePerceptCamera={() =>
              void percept.setCameraSharing(!percept.cameraShared)
            }
            liveCaption={liveCaption}
            liveCaptionSpeaker={liveCaptionSpeaker}
            agentSpeaking={agentSpeaking || busy}
          />
        </div>
      </main>
    </div>
  );
}
