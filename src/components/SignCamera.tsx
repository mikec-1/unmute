"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AslComposer } from "./AslComposer";
import { AnimatePresence, motion } from "motion/react";
import {
  Camera,
  CameraOff,
  Check,
  ChevronDown,
  Eye,
  Hand,
  SlidersHorizontal,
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
  onCameraSnap: (imageBase64: string, prompt: string) => void;
  suggestedSigns: GestureKey[];
  busy: boolean;
}

const HOLD_DURATION_MS = 700;
const COOLDOWN_MS = 2200;
const CUSTOM_SIGNS_STORAGE_KEY = "unmute.customSigns.v1";

const QUICK_FALLBACK_GESTURES: GestureKey[] = [
  "Thumb_Up",
  "Thumb_Down",
  "Closed_Fist",
  "Victory",
  "Fingers_1",
  "Fingers_2",
  "Fingers_3",
  "Fingers_4",
  "Fingers_5",
  "Head_Nod",
  "Head_Shake",
];

const RING_RADIUS = 16;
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
  onCameraSnap,
  suggestedSigns,
  busy,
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

  const [cameraOn, setCameraOn] = useState(false);
  const [asl, setAsl] = useState(false);
  const [modelStatus, setModelStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveGesture, setLiveGesture] = useState<GestureKey | null>(null);
  const [holdProgress, setHoldProgress] = useState(0);
  const [lastTriggered, setLastTriggered] = useState<{
    label: string;
    meaning: string;
    id: number;
  } | null>(null);
  const [showCustomEditor, setShowCustomEditor] = useState(false);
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

  const startCamera = useCallback(async () => {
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
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Camera permission denied. Use the tactile sign pad below."
      );
      setCameraOn(false);
    }
  }, []);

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
                ? `Hand model unavailable (${err.message}). Tactile sign pad is ready.`
                : "Hand model unavailable. Tactile sign pad is ready."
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
                  setLastTriggered({
                    label: GESTURE_META[detected].shortLabel,
                    meaning,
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
    setLastTriggered({
      label: GESTURE_META[gesture].shortLabel,
      meaning,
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
      setErrorMsg("Turn on the camera first to capture a scene.");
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

  const ringOffset =
    RING_CIRCUMFERENCE - (holdProgress / 100) * RING_CIRCUMFERENCE;

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col gap-4 rounded-3xl border border-stone-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_32px_-16px_rgba(20,20,19,0.1)]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F3F1EC] text-[#141413]">
            {mode === "vision" ? (
              <Eye className="h-4 w-4" />
            ) : (
              <Hand className="h-4 w-4" />
            )}
          </div>
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-[#141413]">
              {mode === "vision" ? "Vision Lens" : "Silent Remote"}
            </h2>
            <p className="text-[11px] text-[#63615C]">
              {mode === "vision"
                ? "Hold up bills, cards, or labels"
                : "Hold a sign 0.7s or tap below"}
            </p>
          </div>
        </div>

        <motion.button
          type="button"
          whileTap={{ scale: 0.96 }}
          onClick={cameraOn ? stopCamera : startCamera}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
            cameraOn
              ? "border border-stone-200 bg-[#F3F1EC] text-[#141413] hover:bg-stone-200/70"
              : "bg-[#141413] text-[#FAF9F6] hover:bg-[#2a2a28]"
          }`}
        >
          {cameraOn ? (
            <>
              <CameraOff className="h-3.5 w-3.5" /> Stop
            </>
          ) : (
            <>
              <Camera className="h-3.5 w-3.5" /> Start Camera
            </>
          )}
        </motion.button>
      </div>

      {mode === "call" && (
        <div className="flex gap-1 rounded-full bg-[#F3F1EC] p-1" role="group" aria-label="Camera recognition">
          {["Shortcuts", "ASL words"].map((label, index) => (
            <button type="button" key={label} aria-pressed={asl === Boolean(index)}
              className="flex-1 rounded-full px-2 py-1.5 text-xs font-medium text-stone-600 aria-pressed:bg-[#141413] aria-pressed:text-[#FAF9F6]"
              onClick={() => {setErrorMsg(null); setLastTriggered(null); setAsl(Boolean(index));}}>
              {label}
            </button>
          ))}
        </div>
      )}
      {/* Hardware Studio Lens */}
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border border-stone-200/80 bg-[#121211]">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`h-full w-full -scale-x-100 object-cover transition-opacity duration-300 ${
            cameraOn ? "opacity-100" : "opacity-0"
          }`}
        />

        {!cameraOn && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-stone-300">
              <Camera className="h-5 w-5" />
            </div>
            <p className="max-w-[24ch] text-xs leading-relaxed text-stone-300">
              {asl && mode === "call"
                ? "Turn on camera and keep both hands and shoulders in view."
                : "Turn on camera for hands-free signing, or tap the sign pad below."}
            </p>
          </div>
        )}

        {/* Top-left floating status pill */}
        <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full border border-white/10 bg-black/55 px-2.5 py-1 text-[11px] font-medium text-stone-200 backdrop-blur-md">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              cameraOn && modelStatus === "ready"
                ? "animate-pulse bg-emerald-400"
                : cameraOn
                  ? "bg-amber-400"
                  : "bg-stone-500"
            }`}
          />
          <span>
            {!cameraOn
              ? "Camera Standby"
              : mode === "vision"
                ? "Vision Feed Live"
                : modelStatus === "loading"
                  ? "Loading Hand Model…"
                  : modelStatus === "ready"
                    ? "Hand Tracking Active"
                    : "Camera Ready"}
          </span>
        </div>

        {/* Live Detected Gesture HUD with Circular Hold Ring */}
        <AnimatePresence>
          {liveGesture && mode === "call" && !asl && (
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="absolute inset-x-3 bottom-3 flex items-center justify-between gap-3 rounded-2xl border border-white/15 bg-black/70 px-3.5 py-2.5 text-white shadow-lg backdrop-blur-xl"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-xl leading-none">
                  {GESTURE_META[liveGesture].emoji}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold tracking-tight">
                    {GESTURE_META[liveGesture].shortLabel}
                  </p>
                  <p className="truncate text-[11px] text-stone-300">
                    {customSigns[liveGesture]}
                  </p>
                </div>
              </div>

              {/* Circular SVG Progress Ring */}
              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
                <svg className="h-10 w-10 -rotate-90" viewBox="0 0 40 40">
                  <circle
                    cx="20"
                    cy="20"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="3"
                  />
                  <circle
                    cx="20"
                    cy="20"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={ringOffset}
                    className="transition-[stroke-dashoffset] duration-75"
                  />
                </svg>
                <span className="tabular-nums absolute font-mono text-[10px] font-medium text-emerald-300">
                  {Math.round(holdProgress)}%
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Feedback & Error Messages */}
      <AnimatePresence mode="wait">
        {errorMsg && (
          <motion.p
            key="cam-error"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
          >
            {errorMsg}
          </motion.p>
        )}

        {lastTriggered && (
          <motion.div
            key={lastTriggered.id}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-950"
          >
            <span className="flex items-center gap-1.5 font-medium">
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              Sent: <strong>{lastTriggered.label}</strong>
            </span>
            <span className="truncate text-[11px] text-emerald-800/80">
              {lastTriggered.meaning}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mode Content: Vision Capture vs Tactile Sign Pad */}
      {mode === "vision" ? (
        <div className="flex flex-col gap-2.5">
          <label className="text-[11px] font-medium text-[#63615C]">
            Ask about what is in front of the lens
          </label>
          <textarea
            value={visionPrompt}
            onChange={(e) => setVisionPrompt(e.target.value)}
            rows={2}
            className="w-full resize-none rounded-2xl border border-stone-200 bg-[#FAF9F6] px-3.5 py-2.5 text-xs text-[#141413] placeholder:text-stone-400 focus:border-[#141413] focus:outline-none"
            placeholder="Describe what to check or book..."
          />
          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            disabled={busy}
            onClick={handleVisionCapture}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#141413] px-4 py-3 text-xs font-semibold text-[#FAF9F6] transition hover:bg-[#2a2a28] disabled:opacity-45"
          >
            <Eye className="h-4 w-4" />
            {busy ? "Analyzing Scene…" : "Capture & Analyze Scene"}
          </motion.button>
        </div>
      ) : asl ? (
        <AslComposer video={videoRef} active={cameraOn} connected={connected} busy={busy} send={onAslMessage} />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#63615C]">
              Tactile Sign Pad
            </span>
            <button
              type="button"
              onClick={() => setShowCustomEditor((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-medium text-[#63615C] transition hover:bg-[#F3F1EC] hover:text-[#141413]"
            >
              <SlidersHorizontal className="h-3 w-3" />
              <span>{showCustomEditor ? "Done" : "Customize phrases"}</span>
              <ChevronDown
                className={`h-3 w-3 transition-transform duration-200 ${
                  showCustomEditor ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            {QUICK_FALLBACK_GESTURES.map((g) => {
              const isSuggested = suggestedSigns.includes(g);
              return (
                <motion.button
                  key={g}
                  layout
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={busy}
                  onClick={() => handleQuickButton(g)}
                  title={customSigns[g]}
                  className={`relative flex items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-xs font-medium transition-colors disabled:opacity-45 ${
                    isSuggested
                      ? "border-[#141413] bg-[#141413] text-[#FAF9F6] shadow-sm"
                      : "border-stone-200/80 bg-[#F8F7F4] text-[#141413] hover:border-stone-300 hover:bg-[#F0EEE8]"
                  }`}
                >
                  {isSuggested && (
                    <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-emerald-400" />
                  )}
                  <span className="text-sm leading-none">
                    {GESTURE_META[g].emoji}
                  </span>
                  <span className="truncate">{GESTURE_META[g].shortLabel}</span>
                </motion.button>
              );
            })}
          </div>

          <AnimatePresence>
            {showCustomEditor && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
              >
                <div className="studio-scroll mt-1 max-h-52 space-y-2 overflow-y-auto rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-3">
                  <p className="text-[11px] text-[#63615C]">
                    Saved locally. Each sign sends this exact instruction:
                  </p>
                  {(Object.keys(GESTURE_META) as GestureKey[]).map((key) => (
                    <div key={key} className="flex items-center gap-2">
                      <span className="w-24 shrink-0 truncate text-[11px] font-medium text-[#141413]">
                        {GESTURE_META[key].emoji} {GESTURE_META[key].shortLabel}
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
                        className="w-full rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs text-[#141413] focus:border-[#141413] focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
    </motion.section>
  );
}
