/**
 * Mirrors CAMERA_SETUP.md — Face ID–style framing before live signs.
 * All checks are meant to run every video frame for live coaching.
 */

export const CAMERA_SETUP_STORAGE_KEY = "unmute.cameraSetup.done.v1";

/** Frames of good signal required before auto-advancing (~0.9s at 30fps). */
export const SETUP_HOLD_FRAMES = 28;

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
  /** Fallback when live coaching has not started yet */
  instruction: string;
  hint: string;
}

export const CAMERA_SETUP_STEPS: CameraSetupStep[] = [
  {
    id: "frame",
    title: "Get in frame",
    instruction: "Fit your head, shoulders, and both hands inside the guide.",
    hint: "Raise a hand so Unmute can see you — nothing cut off at the edges.",
  },
  {
    id: "distance",
    title: "Find the distance",
    instruction: "Sit about an arm’s length from the camera (~40–70 cm).",
    hint: "Move until the ring fills — not too close, not too far.",
  },
  {
    id: "height",
    title: "Height & angle",
    instruction: "Camera at eye / upper-chest level. Face the lens square-on.",
    hint: "Keep your hand in the middle of the guide, not the bottom edge.",
  },
  {
    id: "light",
    title: "Light from the front",
    instruction: "Soft light in front of you. No bright window behind you.",
    hint: "Watch the live meter — backlight washes out hands.",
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
    instruction: "Hold one hand up in the guide until it locks.",
    hint: "When the ring completes, Unmute can read your signs.",
  },
];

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
  /** 0–1 quality for the current step (drives ring color / scale) */
  quality: number;
  hand: HandMetrics | null;
  light: LightMetrics | null;
  background: BackgroundMetrics | null;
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

export function handSpanRatio(
  landmarks: Array<{ x: number; y: number }>
): number {
  return handMetrics(landmarks).span;
}

export function isGoodHandDistance(span: number): boolean {
  return span >= 0.14 && span <= 0.42;
}

export function isHandTooClose(span: number): boolean {
  return span > 0.42;
}

export function isHandTooFar(span: number): boolean {
  return span > 0 && span < 0.14;
}

/** Guide region in mirrored video coords (x grows left→right in landmark space). */
const GUIDE = {
  x0: 0.22,
  x1: 0.78,
  y0: 0.08,
  y1: 0.88,
};

function handInGuide(hand: HandMetrics): boolean {
  return (
    hand.minX >= GUIDE.x0 - 0.04 &&
    hand.maxX <= GUIDE.x1 + 0.04 &&
    hand.minY >= GUIDE.y0 - 0.04 &&
    hand.maxY <= GUIDE.y1 + 0.06
  );
}

function distanceQuality(span: number): number {
  if (span <= 0) return 0;
  const ideal = 0.26;
  const score = 1 - Math.min(1, Math.abs(span - ideal) / 0.2);
  return Math.max(0, score);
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

  // Edge strip variance ≈ cluttered background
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

/** @deprecated use sampleScene */
export function sampleBacklightRisk(video: HTMLVideoElement): LightMetrics | null {
  return sampleScene(video)?.light ?? null;
}

export function evaluateSetupFrame(params: {
  stepId: CameraSetupStepId;
  landmarks?: Array<{ x: number; y: number }> | null;
  scene?: { light: LightMetrics; background: BackgroundMetrics } | null;
}): SetupFrameEvaluation {
  const { stepId, landmarks, scene } = params;
  const hand = landmarks?.length ? handMetrics(landmarks) : null;
  const light = scene?.light ?? null;
  const background = scene?.background ?? null;

  const searching = (
    coaching: string,
    quality = 0
  ): SetupFrameEvaluation => ({
    ok: false,
    tone: "searching",
    coaching,
    quality,
    hand,
    light,
    background,
  });

  const adjust = (
    coaching: string,
    quality: number
  ): SetupFrameEvaluation => ({
    ok: false,
    tone: "adjust",
    coaching,
    quality,
    hand,
    light,
    background,
  });

  const good = (
    coaching: string,
    quality: number
  ): SetupFrameEvaluation => ({
    ok: true,
    tone: "good",
    coaching,
    quality,
    hand,
    light,
    background,
  });

  switch (stepId) {
    case "frame": {
      if (!hand) return searching("Raise a hand inside the outline…");
      if (!handInGuide(hand)) {
        const left = hand.centerX < GUIDE.x0;
        const right = hand.centerX > GUIDE.x1;
        const high = hand.centerY < GUIDE.y0;
        const low = hand.centerY > GUIDE.y1;
        if (left) return adjust("Move right into the guide", 0.25);
        if (right) return adjust("Move left into the guide", 0.25);
        if (high) return adjust("Lower your hand a little", 0.3);
        if (low) return adjust("Raise your hand into the guide", 0.3);
        return adjust("Bring hands fully inside the outline", 0.35);
      }
      if (hand.span < 0.08) {
        return adjust("Come closer so shoulders and hands fit", 0.4);
      }
      return good("In frame — hold still", Math.min(1, 0.55 + hand.span));
    }
    case "distance": {
      if (!hand) return searching("Show a hand so we can measure distance…");
      const q = distanceQuality(hand.span);
      if (isHandTooClose(hand.span)) {
        return adjust("Too close — scoot back", q);
      }
      if (isHandTooFar(hand.span)) {
        return adjust("Too far — move closer", q);
      }
      if (isGoodHandDistance(hand.span)) {
        return good("Distance locked — hold", Math.max(0.75, q));
      }
      return adjust("Keep adjusting until the ring fills", q);
    }
    case "height": {
      if (!hand) return searching("Hold a hand at chest height…");
      // Mid-guide Y ≈ eye/chest framing for laptop cams
      if (hand.centerY > 0.72) {
        return adjust("Raise the camera or sit taller", 0.3);
      }
      if (hand.centerY < 0.18) {
        return adjust("Lower the camera a touch", 0.35);
      }
      if (Math.abs(hand.centerX - 0.5) > 0.22) {
        return adjust("Center yourself — face the lens square-on", 0.45);
      }
      return good("Height & angle look good — hold", 0.9);
    }
    case "light": {
      if (!light) return searching("Checking light…");
      if (light.mean < 45) {
        return adjust("Too dark — add soft light in front", light.mean / 120);
      }
      if (light.cornerBias > 35) {
        return adjust(
          "Bright light behind you — turn so light is in front",
          Math.max(0.15, 1 - light.cornerBias / 80)
        );
      }
      if (light.mean > 210) {
        return adjust("Too bright — soften the front light", 0.5);
      }
      return good(
        "Front light looks good — hold",
        Math.min(1, 0.55 + light.mean / 255)
      );
    }
    case "background": {
      if (!background) return searching("Checking background…");
      if (background.busy) {
        return adjust(
          "Background is busy — face a plain wall",
          Math.max(0.1, 1 - background.edgeVariance / 5000)
        );
      }
      return good("Background looks plain — hold", 0.92);
    }
    case "check": {
      if (!hand) return searching("Raise one hand and hold…");
      if (!handInGuide(hand) || hand.span < 0.1) {
        return adjust("Hold your hand steady inside the guide", 0.35);
      }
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
