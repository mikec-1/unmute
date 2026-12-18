/**
 * Mirrors CAMERA_SETUP.md — Face ID–style setup for Unmute.
 * Scene lock (face) → light → hand zone → try a real sign.
 */

export const CAMERA_SETUP_STORAGE_KEY = "unmute.cameraSetup.done.v2";
export const CALIBRATION_PROFILE_KEY = "unmute.cameraCalibration.v1";

export interface CameraCalibrationProfile {
  faceCenterX: number;
  faceCenterY: number;
  faceHeight: number;
  neutralYaw?: number;
  neutralPitch?: number;
  /** How much yaw and pitch jitter while holding still: sets how big a nod or shake must be. */
  yawNoise?: number;
  pitchNoise?: number;
  handBox: { x0: number; x1: number; y0: number; y1: number };
  handSpan: number;
  lightMean: number;
  lightCornerBias: number;
  adaptedConfidence: number;
  calibratedAt: string;
}

/** Frames of good signal to fill the ring (~2s at 30fps). */
export const SETUP_HOLD_FRAMES = 60;

/** Let the user read the step before hold progress counts. */
export const SETUP_INTRO_MS = 1600;

/** Show a clear success beat before moving to the next step. */
export const SETUP_SUCCESS_MS = 2000;

export type CameraSetupStepId = "position" | "light" | "hand" | "try_sign";

export type SetupTrack = "face" | "hand" | "scene";

export interface CameraSetupStep {
  id: CameraSetupStepId;
  title: string;
  instruction: string;
  hint: string;
  track: SetupTrack;
}

export const CAMERA_SETUP_STEPS: CameraSetupStep[] = [
  {
    id: "position",
    title: "Position",
    instruction: "Center your face in the oval at arm’s length.",
    hint: "Head and shoulders visible. Camera near eye level, face the lens.",
    track: "face",
  },
  {
    id: "light",
    title: "Light",
    instruction: "Soft light in front of you — no bright window behind.",
    hint: "Backlight washes out your face and hands.",
    track: "scene",
  },
  {
    id: "hand",
    title: "Hand",
    instruction: "Raise your signing hand into the target zone.",
    hint: "Keep it large and steady in the box — this is where Unmute reads signs.",
    track: "hand",
  },
  {
    id: "try_sign",
    title: "Try a sign",
    instruction: "Hold a thumbs-up (Yes) in the zone until it locks.",
    hint: "Same hold you’ll use live — then you’re ready to steer the call.",
    track: "hand",
  },
];

export const SETUP_SUCCESS_COPY: Record<CameraSetupStepId, string> = {
  position: "Position locked — you’re framed",
  light: "Lighting looks good",
  hand: "Hand zone locked",
  try_sign: "Sign locked — you’re ready",
};

export interface FaceMetrics {
  centerX: number;
  centerY: number;
  width: number;
  height: number;
}

export interface HandMetrics {
  span: number;
  centerX: number;
  centerY: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface LightMetrics {
  mean: number;
  cornerBias: number;
  risky: boolean;
}

export interface BackgroundMetrics {
  edgeVariance: number;
  busy: boolean;
}

export type SetupTone = "searching" | "adjust" | "good";

export interface SetupFrameEvaluation {
  ok: boolean;
  tone: SetupTone;
  coaching: string;
  quality: number;
  face: FaceMetrics | null;
  hand: HandMetrics | null;
  light: LightMetrics | null;
  background: BackgroundMetrics | null;
}

/** Guide region for face (normalized). */
const FACE_GUIDE = {
  x0: 0.28,
  x1: 0.72,
  y0: 0.12,
  y1: 0.72,
};

/** Signing hand target — mid/chest area of the mirrored frame. */
export const HAND_ZONE = {
  x0: 0.28,
  x1: 0.72,
  y0: 0.28,
  y1: 0.78,
};

export function faceFromBoundingBox(
  box: { originX: number; originY: number; width: number; height: number },
  frameW: number,
  frameH: number
): FaceMetrics | null {
  if (!frameW || !frameH || box.width <= 0 || box.height <= 0) return null;
  return {
    centerX: (box.originX + box.width / 2) / frameW,
    centerY: (box.originY + box.height / 2) / frameH,
    width: box.width / frameW,
    height: box.height / frameH,
  };
}

export function handMetrics(
  landmarks: Array<{ x: number; y: number }>
): HandMetrics {
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  let sx = 0;
  let sy = 0;
  for (const p of landmarks) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
    sx += p.x;
    sy += p.y;
  }
  const n = landmarks.length || 1;
  const w = Math.max(0, maxX - minX);
  const h = Math.max(0, maxY - minY);
  return {
    span: Math.max(w, h),
    centerX: sx / n,
    centerY: sy / n,
    minX,
    maxX,
    minY,
    maxY,
  };
}

function faceInGuide(face: FaceMetrics): boolean {
  return (
    face.centerX >= FACE_GUIDE.x0 &&
    face.centerX <= FACE_GUIDE.x1 &&
    face.centerY >= FACE_GUIDE.y0 &&
    face.centerY <= FACE_GUIDE.y1
  );
}

export function isGoodFaceDistance(face: FaceMetrics): boolean {
  return face.height >= 0.16 && face.height <= 0.42;
}

function faceDistanceQuality(face: FaceMetrics): number {
  const ideal = 0.28;
  return Math.max(0, 1 - Math.min(1, Math.abs(face.height - ideal) / 0.18));
}

function handInZone(hand: HandMetrics): boolean {
  return (
    hand.centerX >= HAND_ZONE.x0 &&
    hand.centerX <= HAND_ZONE.x1 &&
    hand.centerY >= HAND_ZONE.y0 &&
    hand.centerY <= HAND_ZONE.y1
  );
}

export function isGoodHandSpan(hand: HandMetrics): boolean {
  return hand.span >= 0.12 && hand.span <= 0.55;
}

export function sampleScene(
  video: HTMLVideoElement
): { light: LightMetrics; background: BackgroundMetrics } | null {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) return null;
  const canvas = document.createElement("canvas");
  const sw = 64;
  const sh = 48;
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, sw, sh);
  let data: ImageData;
  try {
    data = ctx.getImageData(0, 0, sw, sh);
  } catch {
    return null;
  }
  const lumAt = (x: number, y: number) => {
    const i = (y * sw + x) * 4;
    return (
      0.2126 * data.data[i] +
      0.7152 * data.data[i + 1] +
      0.0722 * data.data[i + 2]
    );
  };
  const regionMean = (x0: number, y0: number, x1: number, y1: number) => {
    let sum = 0;
    let n = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        sum += lumAt(x, y);
        n++;
      }
    }
    return n ? sum / n : 0;
  };
  const center = regionMean(
    Math.floor(sw * 0.3),
    Math.floor(sh * 0.25),
    Math.floor(sw * 0.7),
    Math.floor(sh * 0.75)
  );
  const corners =
    (regionMean(0, 0, 12, 10) +
      regionMean(sw - 12, 0, sw, 10) +
      regionMean(0, sh - 10, 12, sh) +
      regionMean(sw - 12, sh - 10, sw, sh)) /
    4;
  const cornerBias = corners - center;
  const light: LightMetrics = {
    mean: center,
    cornerBias,
    risky: cornerBias > 35 || center < 45,
  };

  const edgeSamples: number[] = [];
  for (let x = 0; x < sw; x += 2) {
    edgeSamples.push(lumAt(x, 2), lumAt(x, sh - 3));
  }
  for (let y = 0; y < sh; y += 2) {
    edgeSamples.push(lumAt(2, y), lumAt(sw - 3, y));
  }
  const mean =
    edgeSamples.reduce((a, b) => a + b, 0) / (edgeSamples.length || 1);
  const variance =
    edgeSamples.reduce((a, b) => a + (b - mean) ** 2, 0) /
    (edgeSamples.length || 1);
  const background: BackgroundMetrics = {
    edgeVariance: variance,
    busy: variance > 2200,
  };

  return { light, background };
}

export function evaluateSetupFrame(params: {
  stepId: CameraSetupStepId;
  face?: FaceMetrics | null;
  landmarks?: Array<{ x: number; y: number }> | null;
  /** Mapped gesture key when available (for try_sign). */
  gesture?: string | null;
  scene?: { light: LightMetrics; background: BackgroundMetrics } | null;
}): SetupFrameEvaluation {
  const { stepId, face = null, landmarks, gesture = null, scene } = params;
  const hand = landmarks?.length ? handMetrics(landmarks) : null;
  const light = scene?.light ?? null;
  const background = scene?.background ?? null;

  const base = { face, hand, light, background };

  const searching = (
    coaching: string,
    quality = 0
  ): SetupFrameEvaluation => ({
    ok: false,
    tone: "searching",
    coaching,
    quality,
    ...base,
  });

  const adjust = (
    coaching: string,
    quality: number
  ): SetupFrameEvaluation => ({
    ok: false,
    tone: "adjust",
    coaching,
    quality,
    ...base,
  });

  const good = (
    coaching: string,
    quality: number
  ): SetupFrameEvaluation => ({
    ok: true,
    tone: "good",
    coaching,
    quality,
    ...base,
  });

  switch (stepId) {
    case "position": {
      if (!face) return searching("Look at the camera — finding your face…");
      if (!faceInGuide(face)) {
        if (face.centerX < FACE_GUIDE.x0)
          return adjust("Move right to center your face", 0.3);
        if (face.centerX > FACE_GUIDE.x1)
          return adjust("Move left to center your face", 0.3);
        if (face.centerY < FACE_GUIDE.y0)
          return adjust("Lower the camera a little", 0.35);
        if (face.centerY > FACE_GUIDE.y1)
          return adjust("Raise the camera or sit taller", 0.35);
        return adjust("Center your face in the oval", 0.4);
      }
      if (face.centerY > 0.62)
        return adjust("Raise the camera toward eye level", 0.45);
      if (face.centerY < 0.18)
        return adjust("Lower the camera a touch", 0.45);
      if (Math.abs(face.centerX - 0.5) > 0.18)
        return adjust("Face the lens square-on", 0.5);
      const q = faceDistanceQuality(face);
      if (face.height > 0.42) return adjust("Too close — scoot back", q);
      if (face.height < 0.16) return adjust("Too far — move closer", q);
      if (!isGoodFaceDistance(face))
        return adjust("Adjust distance until the ring fills", q);
      return good("Position looks good — hold still", Math.max(0.8, q));
    }
    case "light": {
      if (!light) return searching("Checking light…");
      if (light.mean < 45)
        return adjust("Too dark — add soft light in front", light.mean / 120);
      if (light.cornerBias > 35)
        return adjust(
          "Bright light behind you — turn so light is in front",
          Math.max(0.15, 1 - light.cornerBias / 80)
        );
      if (light.mean > 210)
        return adjust("Too bright — soften the front light", 0.5);
      return good(
        "Front light looks good — hold",
        Math.min(1, 0.55 + light.mean / 255)
      );
    }
    case "hand": {
      if (!hand) return searching("Raise your signing hand into the box…");
      if (!handInZone(hand)) {
        if (hand.centerY > HAND_ZONE.y1)
          return adjust("Raise your hand into the target", 0.3);
        if (hand.centerY < HAND_ZONE.y0)
          return adjust("Lower your hand into the target", 0.3);
        if (hand.centerX < HAND_ZONE.x0)
          return adjust("Move your hand right into the box", 0.35);
        if (hand.centerX > HAND_ZONE.x1)
          return adjust("Move your hand left into the box", 0.35);
        return adjust("Bring your hand into the target zone", 0.35);
      }
      if (hand.span < 0.12) return adjust("Move your hand a bit closer", 0.4);
      if (hand.span > 0.55) return adjust("Hand too close — ease back", 0.45);
      if (!isGoodHandSpan(hand))
        return adjust("Hold your hand steady in the zone", 0.5);
      return good("Hand in zone — hold still", 0.95);
    }
    case "try_sign": {
      if (!hand) return searching("Show a thumbs-up in the zone…");
      if (!handInZone(hand) || hand.span < 0.1)
        return adjust("Keep your hand in the target zone", 0.35);
      if (gesture !== "Thumb_Up")
        return adjust("Hold a thumbs-up (Yes) until it locks", 0.55);
      return good("Yes locked — nice", 1);
    }
    default:
      return searching("Follow the guide…");
  }
}

export function readCameraSetupDone(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(CAMERA_SETUP_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeCameraSetupDone(done: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (done) {
      window.localStorage.setItem(CAMERA_SETUP_STORAGE_KEY, "1");
    } else {
      window.localStorage.removeItem(CAMERA_SETUP_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function computeAdaptedConfidence(light: LightMetrics | null): number {
  if (!light) return 0.48;
  if (light.mean < 65 || light.cornerBias > 30) return 0.42;
  if (light.mean > 130 && light.cornerBias < 20) return 0.55;
  return 0.48;
}

export function isHandInCalibratedBox(
  hand: HandMetrics,
  profile: CameraCalibrationProfile
): boolean {
  return (
    hand.centerX >= profile.handBox.x0 &&
    hand.centerX <= profile.handBox.x1 &&
    hand.centerY >= profile.handBox.y0 &&
    hand.centerY <= profile.handBox.y1
  );
}

export function readCalibrationProfile(): CameraCalibrationProfile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CALIBRATION_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CameraCalibrationProfile>;
    if (
      typeof parsed.faceHeight !== "number" ||
      !parsed.handBox ||
      typeof parsed.adaptedConfidence !== "number"
    ) {
      return null;
    }
    return parsed as CameraCalibrationProfile;
  } catch {
    return null;
  }
}

export function writeCalibrationProfile(
  profile: CameraCalibrationProfile | null
): void {
  if (typeof window === "undefined") return;
  try {
    if (!profile) {
      window.localStorage.removeItem(CALIBRATION_PROFILE_KEY);
      return;
    }
    window.localStorage.setItem(CALIBRATION_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage errors
  }
}
