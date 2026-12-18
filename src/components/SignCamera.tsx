"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { AslComposer } from "./AslComposer";
import {
  ArrowUp,
  Camera,
  CameraOff,
  Check,
  Hand,
  Pause,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  CAMERA_SETUP_STEPS,
  HAND_ZONE,
  SETUP_HOLD_FRAMES,
  SETUP_INTRO_MS,
  SETUP_SUCCESS_COPY,
  SETUP_SUCCESS_MS,
  computeAdaptedConfidence,
  evaluateSetupFrame,
  faceFromBoundingBox,
  handMetrics,
  isHandInCalibratedBox,
  readCalibrationProfile,
  sampleScene,
  writeCalibrationProfile,
  writeCameraSetupDone,
  type CameraCalibrationProfile,
  type CameraSetupStepId,
  type FaceMetrics,
  type HandMetrics,
  type LightMetrics,
  type SetupFrameEvaluation,
  type SetupTone,
} from "@/lib/cameraSetup";
import {
  GESTURE_META,
  detectHeadMotion,
  detectWaveMotion,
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
  callLive?: boolean;
  perceptCameraShared?: boolean;
  onCameraStarted?: () => void;
  startCameraSignal?: number;
}

const HOLD_DURATION_MS = 700;
const COOLDOWN_MS = 2200;
const CUSTOM_SIGNS_STORAGE_KEY = "unmute.customSigns.v2";

const EDITABLE_SIGN_KEYS: GestureKey[] = [
  "Thumb_Up",
  "Thumb_Down",
  "Closed_Fist",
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

const INTENT_KEYS: Array<{
  key: GestureKey;
  label: string;
  Icon: typeof Check;
}> = [
  { key: "Thumb_Up", label: "Yes", Icon: Check },
  { key: "Thumb_Down", label: "No", Icon: X },
  { key: "Closed_Fist", label: "Wait", Icon: Pause },
  { key: "Open_Palm", label: "Wave", Icon: Hand },
];

const NUMBER_KEYS: Array<{
  key: GestureKey;
  digit: string;
  sub: string;
}> = [
  { key: "Fingers_1", digit: "1", sub: "1" },
  { key: "Fingers_2", digit: "2", sub: "2" },
  { key: "Fingers_3", digit: "3", sub: "3" },
  { key: "Fingers_4", digit: "4", sub: "4" },
  { key: "Fingers_5", digit: "5", sub: "5" },
];

const CLEAN_LABELS: Record<GestureKey, string> = {
  Thumb_Up: "Yes",
  Thumb_Down: "No",
  Open_Palm: "Wave",
  Closed_Fist: "Wait",
  Pointing_Up: "1",
  Victory: "Thanks",
  ILoveYou: "Bye",
  Fingers_1: "1",
  Fingers_2: "2",
  Fingers_3: "3",
  Fingers_4: "4",
  Fingers_5: "5",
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

function setupToneClass(tone: SetupTone | undefined): string {
  if (tone === "good") return "border-[var(--tally)] text-[var(--tally)]";
  if (tone === "adjust") return "border-white/70 text-white";
  return "border-white/50 text-white/80";
}

type SetupPhase = "intro" | "active" | "success";

function SetupOverlay({
  stepIndex,
  evaluation,
  holdProgress,
  phase,
  modelReady,
  onSkip,
  onBack,
  onContinue,
}: {
  stepIndex: number;
  evaluation: SetupFrameEvaluation | null;
  holdProgress: number;
  phase: SetupPhase;
  modelReady: boolean;
  onSkip: () => void;
  onBack: () => void;
  onContinue: () => void;
}) {
  const step = CAMERA_SETUP_STEPS[stepIndex];
  const isHandStep = step?.track === "hand";
  const isFaceStep = step?.track === "face" || step?.id === "light";
  const tone: SetupTone =
    phase === "success" ? "good" : evaluation?.tone ?? "searching";
  const coaching =
    phase === "intro"
      ? step?.instruction
      : phase === "success"
        ? SETUP_SUCCESS_COPY[step?.id ?? "position"]
        : evaluation?.coaching ||
          (!modelReady ? "Starting camera tracker…" : step?.instruction);
  const statusLine =
    phase === "intro"
      ? "Read this, then hold the pose"
      : phase === "success"
        ? "Got it — continuing…"
        : holdProgress > 0
          ? "Hold still…"
          : step?.hint;
  const quality = evaluation?.quality ?? 0;
  const face = evaluation?.face;
  const hand = evaluation?.hand;
  // Mirrored video → flip X for on-screen markers
  const track = isHandStep ? hand : face;
  const markerLeft = track ? `${(1 - track.centerX) * 100}%` : null;
  const markerTop = track ? `${track.centerY * 100}%` : null;
  const faceBox =
    isFaceStep && face
      ? {
          left: `${(1 - face.centerX - face.width / 2) * 100}%`,
          top: `${(face.centerY - face.height / 2) * 100}%`,
          width: `${face.width * 100}%`,
          height: `${face.height * 100}%`,
        }
      : null;
  // Hand zone mirrored for CSS overlay
  const handZoneStyle = {
    left: `${(1 - HAND_ZONE.x1) * 100}%`,
    width: `${(HAND_ZONE.x1 - HAND_ZONE.x0) * 100}%`,
    top: `${HAND_ZONE.y0 * 100}%`,
    height: `${(HAND_ZONE.y1 - HAND_ZONE.y0) * 100}%`,
  };
  const guideScale = 0.92 + Math.min(0.14, quality * 0.14);
  const ringOffset =
    RING_CIRCUMFERENCE - (holdProgress / 100) * RING_CIRCUMFERENCE;
  const lightMean = evaluation?.light?.mean;

  return (
    <div className="absolute inset-0 z-20">
      {/* Full-bleed guide — no chrome stealing video height */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-0 bg-black/35" />

        {isHandStep ? (
          <motion.div
            className={`absolute border-[2.5px] transition-colors duration-150 ${setupToneClass(tone)}`}
            style={{
              ...handZoneStyle,
              boxShadow:
                tone === "good"
                  ? "0 0 0 9999px rgba(0,0,0,0.4), inset 0 0 40px rgba(255,255,255,0.14)"
                  : "0 0 0 9999px rgba(0,0,0,0.4)",
            }}
            animate={{ scale: guideScale }}
            transition={{ type: "spring", stiffness: 220, damping: 22 }}
          />
        ) : (
          <motion.div
            className={`absolute left-1/2 top-[12%] aspect-square w-[min(58%,20rem)] -translate-x-1/2 rounded-full border-[2.5px] transition-colors duration-150 sm:w-[min(42%,22rem)] ${setupToneClass(tone)}`}
            animate={{ scale: guideScale }}
            transition={{ type: "spring", stiffness: 220, damping: 22 }}
            style={{
              boxShadow:
                tone === "good"
                  ? "0 0 0 9999px rgba(0,0,0,0.4), inset 0 0 48px rgba(255,255,255,0.14)"
                  : "0 0 0 9999px rgba(0,0,0,0.4)",
            }}
          />
        )}

        {/* Live face box from detector */}
        {faceBox && (
          <motion.div
            className={`absolute rounded-full border-2 ${
              tone === "good" ? "border-[var(--tally)]" : "border-white/80"
            }`}
            style={faceBox}
            transition={{ type: "spring", stiffness: 280, damping: 28 }}
          />
        )}

        {markerLeft && markerTop && (
          <motion.div
            className={`absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
              tone === "good"
                ? "border-[var(--tally)] bg-[var(--tally)]"
                : "border-white bg-white/90"
            }`}
            style={{ left: markerLeft, top: markerTop }}
            animate={{ scale: tone === "good" ? 1.15 : 1 }}
            transition={{ duration: 0.12 }}
          />
        )}

        <div className="absolute right-3 top-3 flex h-14 w-14 items-center justify-center">
          <svg className="h-14 w-14 -rotate-90" viewBox="0 0 36 36">
            <circle
              cx="18"
              cy="18"
              r={RING_RADIUS}
              fill="none"
              stroke="rgba(255,255,255,0.2)"
              strokeWidth="2.5"
            />
            <circle
              cx="18"
              cy="18"
              r={RING_RADIUS}
              fill="none"
              stroke={tone === "good" ? "#ffffff" : "rgba(255,255,255,0.55)"}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={ringOffset}
              className="transition-[stroke-dashoffset] duration-75"
            />
          </svg>
          <span className="absolute font-mono text-[11px] font-semibold text-white">
            {Math.round(holdProgress)}
          </span>
        </div>
      </div>

      {/* Compact floating HUD — keeps the camera full height */}
      <div className="absolute inset-x-0 bottom-0 z-10 p-3 sm:p-4">
        <div className="mx-auto flex max-w-3xl flex-col gap-2 border border-white/15 bg-[var(--booth)]/90 px-3 py-2.5 shadow-lg backdrop-blur-md sm:px-4">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-white/50">
              Live setup · {stepIndex + 1}/{CAMERA_SETUP_STEPS.length}
            </p>
            <div className="flex gap-1">
              {CAMERA_SETUP_STEPS.map((s, i) => (
                <span
                  key={s.id}
                  className={`h-1.5 w-3.5 transition-colors ${
                    i < stepIndex
                      ? "bg-[var(--tally)]"
                      : i === stepIndex
                        ? "bg-white"
                        : "bg-white/25"
                  }`}
                />
              ))}
            </div>
            <div className="ml-auto flex flex-wrap gap-1.5">
              {typeof lightMean === "number" && (
                <span
                  className={`px-2 py-0.5 text-[10px] font-medium ${
                    evaluation?.light?.risky
                      ? "bg-white/20 text-white"
                      : "bg-white/10 text-white/70"
                  }`}
                >
                  Light {Math.round(lightMean)}
                </span>
              )}
              {face && isFaceStep && (
                <span className="bg-white/10 px-2 py-0.5 text-[10px] font-medium text-white/70">
                  Face {Math.round(face.height * 100)}
                </span>
              )}
              {isHandStep && hand && (
                <span className="bg-white/10 px-2 py-0.5 text-[10px] font-medium text-white/70">
                  Hand {Math.round(hand.span * 100)}
                </span>
              )}
              {step?.id === "try_sign" && (
                <span className="bg-white/10 px-2 py-0.5 text-[10px] font-medium text-white/70">
                  Yes 👍
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3 className="font-display text-lg font-semibold tracking-tight text-white sm:text-xl">
                {step?.title}
              </h3>
              <p
                className={`mt-0.5 text-sm font-medium leading-snug sm:text-base ${
                  phase === "success" || tone === "good"
                    ? "text-[var(--tally)]"
                    : tone === "adjust"
                      ? "text-white"
                      : "text-white/90"
                }`}
                aria-live="polite"
              >
                {(phase === "success" || tone === "good") && (
                  <Check
                    className="mr-1.5 inline h-4 w-4 -translate-y-0.5"
                    strokeWidth={2.2}
                  />
                )}
                {coaching}
              </p>
              <p className="mt-1 text-xs text-white/45">{statusLine}</p>
            </div>
            <div className="flex shrink-0 gap-1.5">
              {stepIndex > 0 && phase !== "success" && (
                <button
                  type="button"
                  onClick={onBack}
                  className="border border-white/20 px-2.5 py-1.5 text-xs font-medium text-white transition hover:bg-white/10"
                >
                  Back
                </button>
              )}
              {phase === "success" ? (
                <button
                  type="button"
                  onClick={onContinue}
                  className="bg-[var(--tally)] px-3 py-1.5 text-xs font-semibold text-[var(--booth)] transition hover:brightness-105"
                >
                  {stepIndex >= CAMERA_SETUP_STEPS.length - 1
                    ? "Start signing"
                    : "Next"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSkip}
                  className="border border-white/20 px-2.5 py-1.5 text-xs font-medium text-white/70 transition hover:text-white"
                >
                  Skip setup
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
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
  callLive = false,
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
  const faceDetectorRef = useRef<{
    detectForVideo: (
      video: HTMLVideoElement,
      timestampMs: number
    ) => {
      detections: Array<{
        boundingBox?: {
          originX: number;
          originY: number;
          width: number;
          height: number;
        };
      }>;
    };
    close?: () => void;
  } | null>(null);

  const customSignsRef = useRef(customSigns);
  customSignsRef.current = customSigns;
  const onSignTriggerRef = useRef(onSignTrigger);
  onSignTriggerRef.current = onSignTrigger;
  const onCameraStartedRef = useRef(onCameraStarted);
  onCameraStartedRef.current = onCameraStarted;
  // Where the wrist was when a shortcut hold began: a shortcut needs a still hand, a trained sign moves.
  const holdOriginRef = useRef({ x: 0, y: 0 });
  // The last trained sign that was recognised or recorded, shown in the same overlay as the shortcuts.
  const [signSeen, setSignSeen] = useState<{ label: string; detail: string; id: number } | null>(null);

  const [cameraOn, setCameraOn] = useState(false);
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
    "Describe what I am showing clearly and read any important details aloud."
  );
  const [calibration, setCalibration] =
    useState<CameraCalibrationProfile | null>(null);
  const calibrationRef = useRef<CameraCalibrationProfile | null>(null);
  calibrationRef.current = calibration;
  const calDraftRef = useRef<{
    faces: FaceMetrics[];
    lights: LightMetrics[];
    hands: HandMetrics[];
  }>({ faces: [], lights: [], hands: [] });
  const headHistoryRef = useRef<Array<{ x: number; y: number; t: number }>>([]);
  const wristHistoryRef = useRef<Array<{ x: number; y: number; t: number }>>(
    []
  );
  const frameCountRef = useRef(0);

  const [setupActive, setSetupActive] = useState(false);
  const [setupStepIndex, setSetupStepIndex] = useState(0);
  const [setupEval, setSetupEval] = useState<SetupFrameEvaluation | null>(null);
  const [setupHoldProgress, setSetupHoldProgress] = useState(0);
  const [setupPhase, setSetupPhase] = useState<SetupPhase>("intro");
  const setupActiveRef = useRef(false);
  setupActiveRef.current = setupActive;
  const setupStepIndexRef = useRef(0);
  setupStepIndexRef.current = setupStepIndex;
  const setupStepIdRef = useRef<CameraSetupStepId>(CAMERA_SETUP_STEPS[0].id);
  setupStepIdRef.current =
    CAMERA_SETUP_STEPS[setupStepIndex]?.id ?? "position";
  const setupPhaseRef = useRef<SetupPhase>("intro");
  setupPhaseRef.current = setupPhase;
  const setupHoldOkRef = useRef(0);
  const setupSceneTickRef = useRef(0);
  const setupSceneRef = useRef<ReturnType<typeof sampleScene>>(null);
  const setupSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const pendingNotifyRef = useRef(false);
  const advanceSetupRef = useRef<() => void>(() => {});

  const holdStateRef = useRef<{
    gesture: GestureKey | null;
    startedAt: number;
    lastFiredAt: number;
  }>({ gesture: null, startedAt: 0, lastFiredAt: 0 });

  // Restore saved custom sign phrases and calibration profile once on mount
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
      const cal = readCalibrationProfile();
      if (cal) {
        setCalibration(cal);
        calibrationRef.current = cal;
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

  // Each step: brief intro to read, then live hold, then success pause
  useEffect(() => {
    if (!setupActive) return;
    setupHoldOkRef.current = 0;
    setSetupHoldProgress(0);
    setSetupEval(null);
    setSetupPhase("intro");
    setupPhaseRef.current = "intro";
    if (setupSuccessTimerRef.current) {
      clearTimeout(setupSuccessTimerRef.current);
      setupSuccessTimerRef.current = null;
    }
    const intro = setTimeout(() => {
      setSetupPhase("active");
      setupPhaseRef.current = "active";
    }, SETUP_INTRO_MS);
    return () => clearTimeout(intro);
  }, [setupActive, setupStepIndex]);

  const advanceSetup = useCallback(() => {
    if (setupSuccessTimerRef.current) {
      clearTimeout(setupSuccessTimerRef.current);
      setupSuccessTimerRef.current = null;
    }
    const next = setupStepIndexRef.current + 1;
    if (next >= CAMERA_SETUP_STEPS.length) {
      writeCameraSetupDone(true);
      const draft = calDraftRef.current;
      const avg = (vals: number[], fallback: number) =>
        vals.length > 0
          ? vals.reduce((a, b) => a + b, 0) / vals.length
          : fallback;
      const faceCenterX = avg(
        draft.faces.map((f) => f.centerX),
        0.5
      );
      const faceCenterY = avg(
        draft.faces.map((f) => f.centerY),
        0.4
      );
      const faceHeight = avg(
        draft.faces.map((f) => f.height),
        0.25
      );
      const handSpan = avg(
        draft.hands.map((h) => h.span),
        0.22
      );
      const lightMean = avg(
        draft.lights.map((l) => l.mean),
        110
      );
      const lightCornerBias = avg(
        draft.lights.map((l) => l.cornerBias),
        0
      );
      const avgLight: LightMetrics | null =
        draft.lights.length > 0
          ? {
              mean: lightMean,
              cornerBias: lightCornerBias,
              risky: lightCornerBias > 35 || lightMean < 45,
            }
          : null;
      const minHandX =
        draft.hands.length > 0
          ? Math.min(...draft.hands.map((h) => h.minX))
          : HAND_ZONE.x0;
      const maxHandX =
        draft.hands.length > 0
          ? Math.max(...draft.hands.map((h) => h.maxX))
          : HAND_ZONE.x1;
      const minHandY =
        draft.hands.length > 0
          ? Math.min(...draft.hands.map((h) => h.minY))
          : HAND_ZONE.y0;
      const maxHandY =
        draft.hands.length > 0
          ? Math.max(...draft.hands.map((h) => h.maxY))
          : HAND_ZONE.y1;
      const profile: CameraCalibrationProfile = {
        faceCenterX,
        faceCenterY,
        faceHeight,
        handBox: {
          x0: Math.max(0, minHandX - 0.2),
          x1: Math.min(1, maxHandX + 0.2),
          y0: Math.max(0, minHandY - 0.2),
          y1: Math.min(1, maxHandY + 0.2),
        },
        handSpan,
        lightMean,
        lightCornerBias,
        adaptedConfidence: computeAdaptedConfidence(avgLight),
        calibratedAt: new Date().toISOString(),
      };
      writeCalibrationProfile(profile);
      setCalibration(profile);
      calibrationRef.current = profile;

      setSetupActive(false);
      setSetupStepIndex(0);
      setSetupEval(null);
      setSetupHoldProgress(0);
      setSetupPhase("intro");
      setupHoldOkRef.current = 0;
      if (pendingNotifyRef.current) {
        pendingNotifyRef.current = false;
        onCameraStartedRef.current?.();
      }
      return;
    }
    setSetupStepIndex(next);
  }, []);
  advanceSetupRef.current = advanceSetup;

  const enterSetupSuccess = useCallback(() => {
    if (setupPhaseRef.current === "success") return;
    setSetupPhase("success");
    setupPhaseRef.current = "success";
    setSetupHoldProgress(100);
    if (setupSuccessTimerRef.current) {
      clearTimeout(setupSuccessTimerRef.current);
    }
    setupSuccessTimerRef.current = setTimeout(() => {
      setupSuccessTimerRef.current = null;
      advanceSetupRef.current();
    }, SETUP_SUCCESS_MS);
  }, []);
  const enterSetupSuccessRef = useRef(enterSetupSuccess);
  enterSetupSuccessRef.current = enterSetupSuccess;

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

  const finishSetup = useCallback((persist: boolean) => {
    if (persist) writeCameraSetupDone(true);
    if (setupSuccessTimerRef.current) {
      clearTimeout(setupSuccessTimerRef.current);
      setupSuccessTimerRef.current = null;
    }
    setSetupActive(false);
    setSetupStepIndex(0);
    setSetupEval(null);
    setSetupHoldProgress(0);
    setSetupPhase("intro");
    setupHoldOkRef.current = 0;
    if (pendingNotifyRef.current) {
      pendingNotifyRef.current = false;
      onCameraStartedRef.current?.();
    }
  }, []);

  const beginSetup = useCallback(() => {
    calDraftRef.current = { faces: [], lights: [], hands: [] };
    setSetupStepIndex(0);
    setSetupEval(null);
    setSetupHoldProgress(0);
    setSetupPhase("intro");
    setupHoldOkRef.current = 0;
    setSetupActive(true);
  }, []);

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
    headHistoryRef.current = [];
    wristHistoryRef.current = [];
    setCameraOn(false);
    setLiveGesture(null);
    setHoldProgress(0);
    setSetupActive(false);
    pendingNotifyRef.current = false;
  }, []);

  const startCamera = useCallback(async (notify = true) => {
    setErrorMsg(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: "user",
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraOn(true);
      if (notify) {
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
    // Run during call mode, and also while camera setup is active (any mode)
    if (!cameraOn || (mode !== "call" && !setupActive)) return;
    let cancelled = false;

    async function initMediaPipe() {
      if (!recognizerRef.current || !faceDetectorRef.current) {
        setModelStatus("loading");
        try {
          const vision = await import("@mediapipe/tasks-vision");
          const fileset = await vision.FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
          );
          if (!recognizerRef.current) {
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
          }
          if (!faceDetectorRef.current) {
            try {
              const faceDetector = await withSilencedTfliteInfo(() =>
                vision.FaceDetector.createFromOptions(fileset, {
                  baseOptions: {
                    modelAssetPath:
                      "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
                    delegate: "GPU",
                  },
                  runningMode: "VIDEO",
                  minDetectionConfidence: 0.5,
                })
              );
              if (cancelled) {
                faceDetector.close();
                return;
              }
              faceDetectorRef.current = faceDetector;
            } catch {
              // Face detector is optional; hand signs still work cleanly if it fails
            }
          }
          setModelStatus("ready");
        } catch (err) {
          if (!cancelled) {
            setModelStatus("error");
            setErrorMsg(
              err instanceof Error
                ? `Vision model unavailable (${err.message}). Use relay keys below.`
                : "Vision model unavailable. Use relay keys below."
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
            const activeCalibration = calibrationRef.current;
            const confThreshold = activeCalibration?.adaptedConfidence ?? 0.45;

            let detected = mapMediaPipeToGestureKey(
              topGesture?.score && topGesture.score > confThreshold
                ? topGesture.categoryName
                : undefined,
              landmarks,
              handedness
            );

            if (setupActiveRef.current) {
              setupSceneTickRef.current += 1;
              const needsScene =
                setupStepIdRef.current === "light" ||
                setupSceneTickRef.current % 8 === 0;
              if (needsScene && video) {
                setupSceneRef.current = sampleScene(video);
              }

              const stepId = setupStepIdRef.current;
              const needsFace = stepId === "position" || stepId === "light";
              const needsHand = stepId === "hand" || stepId === "try_sign";

              let face: FaceMetrics | null = null;
              const faceDetector = faceDetectorRef.current;
              if (faceDetector && needsFace) {
                try {
                  const faceRes = withSilencedTfliteInfo(() =>
                    faceDetector.detectForVideo(video, now)
                  );
                  const box = faceRes.detections[0]?.boundingBox;
                  if (box) {
                    face = faceFromBoundingBox(
                      box,
                      video.videoWidth,
                      video.videoHeight
                    );
                  }
                } catch {
                  // Face detector can throw on a bad frame — keep last coaching
                }
              }

              const evaluation = evaluateSetupFrame({
                stepId,
                face,
                landmarks: needsHand ? landmarks ?? null : null,
                gesture: needsHand ? detected ?? null : null,
                scene: setupSceneRef.current,
              });
              setSetupEval(evaluation);
              const phase = setupPhaseRef.current;
              if (phase === "success") {
                setSetupHoldProgress(100);
              } else if (phase === "intro") {
                // Give time to read the step before filling the ring
                setupHoldOkRef.current = 0;
                setSetupHoldProgress(0);
              } else if (evaluation.ok) {
                if (evaluation.face) {
                  calDraftRef.current.faces = [
                    ...calDraftRef.current.faces.slice(-59),
                    evaluation.face,
                  ];
                }
                if (evaluation.light) {
                  calDraftRef.current.lights = [
                    ...calDraftRef.current.lights.slice(-59),
                    evaluation.light,
                  ];
                }
                if (evaluation.hand) {
                  calDraftRef.current.hands = [
                    ...calDraftRef.current.hands.slice(-59),
                    evaluation.hand,
                  ];
                }
                setupHoldOkRef.current += 1;
                const pct = Math.min(
                  100,
                  (setupHoldOkRef.current / SETUP_HOLD_FRAMES) * 100
                );
                setSetupHoldProgress(pct);
                if (setupHoldOkRef.current >= SETUP_HOLD_FRAMES) {
                  setupHoldOkRef.current = 0;
                  enterSetupSuccessRef.current();
                }
              } else {
                setupHoldOkRef.current = Math.max(
                  0,
                  setupHoldOkRef.current - 1
                );
                setSetupHoldProgress(
                  Math.min(
                    100,
                    (setupHoldOkRef.current / SETUP_HOLD_FRAMES) * 100
                  )
                );
              }
            } else {
              // Live mode: enforce calibrated hand box + Wave vs 5 + Head Nod/Shake
              const hs = holdStateRef.current;
              let hm: HandMetrics | null = null;
              let inZone = true;
              if (landmarks && landmarks.length >= 21) {
                hm = handMetrics(landmarks);
                if (
                  activeCalibration &&
                  !isHandInCalibratedBox(hm, activeCalibration)
                ) {
                  inZone = false;
                  detected = null;
                }
              }

              let wavedNow = false;
              if (
                inZone &&
                landmarks &&
                landmarks.length >= 21 &&
                (topGesture?.categoryName === "Open_Palm" ||
                  detected === "Fingers_5")
              ) {
                wristHistoryRef.current.push({
                  x: landmarks[0].x,
                  y: landmarks[0].y,
                  t: now,
                });
                wristHistoryRef.current = wristHistoryRef.current.filter(
                  (p) => now - p.t <= 750
                );
                if (
                  detectWaveMotion(wristHistoryRef.current, hm?.span ?? 0.2)
                ) {
                  wavedNow = true;
                  if (now - hs.lastFiredAt >= COOLDOWN_MS) {
                    hs.lastFiredAt = now;
                    hs.gesture = null;
                    wristHistoryRef.current = [];
                    setHoldProgress(0);
                    setLiveGesture("Open_Palm");
                    const meaning =
                      customSignsRef.current.Open_Palm ||
                      GESTURE_META.Open_Palm.shortLabel;
                    setRelayedToast({
                      label: CLEAN_LABELS.Open_Palm,
                      id: Date.now(),
                    });
                    onSignTriggerRef.current({
                      gesture: "Open_Palm",
                      meaning,
                      confidence: topGesture?.score ?? 0.9,
                      source: "camera",
                      timestamp: new Date().toISOString(),
                    });
                  }
                }
              } else {
                wristHistoryRef.current = [];
              }

              frameCountRef.current += 1;
              const faceDetector = faceDetectorRef.current;
              if (
                faceDetector &&
                frameCountRef.current % 2 === 0
              ) {
                try {
                  const faceRes = withSilencedTfliteInfo(() =>
                    faceDetector.detectForVideo(video, now)
                  );
                  const box = faceRes.detections[0]?.boundingBox;
                  if (box) {
                    const face = faceFromBoundingBox(
                      box,
                      video.videoWidth,
                      video.videoHeight
                    );
                    if (face) {
                      headHistoryRef.current.push({
                        x: face.centerX,
                        y: face.centerY,
                        t: now,
                      });
                      headHistoryRef.current = headHistoryRef.current.filter(
                        (p) => now - p.t <= 1000
                      );
                      const headMotion = detectHeadMotion(
                        headHistoryRef.current,
                        activeCalibration?.faceHeight ?? face.height
                      );
                      if (
                        headMotion &&
                        now - hs.lastFiredAt >= COOLDOWN_MS
                      ) {
                        hs.lastFiredAt = now;
                        hs.gesture = null;
                        headHistoryRef.current = [];
                        setHoldProgress(0);
                        setLiveGesture(headMotion);
                        const meaning =
                          customSignsRef.current[headMotion] ||
                          GESTURE_META[headMotion].shortLabel;
                        setRelayedToast({
                          label: CLEAN_LABELS[headMotion],
                          id: Date.now(),
                        });
                        onSignTriggerRef.current({
                          gesture: headMotion,
                          meaning,
                          confidence: 0.92,
                          source: "camera",
                          timestamp: new Date().toISOString(),
                        });
                      }
                    }
                  }
                } catch {
                  // ignore occasional face detector frame glitch
                }
              }

              if (wavedNow) {
                hs.gesture = null;
                setHoldProgress(0);
              } else if (detected) {
                setLiveGesture(detected);
                if (now - hs.lastFiredAt < COOLDOWN_MS) {
                  setHoldProgress(0);
                } else if (
                  hs.gesture === detected &&
                  landmarks &&
                  Math.hypot(
                    landmarks[0].x - holdOriginRef.current.x,
                    landmarks[0].y - holdOriginRef.current.y
                  ) >
                    (hm?.span ?? 0.2) * 0.6
                ) {
                  // The hand travelled: that is a trained sign in progress, not a held shortcut.
                  hs.startedAt = now;
                  holdOriginRef.current = { x: landmarks[0].x, y: landmarks[0].y };
                  setHoldProgress(5);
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
                  if (landmarks)
                    holdOriginRef.current = { x: landmarks[0].x, y: landmarks[0].y };
                  setHoldProgress(5);
                }
              } else {
                hs.gesture = null;
                setLiveGesture(null);
                setHoldProgress(0);
              }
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
  }, [cameraOn, mode, setupActive]);

  useEffect(() => {
    return () => {
      stopCamera();
      recognizerRef.current?.close?.();
      faceDetectorRef.current?.close?.();
      faceDetectorRef.current = null;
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
    <aside className="relative flex h-full min-h-[70vh] flex-col bg-[var(--booth)] text-white lg:min-h-0">
      <div
        className={`h-1 shrink-0 ${cameraOn ? "bg-[var(--tally)]" : "bg-transparent"}`}
        aria-hidden
      />
      <div
        className={`flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[var(--booth-lift)] px-3 ${
          setupActive ? "py-1.5" : "py-2"
        }`}
      >
        <div className="min-w-0">
          <p className="font-display text-base font-semibold tracking-tight">
            You
          </p>
          {!setupActive && (
            <p className="truncate text-[11px] text-[var(--line)]">
              {mode === "vision" ? "Vision" : "Signs & controls"}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Trained signs (everyone's takes in data/signs plus this browser's) run next to the shortcuts. */}
          {mode === "call" && !setupActive && (
            <AslComposer
              video={videoRef}
              active={cameraOn}
              onSeen={(label, detail) => {
                const id = Date.now();
                setSignSeen({ label, detail, id });
                setTimeout(() => setSignSeen((s) => (s?.id === id ? null : s)), 2500);
              }}
              onWord={(word) => {
                // A wave already relays "Hi / Goodbye" as a shortcut: do not add the same sign twice.
                if (
                  /^(hi|goodbye)$/i.test(word) &&
                  performance.now() - holdStateRef.current.lastFiredAt < 2500
                )
                  return;
                setWhisperText((prev) => `${prev.trimEnd()} ${word}`.trim());
              }}
            />
          )}
          {mode === "call" && !setupActive && (
            <button
              type="button"
              onClick={() => setShowCustomEditor((v) => !v)}
              className={`inline-flex items-center gap-1.5 border px-2 py-1 text-xs font-medium transition ${
                showCustomEditor
                  ? "border-white bg-white text-[var(--booth)]"
                  : "border-white/20 text-white/70 hover:text-white"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.75} />
              Phrases
            </button>
          )}

          {cameraOn && !setupActive && (
            <button
              type="button"
              onClick={() => {
                writeCameraSetupDone(false);
                pendingNotifyRef.current = false;
                beginSetup();
              }}
              className={`inline-flex items-center gap-1 border px-2 py-1 text-xs font-medium transition ${
                calibration
                  ? "border-[var(--tally)]/60 text-white hover:bg-white/10"
                  : "border-white/20 text-white/70 hover:text-white"
              }`}
              title={
                calibration
                  ? `Calibrated · Conf ${calibration.adaptedConfidence.toFixed(2)} · Click to recalibrate`
                  : "Calibrate camera zone, lighting & head scale"
              }
            >
              {calibration ? (
                <>
                  <Check className="h-3 w-3 text-[var(--tally)]" strokeWidth={2.2} />
                  Calibrated
                </>
              ) : (
                "Calibrate"
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              cameraOn ? stopCamera() : void startCamera(false)
            }
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium transition ${
              cameraOn
                ? "border border-white/20 text-white hover:bg-white/10"
                : "bg-white text-[var(--booth)] hover:bg-white/90"
            }`}
          >
            {cameraOn ? (
              <>
                <CameraOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                Stop
              </>
            ) : (
              <>
                <Camera className="h-3.5 w-3.5" strokeWidth={1.75} />
                Camera
              </>
            )}
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden bg-black lg:min-h-[calc(100dvh-8rem)]">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`absolute inset-0 h-full w-full -scale-x-100 object-cover transition-opacity duration-300 ${
            cameraOn ? "opacity-100" : "opacity-0"
          }`}
        />

        {!cameraOn && (
          <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
            <Camera className="mb-3 h-8 w-8 text-white/30" strokeWidth={1.5} />
            <p className="font-display text-base font-medium text-white/70">
              Camera off
            </p>
            <p className="mt-1 text-xs text-white/40">
              Start the camera to sign
            </p>
          </div>
        )}

        {cameraOn && setupActive && (
          <SetupOverlay
            stepIndex={setupStepIndex}
            evaluation={setupEval}
            holdProgress={setupHoldProgress}
            phase={setupPhase}
            modelReady={modelStatus === "ready"}
            onSkip={() => finishSetup(true)}
            onBack={() => setSetupStepIndex((i) => Math.max(0, i - 1))}
            onContinue={() => advanceSetupRef.current()}
          />
        )}

        <div className="absolute left-3 top-3 flex items-center gap-2 bg-[var(--booth)]/85 px-2.5 py-1.5 text-xs font-medium text-white">
          <span
            className={`h-2 w-2 ${
              setupActive
                ? "bg-[var(--tally)]"
                : cameraOn && (modelStatus === "ready" || mode === "vision")
                  ? "tally-live bg-[var(--tally)]"
                  : cameraOn
                    ? "bg-[var(--tally)]/50"
                    : "bg-white/30"
            }`}
          />
          <span>
            {!cameraOn
              ? "Off"
              : setupActive
                ? "Calibrating"
                : mode === "vision"
                  ? "Live"
                  : modelStatus === "loading"
                    ? "Starting…"
                    : modelStatus === "ready"
                      ? calibration
                        ? `Calibrated · Conf ${calibration.adaptedConfidence.toFixed(2)} · Nod/Shake live`
                        : "Ready · Nod/Shake live"
                      : "Live"}
          </span>
        </div>

        <AnimatePresence>
          {relayedToast && (
            <motion.div
              key={relayedToast.id}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              className="absolute right-3 top-3 inline-flex items-center gap-1.5 bg-[var(--live)] px-2.5 py-1 text-[11px] font-semibold text-white"
            >
              <Check className="h-3 w-3" strokeWidth={2.2} />
              Relayed · {relayedToast.label}
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {(signSeen || whisperText) && mode === "call" && !setupActive && (
            <motion.div
              key="sign-seen"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.15 }}
              className="absolute inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-white/10 bg-black/80 px-4 py-3 text-white"
            >
              <div className="min-w-0" role="status">
                {/* The recognised signs line up here as the message. It is spoken only after Send. */}
                <p className="font-display truncate text-xl font-semibold tracking-tight sm:text-2xl">
                  {whisperText || signSeen?.label}
                </p>
                <p className="truncate text-xs text-white/60">
                  {signSeen
                    ? `${whisperText && whisperText !== signSeen.label ? `${signSeen.label} · ` : ""}${signSeen.detail}`
                    : "Ready to send"}
                </p>
              </div>
              {whisperText && (
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWhisperText("")}
                    className="border border-white/30 px-3 py-2 text-sm font-medium text-white/80 hover:bg-white/10"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRelayedToast({ label: "Relayed phrase", id: Date.now() });
                      onSendWhisper(whisperText.trim());
                      setWhisperText("");
                    }}
                    className="bg-white px-4 py-2 text-sm font-semibold text-[var(--booth)] hover:bg-white/90 disabled:opacity-40"
                  >
                    Send
                  </button>
                </div>
              )}
            </motion.div>
          )}
          {liveGesture && !signSeen && !whisperText && mode === "call" && !setupActive && (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.15 }}
              className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-3 border-t border-white/10 bg-black/80 px-4 py-3 text-white"
            >
              <div className="min-w-0">
                <p className="font-display truncate text-xl font-semibold tracking-tight sm:text-2xl">
                  {CLEAN_LABELS[liveGesture]}
                </p>
                <p className="truncate text-xs text-white/60">
                  {customSigns[liveGesture]}
                </p>
              </div>

              <div className="relative flex h-10 w-10 shrink-0 items-center justify-center">
                <svg className="h-10 w-10 -rotate-90" viewBox="0 0 36 36">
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
                    stroke="#ffffff"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={ringOffset}
                    className="transition-[stroke-dashoffset] duration-75"
                  />
                </svg>
                <span className="tabular-nums absolute font-mono text-[9px] font-medium text-white">
                  {Math.round(holdProgress)}%
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {showCustomEditor && mode === "call" && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              transition={{ duration: 0.16 }}
              className="absolute inset-x-3 bottom-3 z-20 max-h-[40%] overflow-hidden border border-white/15 bg-black/90 shadow-lg"
            >
              <div className="studio-scroll max-h-full space-y-2 overflow-y-auto p-3">
                <p className="text-[11px] text-white/55">
                  Map each key to what Unmute should say
                </p>
                {EDITABLE_SIGN_KEYS.map((key) => (
                  <div key={key} className="flex items-center gap-2">
                    <span className="w-20 shrink-0 truncate text-[11px] font-medium text-white/80">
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
                      className="w-full border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white focus:border-white/40 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {errorMsg && (
        <p className="shrink-0 border-t border-white/20 bg-white/10 px-3 py-1.5 text-xs text-white/90">
          {errorMsg}
        </p>
      )}

      <div
        // In call mode nothing sits under the camera: gestures and trained signs show in the overlay on the picture.
        className={`shrink-0 space-y-1.5 border-t border-white/10 bg-[var(--booth)] px-3 py-2 ${
          setupActive || mode !== "vision" ? "hidden" : ""
        }`}
      >
        {mode === "vision" ? (
          <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
            {perceptCameraShared && (
              <p className="shrink-0 text-[11px] text-white/70 sm:max-w-[14rem]">
                Percept-1 sees this camera.
              </p>
            )}
            <input
              type="text"
              value={visionPrompt}
              onChange={(e) => setVisionPrompt(e.target.value)}
              className="min-w-0 flex-1 border border-white/15 bg-black/40 px-2.5 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
              placeholder="What should Unmute look for?"
            />
            <button
              type="button"
              disabled={busy}
              onClick={handleVisionCapture}
              className="inline-flex shrink-0 items-center justify-center gap-1.5 bg-white px-3 py-1.5 text-xs font-semibold text-[var(--booth)] transition hover:bg-white/90 disabled:opacity-45"
            >
              <Camera className="h-3.5 w-3.5" strokeWidth={1.75} />
              {busy ? "…" : "Analyze"}
            </button>
          </div>
        ) : (
          <div className={`flex flex-col ${callLive ? "gap-2" : "gap-1.5"}`}>
            <div className={`flex ${callLive ? "gap-1.5" : "gap-1"}`}>
              {INTENT_KEYS.map(({ key, label, Icon }) => {
                const isSuggested = suggestedSigns.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={busy}
                    onClick={() => handleQuickButton(key)}
                    title={customSigns[key]}
                    className={`flex min-w-0 flex-[1.35] items-center justify-center gap-1 border font-medium transition-colors disabled:opacity-45 ${
                      callLive
                        ? "min-h-12 px-2 py-3 text-sm sm:text-base"
                        : "px-1 py-1.5 text-[11px] sm:text-xs"
                    } ${
                      isSuggested
                        ? "border-white bg-white text-[var(--booth)]"
                        : "border-white/15 text-white/85 hover:border-white/35 hover:bg-white/5"
                    }`}
                  >
                    <Icon
                      className={`shrink-0 ${callLive ? "h-4 w-4" : "h-3 w-3"}`}
                      strokeWidth={2}
                    />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
              {NUMBER_KEYS.map(({ key, digit }) => {
                const isSuggested = suggestedSigns.includes(key);
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={busy}
                    onClick={() => handleQuickButton(key)}
                    title={customSigns[key]}
                    className={`flex shrink-0 items-center justify-center border font-mono font-semibold transition-colors disabled:opacity-45 ${
                      callLive
                        ? "min-h-12 w-12 text-base sm:w-14 sm:text-lg"
                        : "w-8 py-1.5 text-xs sm:w-9"
                    } ${
                      isSuggested
                        ? "border-white bg-white text-[var(--booth)]"
                        : "border-white/15 text-white/85 hover:border-white/35 hover:bg-white/5"
                    }`}
                  >
                    {digit}
                  </button>
                );
              })}
            </div>

            <form
              onSubmit={handleWhisperSubmit}
              className={`flex items-center gap-1.5 border border-white/15 bg-black/30 focus-within:border-white/35 ${
                callLive ? "p-1.5 pl-3" : "p-1 pl-2.5"
              }`}
            >
              <input
                type="text"
                value={whisperText}
                onChange={(e) => setWhisperText(e.target.value)}
                placeholder="Message…"
                className={`flex-1 bg-transparent text-white placeholder:text-white/35 focus:outline-none ${
                  callLive ? "text-sm" : "text-xs"
                }`}
              />
              <button
                type="submit"
                disabled={busy || !whisperText.trim()}
                aria-label="Relay phrase to call"
                className={`flex shrink-0 items-center justify-center bg-white text-[var(--booth)] transition hover:bg-white/90 disabled:opacity-30 ${
                  callLive ? "h-9 w-9" : "h-7 w-7"
                }`}
              >
                <ArrowUp
                  className={callLive ? "h-4 w-4" : "h-3.5 w-3.5"}
                  strokeWidth={2}
                />
              </button>
            </form>
          </div>
        )}
      </div>
    </aside>
  );
}
