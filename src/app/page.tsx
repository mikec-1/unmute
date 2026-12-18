"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MotionConfig, motion } from "motion/react";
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
import {
  DetailsRequestCard,
  ProfileButton,
  ProfileSheet,
  useMyDetails,
} from "@/components/MyDetails";
import { SignCamera } from "@/components/SignCamera";
import {
  playConnectChime,
  playDialRingtone,
  playDemoCaptions,
  type DemoTurn,
} from "@/lib/audioCues";
import {
  createInitialCalendarEvents,
  DEFAULT_CUSTOM_SIGNS,
} from "@/lib/presets";
import { useLiveKitPercept } from "@/lib/useLiveKitPercept";
import type {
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
    "Start a Live Call or Demo a Call — your trained signs and typed messages will speak for you.",
  suggestedSigns: [],
};

interface DemoCallApiResponse {
  stage: string;
  turns: DemoTurn[];
  guidance: string;
  suggestedSigns: GestureKey[];
  replyOptions?: string[];
  requestedDetails?: string[];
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

// The white segment slides to the chosen mode, like a system segmented control.
const TAB_SPRING = { type: "spring", stiffness: 420, damping: 36 } as const;

export default function HomePage() {
  const [session, setSession] = useState<SessionState>(INITIAL_UI_STATE);
  const [activeTab, setActiveTab] = useState<ProductTab>("live");
  // Changing mode: the segment slides, and only the chat pane cross-fades. The live camera stays still.
  const chatPaneRef = useRef<HTMLDivElement>(null);
  const firstTabRender = useRef(true);
  useEffect(() => {
    if (firstTabRender.current) {
      firstTabRender.current = false;
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    chatPaneRef.current?.firstElementChild?.animate(
      [
        { opacity: 0, transform: "translateY(6px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 240, easing: "cubic-bezier(0.32, 0.72, 0, 1)" }
    );
  }, [activeTab]);
  const [mode, setMode] = useState<AppMode>("call");
  const [targetBusiness, setTargetBusiness] = useState("Live Call");
  const [goal, setGoal] = useState("");
  const [customSigns, setCustomSigns] = useState<CustomSignMap>(
    DEFAULT_CUSTOM_SIGNS
  );
  const [busy, setBusy] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [startCameraSignal, setStartCameraSignal] = useState(0);
  const [liveCaption, setLiveCaption] = useState<string | null>(null);
  const [liveCaptionSpeaker, setLiveCaptionSpeaker] = useState<
    "agent" | "receptionist" | null
  >(null);
  const [agentSpeaking, setAgentSpeaking] = useState(false);
  const [replyOptions, setReplyOptions] = useState<string[]>([]);
  const [callSummary, setCallSummary] = useState<string | null>(null);
  const [requestedDetails, setRequestedDetails] = useState<string[]>([]);
  const myDetails = useMyDetails();
  const [profileOpen, setProfileOpen] = useState(false);
  // Anna greets the demo user by first name.
  const firstName =
    myDetails.details.full_name?.trim().split(/\s+/)[0] || session.userName;
  const userEmail = myDetails.details.email?.trim() || session.userEmail;
  const [showDemoLoader, setShowDemoLoader] = useState(true);
  const [demoPhase, setDemoPhase] = useState<DemoPhase>("idle");
  const [, setDemoStage] = useState("");

  const speakingClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const demoCancelRef = useRef<(() => void) | null>(null);
  const ringtoneStopRef = useRef<(() => void) | null>(null);
  const ringTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const demoRunIdRef = useRef(0);
  // The demo caller checks in once if the user stays quiet this long.
  const DEMO_NUDGE_MS = 30000;
  const nudgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nudgeDemoRef = useRef<() => void>(() => {});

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
    if (nudgeTimerRef.current) {
      clearTimeout(nudgeTimerRef.current);
      nudgeTimerRef.current = null;
    }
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
            "Caller connected — sign a trained phrase or type to respond.",
        }));
      } else if (event.type === "callee_left") {
        setLiveCaption("Caller disconnected.");
        setLiveCaptionSpeaker("agent");
      } else if (event.type === "info_request") {
        setRequestedDetails(event.fields ?? []);
      } else if (event.type === "reply_options") {
        setReplyOptions(event.options ?? []);
      } else if (event.type === "interpreted" && event.text) {
        setLiveCaption(
          `${(event.signs ?? []).join(" · ")} → "${event.text}"${event.by === "grok" ? " · Grok" : ""}`
        );
        setLiveCaptionSpeaker("agent");
      } else if (event.type === "stopped") {
        setLiveCaption("Stopped.");
        setLiveCaptionSpeaker("agent");
        markAgentSpeaking(false);
        return;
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

  // When a live call ends, Grok sums it up for the user.
  const messagesRef = useRef(session.messages);
  messagesRef.current = session.messages;
  const prevPerceptStatusRef = useRef(percept.status);
  useEffect(() => {
    const was = prevPerceptStatusRef.current;
    prevPerceptStatusRef.current = percept.status;
    if (percept.status === "connected") {
      setCallSummary(null);
      setReplyOptions([]);
      return;
    }
    if (was !== "connected" || percept.status !== "disconnected") return;
    setReplyOptions([]);
    setRequestedDetails([]);
    const lines = messagesRef.current
      .filter((m) => m.text.trim())
      .map((m) => ({ speaker: m.speaker, text: m.text }));
    if (lines.length < 2) return;
    setCallSummary("Summarising the call…");
    fetch("/api/summary", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ lines }),
    })
      .then((r) => r.json())
      .then((d: { summary?: string; error?: string }) =>
        setCallSummary(d.summary ?? null)
      )
      .catch(() => setCallSummary(null));
  }, [percept.status]);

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

  const endDemoCall = useCallback(async () => {
    demoRunIdRef.current += 1;
    stopDemoPlayback();
    setDemoPhase("idle");
    setDemoStage("");
    setReplyOptions([]);
    setRequestedDetails([]);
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
      finalStage: string,
      next?: Partial<DemoCallApiResponse>
    ) => {
      const baseCount = Math.max(0, finalState.messages.length - turns.length);
      setSession({
        ...finalState,
        messages: finalState.messages.slice(0, baseCount),
      });

      demoCancelRef.current = playDemoCaptions(turns, {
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
          // Answers show up once the caller has finished talking.
          setReplyOptions(next?.replyOptions ?? []);
          setRequestedDetails(next?.requestedDetails ?? []);
          if (finalStage === "ended") {
            setDemoPhase("ended");
          } else {
            nudgeTimerRef.current = setTimeout(
              () => nudgeDemoRef.current(),
              DEMO_NUDGE_MS
            );
          }
        },
      });
    },
    [markAgentSpeaking]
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
          userName: firstName,
          userEmail,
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
        data.stage || "greeting",
        data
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
    userEmail,
    firstName,
    stopDemoPlayback,
  ]);

  const sendDemoSignal = useCallback(
    async (payload: { gesture?: GestureKey; text?: string }) => {
      if (demoPhase !== "connected") return;
      const runId = demoRunIdRef.current;
      stopDemoPlayback();
      setReplyOptions([]);
      setRequestedDetails([]);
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
          data.stage || "",
          data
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

  nudgeDemoRef.current = async () => {
    const runId = demoRunIdRef.current;
    const res = await fetch("/api/demo-call", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "nudge" }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => ({}))) as
      | Partial<DemoCallApiResponse>
      | undefined;
    if (demoRunIdRef.current !== runId || !data?.state || !data.turns?.length) {
      return;
    }
    playDemoTurnsProgressively(
      runId,
      data.turns,
      data.state,
      data.stage || "",
      data
    );
  };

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
      userName: firstName,
      userEmail,
      publishCamera: false,
      callKind: "live",
      listenIdentity: "receptionist",
      startMicMuted: true,
    });
  }, [
    endDemoCall,
    goal,
    percept,
    userEmail,
    firstName,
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
        userName: firstName,
        userEmail,
        publishCamera: true,
        callKind: "demo",
        startMicMuted: false,
      });
    }
  }, [
    endDemoCall,
    goal,
    percept,
    userEmail,
    firstName,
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
    // A finished demo leaves its title in the session; the Live tab shows its own.
    if (
      nextTab === "live" &&
      (targetBusiness === "Interactive Demo Call" ||
        targetBusiness === "Dr. Huber's practice")
    ) {
      setTargetBusiness("Live Call");
    }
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
        if (ev.gesture !== "Closed_Fist") setReplyOptions([]);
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
      setReplyOptions([]);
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
    <MotionConfig reducedMotion="user">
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
              {activeTab === "live" && <motion.span layoutId="tab-thumb" className="tab-thumb" transition={TAB_SPRING} />}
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
              {activeTab === "demo" && <motion.span layoutId="tab-thumb" className="tab-thumb" transition={TAB_SPRING} />}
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
              {activeTab === "vision" && <motion.span layoutId="tab-thumb" className="tab-thumb" transition={TAB_SPRING} />}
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

          <ProfileButton
            details={myDetails.details}
            onClick={() => setProfileOpen(true)}
          />
        </div>
      </header>

      {profileOpen && (
        <ProfileSheet
          details={myDetails.details}
          onChange={myDetails.update}
          onReset={myDetails.reset}
          onClose={() => setProfileOpen(false)}
        />
      )}

      {errorBanner && (
        <div className="border-b border-[var(--ink)] bg-[var(--ink)] px-5 py-2 text-xs text-white">
          <strong className="font-semibold">Notice: </strong>
          {errorBanner}
        </div>
      )}

      <main className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 lg:grid-cols-12 lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden">
        <div className="apple-pane relative flex min-h-[56vh] flex-col overflow-hidden lg:col-span-9 lg:min-h-0">
          {requestedDetails.length > 0 && (
            <DetailsRequestCard
              key={requestedDetails.join()}
              fields={requestedDetails}
              details={myDetails.details}
              busy={busy}
              onShare={(text) => void handleUserWhisper(text)}
              onDismiss={() => setRequestedDetails([])}
            />
          )}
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
            onSigningStart={() => {
              if (percept.status === "connected") {
                void percept.sendControl({ type: "signing_started" });
              }
            }}
            onSendWhisper={(text) => void handleUserWhisper(text)}
            onCameraSnap={(_imageBase64, prompt) => {
              if (percept.status === "connected") {
                void percept.sendVisionRequest(prompt);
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
              setSession((prev) => ({
                ...prev,
                lastGuidance:
                  "Click Start Vision above first so Unmute can see your camera live.",
              }));
            }}
          />
        </div>

        <div ref={chatPaneRef} className="apple-pane flex min-h-0 flex-col overflow-hidden lg:col-span-3">
          <CallPanel
            activeTab={activeTab}
            demoPhase={demoPhase}
            callerName={firstName}
            targetBusiness={targetBusiness}
            goal={goal}
            callActive={session.callActive}
            elapsedLabel={formatTimer(elapsedSeconds)}
            messages={session.messages}
            lastGuidance={session.lastGuidance}
            suggestedSigns={[]} // the suggested gestures are off in a call
            busy={busy}
            onChangeTargetBusiness={setTargetBusiness}
            onChangeGoal={setGoal}
            onStartLiveCall={() => void startLiveCall()}
            onStartDemoCall={() => void startDemoCall()}
            onSendUserMessage={(text) => void handleUserWhisper(text)}
            replyOptions={replyOptions}
            callSummary={callSummary}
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
    </MotionConfig>
  );
}
