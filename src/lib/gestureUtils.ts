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
  Thumb_Up: { emoji: "👍", shortLabel: "Confirm" },
  Thumb_Down: { emoji: "👎", shortLabel: "Decline" },
  Open_Palm: { emoji: "✋", shortLabel: "5" },
  Closed_Fist: { emoji: "✊", shortLabel: "Wait" },
  Pointing_Up: { emoji: "☝️", shortLabel: "Opt 1" },
  Victory: { emoji: "✌️", shortLabel: "ÖGK / Ask" },
  ILoveYou: { emoji: "🤟", shortLabel: "Thanks" },
  Fingers_1: { emoji: "1️⃣", shortLabel: "1 PM" },
  Fingers_2: { emoji: "2️⃣", shortLabel: "2 PM" },
  Fingers_3: { emoji: "3️⃣", shortLabel: "3 PM" },
  Fingers_4: { emoji: "4️⃣", shortLabel: "4 PM" },
  Fingers_5: { emoji: "5️⃣", shortLabel: "5 PM" },
  Head_Nod: { emoji: "🙂‍↕️", shortLabel: "Nod yes" },
  Head_Shake: { emoji: "🙂‍↔️", shortLabel: "Shake no" },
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
    if (fingers === 2 && categoryName === "Victory") return "Victory";
    if (fingers === 1) return "Fingers_1";
    if (fingers === 2) return "Fingers_2";
    if (fingers === 3) return "Fingers_3";
    if (fingers === 4) return "Fingers_4";
    if (fingers === 5) return "Fingers_5";
  }

  if (categoryName === "Pointing_Up" || categoryName === "Victory") {
    return categoryName;
  }

  return null;
}

export function detectHeadMotion(
  noseHistory: Array<{ x: number; y: number; t: number }>
): "Head_Nod" | "Head_Shake" | null {
  if (noseHistory.length < 8) return null;
  const recent = noseHistory.slice(-12);
  const xs = recent.map((p) => p.x);
  const ys = recent.map((p) => p.y);
  const dx = Math.max(...xs) - Math.min(...xs);
  const dy = Math.max(...ys) - Math.min(...ys);

  if (dy > 0.045 && dy > dx * 1.6) return "Head_Nod";
  if (dx > 0.055 && dx > dy * 1.6) return "Head_Shake";
  return null;
}
