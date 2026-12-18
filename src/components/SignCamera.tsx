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
  EyeOff,
  Hand,
  Pause,
  ScanFace,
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
  detectWaveMotion,
  evaluateAttention,
  mapMediaPipeToGestureKey,
  smoothGestureWindow,
  type AttentionReason,
} from "@/lib/gestureUtils";
import {
  detectHeadYesNo,
  HEAD_WINDOW_MS,
  stdDev,
  type HeadSample,
} from "@/lib/headMotion";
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
  onSigningStart?: () => void;
  onSendWhisper: (text: string) => void;
  onCameraSnap: (imageBase64: string, prompt: string) => void;
  suggestedSigns: GestureKey[];
  busy: boolean;
  callLive?: boolean;
  perceptCameraShared?: boolean;
  onCameraStarted?: () => void;
  startCameraSignal?: number;
}

// The team recognises only the trained signs in data/signs. The ready-made shortcut gestures
// (numbers, wave) stay in the code for the camera setup and are off in a call.
const SHORTCUTS_ENABLED = false;
// Head nod = Yes and head shake = No stay on in a call, only while no hand is in view.
const HEAD_YES_NO = true;
// Three universal quick-control hand gestures stay on during calls alongside trained signs.
const CALL_HAND_SIGNS = new Set<GestureKey>(["Thumb_Up", "Thumb_Down", "Closed_Fist"]);
const HOLD_DURATION_MS = 950;
const COOLDOWN_MS = 2600;
const HOLD_GRACE_MS = 260;
const GESTURE_WINDOW_SIZE = 9;
const ATTENTION_LOST_MS = 650;
const ATTENTION_REGAIN_MS = 180;
const CUSTOM_SIGNS_STORAGE_KEY = "unmute.customSigns.v2";

const EDITABLE_SIGN_KEYS: GestureKey[] = [
  "Thumb_Up",
  "Thumb_Down",
  "Closed_Fist",
  "Open_Palm",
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
  { key: "Closed_Fist", label: "Stop", Icon: Pause },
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
  Closed_Fist: "Stop",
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
  onSigningStart,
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
        keypoints?: Array<{ x: number; y: number }>;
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
  const onSigningStartRef = useRef(onSigningStart);
  onSigningStartRef.current = onSigningStart;
  const wasLiveSigningRef = useRef(false);
  // The last trained sign that was recognised or recorded, shown in the same overlay as the shortcuts.
  const [signSeen, setSignSeen] = useState<{
    label: string;
    detail: string;
    percent: number;
    id: number;
  } | null>(null);
  // Closest trained phrase while the hands are still up. The ring shows this, not hold time.
  // True while "Teach a sign" records takes: nothing is sent then, not even a head Yes or No.
  const recordingRef = useRef(false);
  const [liveMatch, setLiveMatch] = useState<{ phrase: string; percent: number } | null>(null);

  const [cameraOn, setCameraOn] = useState(false);
  const cameraOnRef = useRef(false);
  cameraOnRef.current = cameraOn;
  const [modelStatus, setModelStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveGesture, setLiveGesture] = useState<GestureKey | null>(null);
  // Hold time still decides when a shortcut fires. It is not the number on the ring.
  const [, setHoldProgress] = useState(0);
  // MediaPipe score for the shortcut on screen. Hold time still decides when it fires.
  const [gestureScore, setGestureScore] = useState(0);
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
    yaws: number[];
    pitches: number[];
  }>({ faces: [], lights: [], hands: [], yaws: [], pitches: [] });
  const headHistoryRef = useRef<HeadSample[]>([]);
  const wristHistoryRef = useRef<Array<{ x: number; y: number; t: number }>>(
    []
  );
  const gestureWindowRef = useRef<Array<GestureKey | null>>([]);
  const frameCountRef = useRef(0);
  const [attentionGateOn, setAttentionGateOn] = useState(true);
  const attentionGateOnRef = useRef(true);
  attentionGateOnRef.current = attentionGateOn;
  const [attentionLocked, setAttentionLocked] = useState(false);
  const [attentionReason, setAttentionReason] =
    useState<AttentionReason>("no_face");
  const attentionTimingRef = useRef<{
    lastAttentiveAt: number;
    firstAttentiveAt: number;
    locked: boolean;
    reason: AttentionReason;
  }>({
    lastAttentiveAt: 0,
    firstAttentiveAt: 0,
    locked: false,
    reason: "no_face",
  });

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
    lastSeenAt: number;
    lastFiredAt: number;
  }>({ gesture: null, startedAt: 0, lastSeenAt: 0, lastFiredAt: 0 });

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
        neutralYaw:
          draft.yaws.length > 0
            ? avg(draft.yaws, 0)
            : undefined,
        neutralPitch:
          draft.pitches.length > 0
            ? avg(draft.pitches, 0.5)
            : undefined,
        yawNoise: stdDev(draft.yaws),
        pitchNoise: stdDev(draft.pitches),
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
    calDraftRef.current = {
      faces: [],
      lights: [],
      hands: [],
      yaws: [],
      pitches: [],
    };
    gestureWindowRef.current = [];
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
    gestureWindowRef.current = [];
    attentionTimingRef.current = {
      lastAttentiveAt: 0,
      firstAttentiveAt: 0,
      locked: false,
      reason: "no_face",
    };
    setAttentionLocked(false);
    setAttentionReason("no_face");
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
      attentionTimingRef.current = {
        lastAttentiveAt: 0,
        firstAttentiveAt: 0,
        locked: false,
        reason: "no_face",
      };
      setAttentionLocked(false);
      setAttentionReason("no_face");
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
    if (!setupActive && !SHORTCUTS_ENABLED && CALL_HAND_SIGNS.size === 0) {
      holdStateRef.current = {
        gesture: null,
        startedAt: 0,
        lastSeenAt: 0,
        lastFiredAt: 0,
      };
      gestureWindowRef.current = [];
      setLiveGesture(null);
      setHoldProgress(0);
    }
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

        if (
          video &&
          recognizer &&
          video.readyState >= 2 &&
          (setupActive || SHORTCUTS_ENABLED || HEAD_YES_NO || CALL_HAND_SIGNS.size > 0)
        ) {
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

            if (
              !SHORTCUTS_ENABLED &&
              !setupActiveRef.current &&
              (recordingRef.current || !detected || !CALL_HAND_SIGNS.has(detected))
            ) {
              detected = null;
            }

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
              let faceKeypoints: Array<{ x: number; y: number }> | undefined;
              const faceDetector = faceDetectorRef.current;
              if (faceDetector && needsFace) {
                try {
                  const faceRes = withSilencedTfliteInfo(() =>
                    faceDetector.detectForVideo(video, now)
                  );
                  const det = faceRes.detections[0];
                  const box = det?.boundingBox;
                  faceKeypoints = det?.keypoints;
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
                  if (stepId === "position" && faceKeypoints && faceKeypoints.length >= 4) {
                    const attSample = evaluateAttention({
                      face: evaluation.face,
                      keypoints: faceKeypoints,
                    });
                    calDraftRef.current.yaws = [
                      ...calDraftRef.current.yaws.slice(-59),
                      attSample.yaw,
                    ];
                    calDraftRef.current.pitches = [
                      ...calDraftRef.current.pitches.slice(-59),
                      attSample.pitch,
                    ];
                  }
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
              // Live mode: Face ID attention gate + calibrated hand box + Head Nod/Shake + Wave vs 5
              const hs = holdStateRef.current;
              frameCountRef.current += 1;
              const faceDetector = faceDetectorRef.current;
              let latestHeadMotion: "Head_Nod" | "Head_Shake" | null = null;
              // Head moves made while a hand is up belong to the sign, not to a Yes or No.
              if (landmarks?.length) headHistoryRef.current = [];

              if (
                faceDetector &&
                (frameCountRef.current === 1 || frameCountRef.current % 2 === 0)
              ) {
                try {
                  const faceRes = withSilencedTfliteInfo(() =>
                    faceDetector.detectForVideo(video, now)
                  );
                  const det = faceRes.detections[0];
                  const box = det?.boundingBox;
                  const face = box
                    ? faceFromBoundingBox(box, video.videoWidth, video.videoHeight)
                    : null;

                  const att = evaluateAttention({
                    face,
                    keypoints: det?.keypoints,
                    neutralYaw: activeCalibration?.neutralYaw,
                    neutralPitch: activeCalibration?.neutralPitch,
                  });
                  const at = attentionTimingRef.current;
                  if (att.attentive) {
                    at.lastAttentiveAt = now;
                    if (at.firstAttentiveAt === 0) at.firstAttentiveAt = now;
                    if (
                      !at.locked &&
                      now - at.firstAttentiveAt >= ATTENTION_REGAIN_MS
                    ) {
                      at.locked = true;
                      at.reason = "looking";
                      setAttentionLocked(true);
                      setAttentionReason("looking");
                    }
                  } else {
                    at.firstAttentiveAt = 0;
                    if (
                      at.locked &&
                      now - at.lastAttentiveAt >= ATTENTION_LOST_MS
                    ) {
                      at.locked = false;
                      at.reason = att.reason;
                      setAttentionLocked(false);
                      setAttentionReason(att.reason);
                    } else if (!at.locked && at.reason !== att.reason) {
                      at.reason = att.reason;
                      setAttentionReason(att.reason);
                    }
                  }

                  // Only frames where the eyes, nose and mouth were found (the fallbacks report yaw 1 or pitch 1).
                  if (
                    face &&
                    (det?.keypoints?.length ?? 0) >= 4 &&
                    Math.abs(att.yaw) < 1 &&
                    att.pitch < 1
                  ) {
                    headHistoryRef.current.push({
                      yaw: att.yaw,
                      pitch: att.pitch,
                      t: now,
                    });
                    headHistoryRef.current = headHistoryRef.current.filter(
                      (p) => now - p.t <= HEAD_WINDOW_MS
                    );
                    latestHeadMotion = detectHeadYesNo(
                      headHistoryRef.current,
                      activeCalibration ?? undefined
                    );
                  } else {
                    headHistoryRef.current = [];
                  }
                } catch {
                  // ignore occasional face detector frame glitch
                }
              }

              const gateBlocks =
                attentionGateOnRef.current &&
                Boolean(faceDetector) &&
                !attentionTimingRef.current.locked;

              if (gateBlocks) {
                gestureWindowRef.current = [];
                wristHistoryRef.current = [];
                headHistoryRef.current = [];
                hs.gesture = null;
                hs.lastSeenAt = 0;
                setLiveGesture(null);
                setGestureScore(0);
                setHoldProgress(0);
              } else {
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
                  SHORTCUTS_ENABLED &&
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
                      hs.lastSeenAt = 0;
                      wristHistoryRef.current = [];
                      gestureWindowRef.current = [];
                      setHoldProgress(0);
                      setLiveGesture("Open_Palm");
                      setGestureScore(Math.round((topGesture?.score ?? 0) * 100));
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

                if (
                  latestHeadMotion &&
                  (SHORTCUTS_ENABLED || !landmarks?.length) &&
                  !recordingRef.current &&
                  now - hs.lastFiredAt >= COOLDOWN_MS
                ) {
                  hs.lastFiredAt = now;
                  hs.gesture = null;
                  hs.lastSeenAt = 0;
                  headHistoryRef.current = [];
                  gestureWindowRef.current = [];
                  setHoldProgress(0);
                  setLiveGesture(latestHeadMotion);
                  setGestureScore(Math.round((topGesture?.score ?? 0) * 100));
                  const meaning =
                    customSignsRef.current[latestHeadMotion] ||
                    GESTURE_META[latestHeadMotion].shortLabel;
                  // Same overlay and 2.4 s as a trained sign.
                  const seenId = Date.now();
                  setSignSeen({
                    label: meaning,
                    detail: latestHeadMotion === "Head_Nod" ? "Head nod" : "Head shake",
                    // A head move has no match percent: the ring shows a dash.
                    percent: -1,
                    id: seenId,
                  });
                  setTimeout(
                    () => setSignSeen((s) => (s?.id === seenId ? null : s)),
                    2400
                  );
                  setRelayedToast({
                    label: CLEAN_LABELS[latestHeadMotion],
                    id: Date.now(),
                  });
                  onSignTriggerRef.current({
                    gesture: latestHeadMotion,
                    meaning,
                    confidence: 0.92,
                    source: "camera",
                    timestamp: new Date().toISOString(),
                  });
                }

                gestureWindowRef.current.push(detected);
                if (gestureWindowRef.current.length > GESTURE_WINDOW_SIZE) {
                  gestureWindowRef.current = gestureWindowRef.current.slice(
                    -GESTURE_WINDOW_SIZE
                  );
                }
                const stableDetected = smoothGestureWindow(
                  gestureWindowRef.current,
                  0.6
                );

                if (wavedNow) {
                  hs.gesture = null;
                  hs.lastSeenAt = 0;
                  setHoldProgress(0);
                } else if (stableDetected) {
                  setLiveGesture(stableDetected);
                  setGestureScore(Math.round((topGesture?.score ?? 0) * 100));
                  if (now - hs.lastFiredAt < COOLDOWN_MS) {
                    setHoldProgress(0);
                  } else if (hs.gesture === stableDetected) {
                    hs.lastSeenAt = now;
                    const elapsed = now - hs.startedAt;
                    const holdTargetMs =
                      stableDetected === "Closed_Fist" ? 600 : HOLD_DURATION_MS;
                    const pct = Math.min(
                      100,
                      (elapsed / holdTargetMs) * 100
                    );
                    setHoldProgress(pct);

                    if (elapsed >= holdTargetMs) {
                      hs.lastFiredAt = now;
                      hs.gesture = null;
                      hs.lastSeenAt = 0;
                      gestureWindowRef.current = [];
                      setHoldProgress(0);

                      const meaning =
                        customSignsRef.current[stableDetected] ||
                        GESTURE_META[stableDetected].shortLabel;
                      const seenId = Date.now();
                      setSignSeen({
                        label: CLEAN_LABELS[stableDetected],
                        detail: meaning,
                        percent: Math.round((topGesture?.score ?? 0.92) * 100),
                        id: seenId,
                      });
                      setTimeout(
                        () => setSignSeen((s) => (s?.id === seenId ? null : s)),
                        2400
                      );
                      setRelayedToast({
                        label: CLEAN_LABELS[stableDetected],
                        id: Date.now(),
                      });
                      onSignTriggerRef.current({
                        gesture: stableDetected,
                        meaning,
                        confidence: topGesture?.score ?? 0.9,
                        source: "camera",
                        timestamp: new Date().toISOString(),
                      });
                    }
                  } else {
                    hs.gesture = stableDetected;
                    hs.startedAt = now;
                    hs.lastSeenAt = now;
                    setHoldProgress(5);
                  }
                } else if (hs.gesture && now - hs.lastSeenAt <= HOLD_GRACE_MS) {
                  // Keep hold progress intact through brief jitter frames
                } else {
                  hs.gesture = null;
                  hs.lastSeenAt = 0;
                  setLiveGesture(null);
                  setGestureScore(0);
                  setHoldProgress(0);
                }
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

  // The bar shows from 60% (or a recorded take, -1); no sign or a low match shows nothing.
  // Only a sure match (about 80%) is sent.
  const goodEnough = (percent: number) => percent < 0 || percent >= 60;
  const confidence =
    mode === "call" && cameraOn && !setupActive
      ? liveMatch && goodEnough(liveMatch.percent)
        ? {
            label: liveMatch.phrase,
            detail: "Closest phrase",
            percent: liveMatch.percent,
          }
        : signSeen && goodEnough(signSeen.percent)
          ? {
              label: signSeen.label,
              detail: signSeen.detail,
              percent: signSeen.percent,
            }
          : liveGesture && (SHORTCUTS_ENABLED || CALL_HAND_SIGNS.has(liveGesture))
            ? {
                label: CLEAN_LABELS[liveGesture],
                detail: customSigns[liveGesture] || "Recognition confidence",
                percent: gestureScore,
              }
            : null
      : null;
  const ringPercent = confidence && confidence.percent > 0 ? confidence.percent : 0;
  const ringOffset =
    RING_CIRCUMFERENCE - (ringPercent / 100) * RING_CIRCUMFERENCE;

  return (
    <aside className="relative flex h-full min-h-[56vh] flex-col bg-[var(--booth)] text-white lg:min-h-0">
      <div
        className={`flex shrink-0 items-center justify-between gap-2 border-b border-white/10 bg-[var(--booth-lift)] px-4 ${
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
              connected={connected}
              recordingRef={recordingRef}
              onSeen={(label, detail, percent) => {
                if (
                  attentionGateOnRef.current &&
                  faceDetectorRef.current &&
                  !attentionTimingRef.current.locked &&
                  !/\b(saved|take)\b/i.test(detail)
                ) {
                  return;
                }
                const id = Date.now();
                setLiveMatch(null);
                setSignSeen({ label, detail, percent, id });
                // Same 2.4 s as the "Relayed" toast on main.
                setTimeout(() => setSignSeen((s) => (s?.id === id ? null : s)), 2400);
              }}
              onLive={(phrase, percent) => {
                if (
                  attentionGateOnRef.current &&
                  faceDetectorRef.current &&
                  !attentionTimingRef.current.locked
                ) {
                  wasLiveSigningRef.current = false;
                  setLiveMatch(null);
                  return;
                }
                if (phrase && !wasLiveSigningRef.current) {
                  wasLiveSigningRef.current = true;
                  onSigningStartRef.current?.();
                } else if (!phrase) {
                  wasLiveSigningRef.current = false;
                }
                setLiveMatch(phrase ? { phrase, percent } : null);
              }}
              onWord={(word) => {
                if (
                  attentionGateOnRef.current &&
                  faceDetectorRef.current &&
                  !attentionTimingRef.current.locked
                ) {
                  wasLiveSigningRef.current = false;
                  setLiveMatch(null);
                  const id = Date.now();
                  setSignSeen({
                    label: "Paused · Look at camera",
                    detail: `Ignored "${word}" while looking away`,
                    percent: 0,
                    id,
                  });
                  setTimeout(() => setSignSeen((s) => (s?.id === id ? null : s)), 2400);
                  return;
                }
                wasLiveSigningRef.current = false;
                // A confident trained sign is spoken at once, like a shortcut gesture.
                setRelayedToast({ label: word, id: Date.now() });
                onSendWhisper(word);
              }}
            />
          )}
          {SHORTCUTS_ENABLED && mode === "call" && !setupActive && (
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

          {mode === "call" && !setupActive && (
            <button
              type="button"
              onClick={() => setAttentionGateOn((v) => !v)}
              className={`inline-flex items-center gap-1 border px-2 py-1 text-xs font-medium transition ${
                attentionGateOn
                  ? "border-[var(--tally)]/60 text-white hover:bg-white/10"
                  : "border-white/20 text-white/50 hover:text-white"
              }`}
              title={
                attentionGateOn
                  ? "Attention gate on — gestures accepted only while looking at camera"
                  : "Attention gate off — click to require eye contact"
              }
            >
              {attentionGateOn ? (
                <>
                  <Eye className="h-3.5 w-3.5 text-[var(--tally)]" strokeWidth={1.9} />
                  Attention
                </>
              ) : (
                <>
                  <EyeOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                  Attention off
                </>
              )}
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

      <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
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
            <p className="mt-1 text-xs text-white/55">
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

        <div className="absolute left-3 top-3 flex flex-col items-start gap-1.5">
          <div className="flex items-center gap-2 rounded-full bg-[var(--booth)]/85 px-3 py-1.5 text-xs font-medium text-white">
            <span
              className={`h-2 w-2 rounded-full ${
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
                          ? "Calibrated · trained signs live"
                          : "Ready · trained signs live"
                        : "Live"}
            </span>
          </div>

          {cameraOn &&
            !setupActive &&
            mode === "call" &&
            attentionGateOn &&
            modelStatus === "ready" && (
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium backdrop-blur-sm ${
                  attentionLocked
                    ? "border border-white/15 bg-[var(--booth)]/85 text-white"
                    : "border border-white/25 bg-black/75 text-white/75"
                }`}
              >
                <ScanFace
                  className={`h-3.5 w-3.5 ${
                    attentionLocked ? "text-[var(--tally)]" : "text-white/50"
                  }`}
                  strokeWidth={1.9}
                />
                <span>
                  {attentionLocked
                    ? "Attention locked"
                    : attentionReason === "no_face"
                      ? "Paused · No face"
                      : attentionReason === "too_far"
                        ? "Paused · Move closer"
                        : attentionReason === "looking_down"
                          ? "Paused · Look up"
                          : "Paused · Look at camera"}
                </span>
              </div>
            )}
        </div>

        <AnimatePresence>
          {relayedToast && (
            <motion.div
              key={relayedToast.id}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              className="absolute right-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 py-1 text-[11px] font-semibold text-white"
            >
              <Check className="h-3 w-3" strokeWidth={2.2} />
              Relayed · {relayedToast.label}
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {confidence && (
            <motion.div
              key="recognition-confidence"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ duration: 0.15 }}
              role="status"
              className="apple-glass-bar absolute inset-x-3 bottom-3 z-20 flex items-center justify-between gap-4 py-2.5 pl-5 pr-3 text-white"
            >
              <div className="min-w-0">
                <p className="font-display truncate text-xl font-semibold tracking-tight sm:text-2xl">
                  {confidence.label}
                </p>
                <p className="truncate text-xs text-white/60">{confidence.detail}</p>
              </div>

              <div
                className="relative flex h-12 w-12 shrink-0 items-center justify-center"
                aria-label={
                  confidence.percent < 0
                    ? confidence.detail
                    : `${confidence.label} ${confidence.percent}% confidence`
                }
              >
                <svg className="h-12 w-12 -rotate-90" viewBox="0 0 36 36" aria-hidden>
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
                    className="transition-[stroke-dashoffset] duration-200"
                  />
                </svg>
                <span className="tabular-nums absolute text-[11px] font-semibold text-white">
                  {confidence.percent < 0 ? "—" : `${confidence.percent}%`}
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
              className="flex min-h-11 items-center gap-1.5 border border-white/15 bg-black/30 p-1 pl-2.5 focus-within:border-white/35"
            >
              <input
                type="text"
                value={whisperText}
                onChange={(e) => setWhisperText(e.target.value)}
                placeholder="Message…"
                className="min-h-11 flex-1 bg-transparent text-base text-white placeholder:text-white/35 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || !whisperText.trim()}
                aria-label="Relay phrase to call"
                className="flex h-11 w-11 shrink-0 items-center justify-center bg-white text-[var(--booth)] transition hover:bg-white/90 disabled:opacity-30"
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
