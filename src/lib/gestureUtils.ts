// deslop-ignore-file 15 — these emoji are the gesture glyphs
import type { GestureKey } from "./types";

export interface LandmarkPoint {
  x: number;
  y: number;
  z?: number;
}

export const GESTURE_META: Record<
  GestureKey,
  { emoji: string; shortLabel: string }
> = {
  Thumb_Up: { emoji: "👍", shortLabel: "Yes" },
  Thumb_Down: { emoji: "👎", shortLabel: "No" },
  Open_Palm: { emoji: "👋", shortLabel: "Wave" },
  Closed_Fist: { emoji: "✊", shortLabel: "Wait" },
  Pointing_Up: { emoji: "☝️", shortLabel: "1" },
  Victory: { emoji: "✌️", shortLabel: "Thanks" },
  ILoveYou: { emoji: "🤟", shortLabel: "Bye" },
  Fingers_1: { emoji: "1️⃣", shortLabel: "1" },
  Fingers_2: { emoji: "2️⃣", shortLabel: "2" },
  Fingers_3: { emoji: "3️⃣", shortLabel: "3" },
  Fingers_4: { emoji: "4️⃣", shortLabel: "4" },
  Fingers_5: { emoji: "5️⃣", shortLabel: "5" },
  Head_Nod: { emoji: "🙂‍↕️", shortLabel: "Nod Yes" },
  Head_Shake: { emoji: "🙂‍↔️", shortLabel: "Shake No" },
};

/**
 * Counts extended fingers (1..5) from MediaPipe's 21 hand landmarks.
 * Uses wrist-to-tip vs wrist-to-PIP distance for index..pinky, and thumb tip distance from pinky MCP.
 */
export function countExtendedFingers(
  landmarks: LandmarkPoint[],
  handedness: "Left" | "Right" = "Right"
): number {
  if (!landmarks || landmarks.length < 21) return 0;

  const wrist = landmarks[0];
  let count = 0;

  // Thumb: compare tip (4) vs IP (3) horizontal offset relative to pinky MCP (17)
  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const pinkyMcp = landmarks[17];
  const distTipToPinky = Math.hypot(thumbTip.x - pinkyMcp.x, thumbTip.y - pinkyMcp.y);
  const distIpToPinky = Math.hypot(thumbIp.x - pinkyMcp.x, thumbIp.y - pinkyMcp.y);
  const thumbExtended =
    handedness === "Right"
      ? distTipToPinky > distIpToPinky * 1.15
      : distTipToPinky > distIpToPinky * 1.15;
  if (thumbExtended) count += 1;

  // Index (8 vs 6), Middle (12 vs 10), Ring (16 vs 14), Pinky (20 vs 18)
  const fingerPairs: [number, number][] = [
    [8, 6],
    [12, 10],
    [16, 14],
    [20, 18],
  ];

  for (const [tipIdx, pipIdx] of fingerPairs) {
    const tip = landmarks[tipIdx];
    const pip = landmarks[pipIdx];
    const tipDist = Math.hypot(tip.x - wrist.x, tip.y - wrist.y);
    const pipDist = Math.hypot(pip.x - wrist.x, pip.y - wrist.y);
    if (tipDist > pipDist * 1.12) {
      count += 1;
    }
  }

  return Math.min(5, Math.max(0, count));
}

export function mapMediaPipeToGestureKey(
  categoryName: string | undefined,
  landmarks: LandmarkPoint[] | undefined,
  handedness: "Left" | "Right" = "Right"
): GestureKey | null {
  // A flat hand is both MediaPipe "Open_Palm" and five extended fingers.
  // That used to mean "wait" and "5 PM" at once. Fist is wait. Open palm is 5.
  if (categoryName === "Closed_Fist") return "Closed_Fist";
  if (categoryName === "Open_Palm") return "Fingers_5";

  if (
    categoryName === "Thumb_Up" ||
    categoryName === "Thumb_Down" ||
    categoryName === "ILoveYou"
  ) {
    return categoryName;
  }

  if (landmarks && landmarks.length >= 21) {
    const fingers = countExtendedFingers(landmarks, handedness);
    if (fingers === 1 && categoryName === "Pointing_Up") return "Fingers_1";
    // Two raised fingers are always "2". They used to flip between "2" and Victory ("Thanks").
    if (fingers === 1) return "Fingers_1";
    if (fingers === 2) return "Fingers_2";
    if (fingers === 3) return "Fingers_3";
    if (fingers === 4) return "Fingers_4";
    if (fingers === 5) return "Fingers_5";
  }

  if (categoryName === "Victory") return "Fingers_2";
  if (categoryName === "Pointing_Up") return categoryName;

  return null;
}

function countReversals(values: number[], minStep: number): number {
  let reversals = 0;
  let prevVal = values[0];
  let lastDir = 0;
  for (let i = 1; i < values.length; i++) {
    const delta = values[i] - prevVal;
    if (Math.abs(delta) < minStep) continue;
    const dir = delta > 0 ? 1 : -1;
    if (lastDir !== 0 && dir !== lastDir) {
      reversals += 1;
    }
    lastDir = dir;
    prevVal = values[i];
  }
  return reversals;
}

export function detectHeadMotion(
  headHistory: Array<{ x: number; y: number; t: number }>,
  faceHeight = 0.25
): "Head_Nod" | "Head_Shake" | null {
  if (headHistory.length < 8) return null;
  const latest = headHistory[headHistory.length - 1];
  const recent = headHistory.filter((p) => p.t >= latest.t - 950);
  if (recent.length < 8) return null;

  const xs = recent.map((p) => p.x);
  const ys = recent.map((p) => p.y);
  const scale = Math.max(0.14, Math.min(0.45, faceHeight));
  const normDx = (Math.max(...xs) - Math.min(...xs)) / scale;
  const normDy = (Math.max(...ys) - Math.min(...ys)) / scale;

  const minStep = 0.02 * scale;
  const reversalsX = countReversals(xs, minStep);
  const reversalsY = countReversals(ys, minStep);

  if (normDy >= 0.14 && normDy > normDx * 1.4 && reversalsY >= 1) {
    return "Head_Nod";
  }
  if (normDx >= 0.17 && normDx > normDy * 1.4 && reversalsX >= 1) {
    return "Head_Shake";
  }
  return null;
}

export function detectWaveMotion(
  wristHistory: Array<{ x: number; y: number; t: number }>,
  handSpan = 0.2
): boolean {
  if (wristHistory.length < 6) return false;
  const latest = wristHistory[wristHistory.length - 1];
  const recent = wristHistory.filter((p) => p.t >= latest.t - 700);
  if (recent.length < 6) return false;

  const xs = recent.map((p) => p.x);
  const scale = Math.max(0.12, Math.min(0.5, handSpan));
  const normDx = (Math.max(...xs) - Math.min(...xs)) / scale;
  const reversalsX = countReversals(xs, 0.014);

  return normDx >= 0.34 && reversalsX >= 1;
}
