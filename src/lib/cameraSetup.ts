/**
 * Mirrors CAMERA_SETUP.md — Face ID–style framing before live signs.
 * Frame / distance / height use the face; the final check uses a hand.
 */

export const CAMERA_SETUP_STORAGE_KEY = "unmute.cameraSetup.done.v1";

/** Frames of good signal to fill the ring (~2s at 30fps). */
export const SETUP_HOLD_FRAMES = 60;

/** Let the user read the step before hold progress counts. */
export const SETUP_INTRO_MS = 1600;

/** Show a clear success beat before moving to the next step. */
export const SETUP_SUCCESS_MS = 2000;

export type CameraSetupStepId =
  | "frame"
  | "distance"
  | "height"
  | "light"
  | "background"
  | "check";

export interface CameraSetupStep {
  id: CameraSetupStepId;
  title: string;
  instruction: string;
  hint: string;
}

export const CAMERA_SETUP_STEPS: CameraSetupStep[] = [
  {
    id: "frame",
    title: "Get in frame",
    instruction: "Center your face in the oval — head and shoulders visible.",
    hint: "Look at the camera. The ring tracks your face, not your hand.",
  },
  {
    id: "distance",
    title: "Find the distance",
    instruction: "Sit about an arm’s length away (~40–70 cm).",
    hint: "Move until your face fills the oval comfortably.",
  },
  {
    id: "height",
    title: "Height & angle",
    instruction: "Camera at eye level. Face the lens square-on.",
    hint: "Keep your face centered — not too high or low in the frame.",
  },
  {
    id: "light",
    title: "Light from the front",
    instruction: "Soft light in front of you. No bright window behind you.",
    hint: "Backlight washes out your face and hands.",
  },
  {
    id: "background",
    title: "Plain background",
    instruction: "Use a flat wall or plain plane behind you.",
    hint: "Busy shelves and moving people cause false triggers.",
  },
  {
    id: "check",
    title: "Raise a hand",
    instruction: "Hold one hand up until it locks.",
    hint: "Last check — then Unmute can read your signs.",
  },
];

export const SETUP_SUCCESS_COPY: Record<CameraSetupStepId, string> = {
  frame: "Face locked — nice framing",
  distance: "Distance locked — perfect",
  height: "Angle looks good",
  light: "Lighting looks good",
  background: "Background looks clear",
  check: "Hand locked — you’re ready",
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

/** Ideal face height in frame ≈ head-and-shoulders distance. */
function faceDistanceQuality(face: FaceMetrics): number {
  const ideal = 0.28;
  return Math.max(0, 1 - Math.min(1, Math.abs(face.height - ideal) / 0.18));
}

export function isGoodFaceDistance(face: FaceMetrics): boolean {
  return face.height >= 0.16 && face.height <= 0.42;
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
  scene?: { light: LightMetrics; background: BackgroundMetrics } | null;
}): SetupFrameEvaluation {
  const { stepId, face = null, landmarks, scene } = params;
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
    case "frame": {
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
      return good("Face in frame — hold still", 0.85);
    }
    case "distance": {
      if (!face) return searching("Looking for your face to measure distance…");
      const q = faceDistanceQuality(face);
      if (face.height > 0.42) return adjust("Too close — scoot back", q);
      if (face.height < 0.16) return adjust("Too far — move closer", q);
      if (isGoodFaceDistance(face)) {
        return good("Distance looks good — hold", Math.max(0.8, q));
      }
      return adjust("Keep adjusting until the ring fills", q);
    }
    case "height": {
      if (!face) return searching("Looking for your face…");
      if (face.centerY > 0.62)
        return adjust("Raise the camera toward eye level", 0.35);
      if (face.centerY < 0.18)
        return adjust("Lower the camera a touch", 0.35);
      if (Math.abs(face.centerX - 0.5) > 0.18)
        return adjust("Face the lens square-on — center yourself", 0.45);
      return good("Height & angle look good — hold", 0.9);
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
    case "background": {
      if (!background) return searching("Checking background…");
      if (background.busy)
        return adjust(
          "Background is busy — face a plain wall",
          Math.max(0.1, 1 - background.edgeVariance / 5000)
        );
      return good("Background looks plain — hold", 0.92);
    }
    case "check": {
      if (!hand) return searching("Raise one hand and hold…");
      const inGuide =
        hand.centerX > 0.15 &&
        hand.centerX < 0.85 &&
        hand.centerY > 0.1 &&
        hand.centerY < 0.9;
      if (!inGuide || hand.span < 0.1)
        return adjust("Hold your hand steady in view", 0.35);
      return good("Hand locked — finishing…", 1);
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
