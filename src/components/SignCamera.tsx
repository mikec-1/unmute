"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AslComposer } from "./AslComposer";
import {
  Camera,
  CameraOff,
  Eye,
  Hand,
  Settings2,
  Sparkles,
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

const QUICK_FALLBACK_GESTURES: GestureKey[] = [
  "Thumb_Up",
  "Thumb_Down",
  "Open_Palm",
  "Victory",
  "Fingers_1",
  "Fingers_2",
  "Fingers_3",
  "Fingers_4",
  "Fingers_5",
  "Head_Nod",
  "Head_Shake",
];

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
  const [lastTriggered, setLastTriggered] = useState<string | null>(null);
  const [showCustomEditor, setShowCustomEditor] = useState(false);
  const [visionPrompt, setVisionPrompt] = useState(
    "Read what I am holding, highlight deadlines or risks, and take action if needed."
  );

  const holdStateRef = useRef<{
    gesture: GestureKey | null;
    startedAt: number;
    lastFiredAt: number;
  }>({ gesture: null, startedAt: 0, lastFiredAt: 0 });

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
          : "Camera permission denied — use 1-click sign buttons below."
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
          const recognizer = await vision.GestureRecognizer.createFromOptions(
            fileset,
            {
              baseOptions: {
                modelAssetPath:
                  "https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task",
                delegate: "GPU",
              },
              runningMode: "VIDEO",
              numHands: 1,
            }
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
                ? `MediaPipe failed to load (${err.message}). Use quick-sign buttons below.`
                : "MediaPipe load error. Use quick-sign buttons below."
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
            const res = recognizer.recognizeForVideo(video, now);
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
                  setLastTriggered(
                    `${GESTURE_META[detected].emoji} ${meaning}`
                  );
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
    setLastTriggered(`${GESTURE_META[gesture].emoji} ${meaning}`);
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
      setErrorMsg("Turn the camera on first to capture a scene for Vision Assist.");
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

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Hand className="h-5 w-5 text-emerald-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-200">
            {mode === "vision" ? "Vision Camera Input" : "Sign & Gesture Input"}
          </h2>
        </div>
        <button
          type="button"
          onClick={cameraOn ? stopCamera : startCamera}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
            cameraOn
              ? "bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
              : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
          }`}
        >
          {cameraOn ? (
            <>
              <CameraOff className="h-3.5 w-3.5" /> Stop Cam
            </>
          ) : (
            <>
              <Camera className="h-3.5 w-3.5" /> Start Cam
            </>
          )}
        </button>
      </div>

      {mode === "call" && (
        <div className="flex gap-1 rounded-xl bg-zinc-950 p-1" role="group" aria-label="Camera recognition">
          {["Shortcuts", "ASL words"].map((label, index) => (
            <button type="button" key={label} aria-pressed={asl === Boolean(index)}
              className="flex-1 rounded-lg px-2 py-2 text-sm text-zinc-400 aria-pressed:bg-zinc-700 aria-pressed:text-white"
              onClick={() => {setErrorMsg(null); setLastTriggered(null); setAsl(Boolean(index));}}>
              {label}
            </button>
          ))}
        </div>
      )}
      {/* Video viewport */}
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`h-full w-full -scale-x-100 object-cover ${
            cameraOn ? "opacity-100" : "opacity-20"
          }`}
        />

        {!cameraOn && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center">
            <Camera className="mb-2 h-8 w-8 text-zinc-600" />
            <p className="text-xs text-zinc-400">
              {asl && mode === "call" ? "Start the camera and keep both hands and shoulders in view." : "Start the camera or use the controls below."}
            </p>
          </div>
        )}

        {/* Model status pill */}
        {cameraOn && mode === "call" && !asl && (
          <div className="absolute left-2.5 top-2.5 rounded-full bg-zinc-950/80 px-2.5 py-1 text-[11px] font-medium text-zinc-300 backdrop-blur">
            {modelStatus === "loading" && "Loading MediaPipe..."}
            {modelStatus === "ready" && "MediaPipe 30fps Active"}
            {modelStatus === "error" && "Camera Only (Fallback Ready)"}
          </div>
        )}

        {/* Live detected sign & 700ms hold progress bar */}
        {liveGesture && mode === "call" && !asl && (
          <div className="absolute inset-x-3 bottom-3 rounded-xl border border-emerald-500/40 bg-zinc-950/90 p-2.5 backdrop-blur">
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-300">
              <span>
                {GESTURE_META[liveGesture].emoji}{" "}
                {GESTURE_META[liveGesture].shortLabel}
              </span>
              <span className="text-[11px] text-zinc-400">
                Hold {Math.round(holdProgress)}%
              </span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-emerald-400 transition-all duration-75"
                style={{ width: `${holdProgress}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {errorMsg && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          {errorMsg}
        </p>
      )}

      {lastTriggered && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs text-emerald-300">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Last sent: {lastTriggered}</span>
        </div>
      )}

      {mode === "vision" ? (
        <div className="flex flex-col gap-2">
          <textarea
            value={visionPrompt}
            onChange={(e) => setVisionPrompt(e.target.value)}
            rows={2}
            className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
            placeholder="Ask Grok Vision about what's in front of the camera..."
          />
          <button
            type="button"
            disabled={busy}
            onClick={handleVisionCapture}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 py-3 text-sm font-bold text-zinc-950 transition hover:bg-amber-300 disabled:opacity-50"
          >
            <Eye className="h-4 w-4" />
            {busy ? "Analyzing Scene..." : "Capture Scene & Act (Blind Assist)"}
          </button>
        </div>
      ) : asl ? (
        <AslComposer video={videoRef} active={cameraOn} connected={connected} busy={busy} send={onAslMessage} />
      ) : (
        <>
          {/* Quick 1-click sign fallback + suggested highlight */}
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                Quick Sign Triggers (Zero-Fail Demo)
              </span>
              <button
                type="button"
                onClick={() => setShowCustomEditor((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] text-emerald-400 hover:text-emerald-300"
              >
                <Settings2 className="h-3 w-3" />
                {showCustomEditor ? "Hide Macros" : "Custom Signs"}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {QUICK_FALLBACK_GESTURES.map((g) => {
                const isSuggested = suggestedSigns.includes(g);
                return (
                  <button
                    key={g}
                    type="button"
                    disabled={busy}
                    onClick={() => handleQuickButton(g)}
                    title={customSigns[g]}
                    className={`flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-xs font-medium transition disabled:opacity-50 ${
                      isSuggested
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-200 ring-1 ring-emerald-400/50"
                        : "border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-800"
                    }`}
                  >
                    <span>{GESTURE_META[g].emoji}</span>
                    <span className="truncate">{GESTURE_META[g].shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Editable Custom Sign Macros */}
          {showCustomEditor && (
            <div className="max-h-52 space-y-2 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3">
              <p className="text-[11px] text-zinc-400">
                Map any hand sign to a personal macro phrase:
              </p>
              {(Object.keys(GESTURE_META) as GestureKey[]).map((key) => (
                <div key={key} className="flex items-center gap-2">
                  <span className="w-20 shrink-0 text-xs text-zinc-300">
                    {GESTURE_META[key].emoji} {GESTURE_META[key].shortLabel}
                  </span>
                  <input
                    type="text"
                    value={customSigns[key]}
                    onChange={(e) =>
                      onUpdateCustomSigns({
                        ...customSigns,
                        [key]: e.target.value,
                      })
                    }
                    className="w-full rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
