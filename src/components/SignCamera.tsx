"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AslComposer } from "./AslComposer";
import {
  ArrowUp,
  Camera,
  CameraOff,
  Check,
  Eye,
  Pause,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  GESTURE_META,
  mapMediaPipeToGestureKey,
} from "@/lib/gestureUtils";
import type {
  AppMode,
  CustomSignMap,
  GestureKey,
  SignEvent,
} from "@/lib/types";

interface SignCameraProps {
  onAslMessage: (text: string) => Promise<boolean>;
  connected: boolean;
  mode: AppMode;
  customSigns: CustomSignMap;
  onUpdateCustomSigns: (next: CustomSignMap) => void;
  onSignTrigger: (event: SignEvent) => void;
  onSendWhisper: (text: string) => void;
  onCameraSnap: (imageBase64: string, prompt: string) => void;
  suggestedSigns: GestureKey[];
  busy: boolean;
  perceptCameraShared?: boolean;
  onCameraStarted?: () => void;
  startCameraSignal?: number;
}

const HOLD_DURATION_MS = 700;
const COOLDOWN_MS = 2200;
const CUSTOM_SIGNS_STORAGE_KEY = "unmute.customSigns.v1";

const INTENT_KEYS: Array<{
  key: GestureKey;
  label: string;
  Icon: typeof Check;
}> = [
  { key: "Thumb_Up", label: "Confirm", Icon: Check },
  { key: "Thumb_Down", label: "Decline", Icon: X },
  { key: "Closed_Fist", label: "Wait", Icon: Pause },
  { key: "Victory", label: "Ask ÖGK", Icon: ShieldCheck },
];

const NUMBER_KEYS: Array<{
  key: GestureKey;
  digit: string;
  sub: string;
}> = [
  { key: "Fingers_1", digit: "1", sub: "1 PM" },
  { key: "Fingers_2", digit: "2", sub: "2 PM" },
  { key: "Fingers_3", digit: "3", sub: "3 PM" },
  { key: "Fingers_4", digit: "4", sub: "4 PM" },
  { key: "Fingers_5", digit: "5", sub: "5 PM" },
];

const CLEAN_LABELS: Record<GestureKey, string> = {
  Thumb_Up: "Confirm",
  Thumb_Down: "Decline",
  Open_Palm: "5 PM",
  Closed_Fist: "Wait",
  Pointing_Up: "Option 1",
  Victory: "Ask ÖGK",
  ILoveYou: "Thanks",
  Fingers_1: "1 PM",
  Fingers_2: "2 PM",
  Fingers_3: "3 PM",
  Fingers_4: "4 PM",
  Fingers_5: "5 PM",
  Head_Nod: "Nod Yes",
  Head_Shake: "Shake No",
};

const RING_RADIUS = 15;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function isTfliteInfoLog(args: unknown[]): boolean {
  return (
    typeof args[0] === "string" &&
    args[0].startsWith("INFO: Created TensorFlow Lite")
  );
}

function withSilencedTfliteInfo<T>(fn: () => T): T {
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    if (isTfliteInfoLog(args)) {
      console.debug(...args);
      return;
    }
    originalError.apply(console, args);
  };
  try {
    const out = fn();
    if (out instanceof Promise) {
      return out.finally(() => {
        console.error = originalError;
      }) as T;
    }
    console.error = originalError;
    return out;
  } catch (err) {
    console.error = originalError;
    throw err;
  }
}

export function SignCamera({
  onAslMessage,
  connected,
  mode,
  customSigns,
  onUpdateCustomSigns,
  onSignTrigger,
  onSendWhisper,
  onCameraSnap,
  suggestedSigns,
  busy,
  perceptCameraShared = false,
  onCameraStarted,
  startCameraSignal = 0,
}: SignCameraProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const recognizerRef = useRef<{
    recognizeForVideo: (
      video: HTMLVideoElement,
      timestampMs: number
    ) => {
      gestures?: Array<Array<{ categoryName: string; score: number }>>;
      landmarks?: Array<Array<{ x: number; y: number; z: number }>>;
      handednesses?: Array<Array<{ categoryName: string }>>;
    };
    close?: () => void;
  } | null>(null);

  const customSignsRef = useRef(customSigns);
  customSignsRef.current = customSigns;
  const onSignTriggerRef = useRef(onSignTrigger);
  onSignTriggerRef.current = onSignTrigger;
  const onCameraStartedRef = useRef(onCameraStarted);
  onCameraStartedRef.current = onCameraStarted;

  const [cameraOn, setCameraOn] = useState(false);
  const [asl, setAsl] = useState(false);
  const aslRef = useRef(asl);
  aslRef.current = asl;
  const cameraOnRef = useRef(false);
  cameraOnRef.current = cameraOn;
  const [modelStatus, setModelStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveGesture, setLiveGesture] = useState<GestureKey | null>(null);
  const [holdProgress, setHoldProgress] = useState(0);
  const [relayedToast, setRelayedToast] = useState<{
    label: string;
    id: number;
  } | null>(null);
  const [showCustomEditor, setShowCustomEditor] = useState(false);
  const [whisperText, setWhisperText] = useState("");
  const [visionPrompt, setVisionPrompt] = useState(
    "Read what I am holding, highlight deadlines or risks, and take action if needed."
  );

  const holdStateRef = useRef<{
    gesture: GestureKey | null;
    startedAt: number;
    lastFiredAt: number;
  }>({ gesture: null, startedAt: 0, lastFiredAt: 0 });

  // Restore saved custom sign phrases from localStorage once on mount
  const hydratedRef = useRef(false);
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;
    try {
      const saved = window.localStorage.getItem(CUSTOM_SIGNS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<CustomSignMap>;
        onUpdateCustomSigns({ ...customSignsRef.current, ...parsed });
      }
    } catch {
      // Ignore storage errors
    }
  }, [onUpdateCustomSigns]);

  // Auto-hide transient relay toast after 2.4s
  useEffect(() => {
    if (!relayedToast) return;
    const t = setTimeout(() => setRelayedToast(null), 2400);
    return () => clearTimeout(t);
  }, [relayedToast]);

  const handleCustomSignChange = (next: CustomSignMap) => {
    onUpdateCustomSigns(next);
    try {
      window.localStorage.setItem(
        CUSTOM_SIGNS_STORAGE_KEY,
        JSON.stringify(next)
      );
    } catch {
      // Ignore storage errors
    }
  };

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOn(false);
    setLiveGesture(null);
    setHoldProgress(0);
  }, []);

  const startCamera = useCallback(async (notify = true) => {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
      // ASL words and teaching run locally, so they do not start a Percept session.
      if (notify && !aslRef.current) {
        onCameraStartedRef.current?.();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Camera unavailable — use the relay keys below."
      );
      setCameraOn(false);
    }
  }, []);

  useEffect(() => {
    if (startCameraSignal > 0 && !cameraOnRef.current) {
      void startCamera(false);
    }
  }, [startCameraSignal, startCamera]);

  // Load MediaPipe GestureRecognizer dynamically in the browser
  useEffect(() => {
    if (!cameraOn || mode !== "call" || asl) {
      holdStateRef.current = {gesture: null, startedAt: 0, lastFiredAt: 0};
      setLiveGesture(null);
      setHoldProgress(0);
      return;
    }
    let cancelled = false;

    async function initMediaPipe() {
      if (!recognizerRef.current) {
        setModelStatus("loading");
        try {
          const vision = await import("@mediapipe/tasks-vision");
          const fileset = await vision.FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
          );
          const recognizer = await withSilencedTfliteInfo(() =>
            vision.GestureRecognizer.createFromOptions(fileset, {
              baseOptions: {
                modelAssetPath:
                  "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
                delegate: "GPU",
              },
              runningMode: "VIDEO",
              numHands: 1,
            })
          );
          if (cancelled) {
            recognizer.close();
            return;
          }
          recognizerRef.current = recognizer;
          setModelStatus("ready");
        } catch (err) {
          if (!cancelled) {
            setModelStatus("error");
            setErrorMsg(
              err instanceof Error
                ? `Hand model unavailable (${err.message}). Use relay keys below.`
                : "Hand model unavailable. Use relay keys below."
            );
          }
          return;
        }
      } else {
        setModelStatus("ready");
      }

      let lastVideoTime = -1;
      const detectLoop = () => {
        if (cancelled) return;
        const video = videoRef.current;
        const recognizer = recognizerRef.current;

        if (video && recognizer && video.readyState >= 2) {
          if (video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;
            const now = performance.now();
            const res = withSilencedTfliteInfo(() =>
              recognizer.recognizeForVideo(video, now)
            );
            const topGesture = res.gestures?.[0]?.[0];
            const landmarks = res.landmarks?.[0];
            const handedness =
              res.handednesses?.[0]?.[0]?.categoryName === "Left"
                ? "Left"
                : "Right";

            const detected = mapMediaPipeToGestureKey(
              topGesture?.score && topGesture.score > 0.45
                ? topGesture.categoryName
                : undefined,
              landmarks,
              handedness
            );

            const hs = holdStateRef.current;
            if (detected) {
              setLiveGesture(detected);
              if (now - hs.lastFiredAt < COOLDOWN_MS) {
                setHoldProgress(0);
              } else if (hs.gesture === detected) {
                const elapsed = now - hs.startedAt;
                const pct = Math.min(100, (elapsed / HOLD_DURATION_MS) * 100);
                setHoldProgress(pct);

                if (elapsed >= HOLD_DURATION_MS) {
                  hs.lastFiredAt = now;
                  hs.gesture = null;
                  setHoldProgress(0);

                  const meaning =
                    customSignsRef.current[detected] ||
                    GESTURE_META[detected].shortLabel;
                  setRelayedToast({
                    label: CLEAN_LABELS[detected],
                    id: Date.now(),
                  });
                  onSignTriggerRef.current({
                    gesture: detected,
                    meaning,
                    confidence: topGesture?.score ?? 0.9,
                    source: "camera",
                    timestamp: new Date().toISOString(),
                  });
                }
              } else {
                hs.gesture = detected;
                hs.startedAt = now;
                setHoldProgress(5);
              }
            } else {
              hs.gesture = null;
              setLiveGesture(null);
              setHoldProgress(0);
            }
          }
        }
        rafRef.current = requestAnimationFrame(detectLoop);
      };

      rafRef.current = requestAnimationFrame(detectLoop);
    }

    initMediaPipe();

    return () => {
      cancelled = true;
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [cameraOn, mode, asl]);

  useEffect(() => {
    return () => {
      stopCamera();
      recognizerRef.current?.close?.();
    };
  }, [stopCamera]);

  const handleQuickButton = (gesture: GestureKey) => {
    const meaning = customSigns[gesture] || GESTURE_META[gesture].shortLabel;
    setRelayedToast({
      label: CLEAN_LABELS[gesture],
      id: Date.now(),
    });
    onSignTrigger({
      gesture,
      meaning,
      confidence: 1,
      source: "button",
      timestamp: new Date().toISOString(),
    });
  };

  const handleVisionCapture = () => {
    const video = videoRef.current;
    if (!video || !cameraOn) {
      setErrorMsg("Start the camera first to analyze what you are showing.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    onCameraSnap(dataUrl, visionPrompt);
  };

  const handleWhisperSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = whisperText.trim();
    if (!clean || busy) return;
    setRelayedToast({ label: "Relayed phrase", id: Date.now() });
    onSendWhisper(clean);
    setWhisperText("");
  };

  const ringOffset =
    RING_CIRCUMFERENCE - (holdProgress / 100) * RING_CIRCUMFERENCE;

  return (
    <aside className="flex h-full flex-col justify-between gap-4 bg-[#F7F6F3] p-5">
      {/* Top Group: Header + Camera + Relay Keys */}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto studio-scroll pr-0.5">
        {/* Minimal Pane Header */}
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#6B6963]">
              You · Silent Relay
            </p>
            <p className="text-xs text-[#6B6963]">
              {mode === "vision"
                ? "Show documents, cards, or medicine to the lens"
                : "Sign or tap below — Unmute speaks it aloud"}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {mode === "call" && (
              <button
                type="button"
                onClick={() => setShowCustomEditor((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-xs font-medium transition ${
                  showCustomEditor
                    ? "border-[#111110] bg-[#111110] text-white"
                    : "border-stone-200/90 bg-white text-[#6B6963] hover:text-[#111110]"
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Phrases</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => (cameraOn ? stopCamera() : void startCamera(true))}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                cameraOn
                  ? "border border-stone-200/90 bg-white text-[#111110] hover:bg-stone-100"
                  : "bg-[#111110] text-white hover:bg-[#2a2a28]"
              }`}
            >
              {cameraOn ? (
                <>
                  <CameraOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Camera className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Camera</span>
                </>
              )}
            </button>
          </div>
        </div>

        {mode === "call" && (
          <div className="flex shrink-0 gap-1 rounded-full bg-stone-100 p-1" role="group" aria-label="Camera recognition">
            {["Shortcuts", "ASL words"].map((label, index) => (
              <button type="button" key={label} aria-pressed={asl === Boolean(index)}
                className="flex-1 rounded-full px-2 py-1.5 text-xs font-medium text-[#6B6963] aria-pressed:bg-[#111110] aria-pressed:text-white"
                onClick={() => {setErrorMsg(null); setAsl(Boolean(index));}}>
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Studio Camera Viewport */}
        <div className="relative aspect-[16/10] w-full shrink-0 overflow-hidden rounded-2xl border border-stone-200/80 bg-[#111110]">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full -scale-x-100 object-cover transition-opacity duration-300 ${
              cameraOn ? "opacity-100" : "opacity-0"
            }`}
          />

          {!cameraOn && (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center">
              <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-stone-300">
                <Camera className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <p className="max-w-[26ch] text-xs leading-relaxed text-stone-400">
                Start camera for hands-free signing, or use the tactile keys
                below.
              </p>
            </div>
          )}

          {/* Top-left Status Pill */}
          <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full border border-white/10 bg-black/55 px-2.5 py-1 text-[11px] font-medium text-stone-200 backdrop-blur-md">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                cameraOn && (modelStatus === "ready" || mode === "vision")
                  ? "animate-pulse bg-emerald-400"
                  : cameraOn
                    ? "bg-amber-400"
                    : "bg-stone-500"
              }`}
            />
            <span>
              {!cameraOn
                ? "Standby"
                : mode === "vision"
                  ? "Vision Lens Active"
                  : modelStatus === "loading"
                    ? "Loading tracker…"
                    : modelStatus === "ready"
                      ? "Hand Tracking"
                      : "Camera On"}
            </span>
          </div>

          {/* Transient Top-Right Relay Toast */}
          <AnimatePresence>
            {relayedToast && (
              <motion.div
                key={relayedToast.id}
                initial={{ opacity: 0, y: -6, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.95 }}
                transition={{ duration: 0.18 }}
                className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm"
              >
                <Check className="h-3 w-3" strokeWidth={2.2} />
                <span>Relayed · {relayedToast.label}</span>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Bottom Frosted Hold HUD with Circular SVG Ring */}
          <AnimatePresence>
            {liveGesture && mode === "call" && !asl && (
              <motion.div
                initial={{ opacity: 0, y: 10, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 8, scale: 0.97 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-3 rounded-xl border border-white/15 bg-black/75 px-3.5 py-2 text-white backdrop-blur-xl"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold tracking-tight">
                    {CLEAN_LABELS[liveGesture]}
                  </p>
                  <p className="truncate text-[11px] text-stone-300">
                    {customSigns[liveGesture]}
                  </p>
                </div>

                <div className="relative flex h-9 w-9 shrink-0 items-center justify-center">
                  <svg className="h-9 w-9 -rotate-90" viewBox="0 0 36 36">
                    <circle
                      cx="18"
                      cy="18"
                      r={RING_RADIUS}
                      fill="none"
                      stroke="rgba(255,255,255,0.18)"
                      strokeWidth="2.5"
                    />
                    <circle
                      cx="18"
                      cy="18"
                      r={RING_RADIUS}
                      fill="none"
                      stroke="#34d399"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeDasharray={RING_CIRCUMFERENCE}
                      strokeDashoffset={ringOffset}
                      className="transition-[stroke-dashoffset] duration-75"
                    />
                  </svg>
                  <span className="tabular-nums absolute font-mono text-[9px] font-medium text-emerald-300">
                    {Math.round(holdProgress)}%
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {errorMsg && (
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {errorMsg}
          </p>
        )}

        {/* Mode Body */}
        {mode === "vision" ? (
          <div className="flex flex-col gap-3">
            {perceptCameraShared && (
              <p className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
                Percept-1 sees your shared camera live. Hold up any card or
                letter, or capture a snapshot below.
              </p>
            )}
            <textarea
              value={visionPrompt}
              onChange={(e) => setVisionPrompt(e.target.value)}
              rows={2}
              className="w-full resize-none rounded-xl border border-stone-200/90 bg-white px-3.5 py-2.5 text-xs text-[#111110] placeholder:text-stone-400 focus:border-[#111110] focus:outline-none"
              placeholder="What should Unmute look for or schedule?"
            />
            <motion.button
              type="button"
              whileTap={{ scale: 0.98 }}
              disabled={busy}
              onClick={handleVisionCapture}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#111110] px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-[#2a2a28] disabled:opacity-45"
            >
              <Eye className="h-4 w-4" strokeWidth={1.75} />
              <span>{busy ? "Analyzing Scene…" : "Analyze What I'm Showing"}</span>
            </motion.button>
          </div>
        ) : asl ? (
          <AslComposer video={videoRef} active={cameraOn} connected={connected} busy={busy} send={onAslMessage} />
        ) : (
          <div className="flex flex-col gap-3">
            {/* Row 1: 4 Primary Intent Keys */}
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B6963]">
                Quick Responses
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
                {INTENT_KEYS.map(({ key, label, Icon }) => {
                  const isSuggested = suggestedSigns.includes(key);
                  return (
                    <motion.button
                      key={key}
                      type="button"
                      whileTap={{ scale: 0.96 }}
                      disabled={busy}
                      onClick={() => handleQuickButton(key)}
                      title={customSigns[key]}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                        isSuggested
                          ? "border-[#111110] bg-[#111110] text-white shadow-xs"
                          : "border-stone-200/90 bg-white text-[#111110] hover:border-stone-300 hover:bg-stone-50"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={2} />
                      <span className="truncate">{label}</span>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Row 2: 5 Numeric Time Keys */}
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6B6963]">
                Hours &amp; Party Size
              </p>
              <div className="grid grid-cols-5 gap-2">
                {NUMBER_KEYS.map(({ key, digit, sub }) => {
                  const isSuggested = suggestedSigns.includes(key);
                  return (
                    <motion.button
                      key={key}
                      type="button"
                      whileTap={{ scale: 0.95 }}
                      disabled={busy}
                      onClick={() => handleQuickButton(key)}
                      title={customSigns[key]}
                      className={`flex flex-col items-center justify-center rounded-xl border py-2 transition-colors disabled:opacity-45 ${
                        isSuggested
                          ? "border-[#111110] bg-[#111110] text-white shadow-xs"
                          : "border-stone-200/90 bg-white text-[#111110] hover:border-stone-300 hover:bg-stone-50"
                      }`}
                    >
                      <span className="tabular-nums font-mono text-sm font-semibold leading-none">
                        {digit}
                      </span>
                      <span
                        className={`mt-1 text-[10px] leading-none ${
                          isSuggested ? "text-stone-300" : "text-[#6B6963]"
                        }`}
                      >
                        {sub}
                      </span>
                    </motion.button>
                  );
                })}
              </div>
            </div>

            {/* Collapsible Custom Phrase Mapper */}
            <AnimatePresence>
              {showCustomEditor && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="studio-scroll max-h-44 space-y-2 overflow-y-auto rounded-2xl border border-stone-200/90 bg-white p-3">
                    <p className="text-[11px] font-medium text-[#6B6963]">
                      Customize what each key or sign tells Unmute to say:
                    </p>
                    {(Object.keys(CLEAN_LABELS) as GestureKey[]).map((key) => (
                      <div key={key} className="flex items-center gap-2">
                        <span className="w-20 shrink-0 truncate text-[11px] font-medium text-[#111110]">
                          {CLEAN_LABELS[key]}
                        </span>
                        <input
                          type="text"
                          value={customSigns[key]}
                          onChange={(e) =>
                            handleCustomSignChange({
                              ...customSigns,
                              [key]: e.target.value,
                            })
                          }
                          className="w-full rounded-lg border border-stone-200 bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#111110] focus:border-[#111110] focus:bg-white focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Pinned Bottom User Relay Input */}
      <form
        onSubmit={handleWhisperSubmit}
        className="flex items-center gap-2 rounded-xl border border-stone-200/90 bg-white p-1.5 pl-3.5 shadow-2xs focus-within:border-[#111110] transition-colors"
      >
        <input
          type="text"
          value={whisperText}
          onChange={(e) => setWhisperText(e.target.value)}
          placeholder="Type anything for Unmute to say aloud…"
          className="flex-1 bg-transparent text-xs text-[#111110] placeholder:text-stone-400 focus:outline-none"
        />
        <motion.button
          type="submit"
          whileTap={{ scale: 0.94 }}
          disabled={busy || !whisperText.trim()}
          aria-label="Relay phrase to call"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#111110] text-white transition hover:bg-[#2a2a28] disabled:opacity-30"
        >
          <ArrowUp className="h-4 w-4" strokeWidth={2} />
        </motion.button>
      </form>
    </aside>
  );
}
