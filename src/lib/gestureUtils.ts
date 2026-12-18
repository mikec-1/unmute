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
  _handedness: "Left" | "Right" = "Right"
): number {
  if (!landmarks || landmarks.length < 21) return 0;

  const wrist = landmarks[0];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const palmWidth =
    Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y) || 1e-6;
  let count = 0;

  // Thumb: require extension away from both pinky MCP (4 vs 3) and index MCP (palmWidth)
  // so a tucked thumb during a 3-finger sign doesn't flicker as a 4th finger.
  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const distTipToPinky = Math.hypot(
    thumbTip.x - pinkyMcp.x,
    thumbTip.y - pinkyMcp.y
  );
  const distIpToPinky = Math.hypot(
    thumbIp.x - pinkyMcp.x,
    thumbIp.y - pinkyMcp.y
  );
  const distTipToIndexMcp = Math.hypot(
    thumbTip.x - indexMcp.x,
    thumbTip.y - indexMcp.y
  );
  if (
    distTipToPinky > distIpToPinky * 1.22 &&
    distTipToIndexMcp > palmWidth * 0.55
  ) {
    count += 1;
  }

  // Index (8,6,5), Middle (12,10,9), Ring (16,14,13), Pinky (20,18,17)
  const fingerTriples: [number, number, number][] = [
    [8, 6, 5],
    [12, 10, 9],
    [16, 14, 13],
    [20, 18, 17],
  ];

  for (const [tipIdx, pipIdx, mcpIdx] of fingerTriples) {
    const tip = landmarks[tipIdx];
    const pip = landmarks[pipIdx];
    const mcp = landmarks[mcpIdx];
    const tipDist = Math.hypot(tip.x - wrist.x, tip.y - wrist.y);
    const pipDist = Math.hypot(pip.x - wrist.x, pip.y - wrist.y);
    const mcpDist = Math.hypot(mcp.x - wrist.x, mcp.y - wrist.y);
    if (tipDist > pipDist * 1.18 && tipDist > mcpDist * 1.35) {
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
  if (categoryName === "Closed_Fist") return "Closed_Fist";
  if (categoryName === "Open_Palm") return "Fingers_5";

  if (categoryName === "Thumb_Up" || categoryName === "Thumb_Down") {
    return categoryName;
  }

  if (landmarks && landmarks.length >= 21) {
    const fingers = countExtendedFingers(landmarks, handedness);
    if (fingers === 1) return "Fingers_1";
    if (fingers === 2) return "Fingers_2";
    if (fingers === 3) return "Fingers_3";
    if (fingers === 4) return "Fingers_4";
    if (fingers === 5) return "Fingers_5";
  }

  if (categoryName === "Pointing_Up") return "Fingers_1";
  if (categoryName === "Victory") return "Fingers_2";

  return null;
}

export function smoothGestureWindow(
  window: Array<GestureKey | null>,
  minRatio = 0.6
): GestureKey | null {
  if (window.length < 4) return null;
  const counts = new Map<GestureKey, number>();
  let bestGesture: GestureKey | null = null;
  let bestCount = 0;

  for (const item of window) {
    if (!item) continue;
    const next = (counts.get(item) ?? 0) + 1;
    counts.set(item, next);
    if (next > bestCount) {
      bestCount = next;
      bestGesture = item;
    }
  }

  if (!bestGesture || bestCount / window.length < minRatio) {
    return null;
  }
  return bestGesture;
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
  faceHeight = 0.25,
  minReversals = 1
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

  if (normDy >= 0.14 && normDy > normDx * 1.4 && reversalsY >= minReversals) {
    return "Head_Nod";
  }
  if (normDx >= 0.17 && normDx > normDy * 1.4 && reversalsX >= minReversals) {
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

export type AttentionReason =
  | "looking"
  | "no_face"
  | "too_far"
  | "turned_away"
  | "looking_down";

export interface AttentionEvaluation {
  attentive: boolean;
  reason: AttentionReason;
  yaw: number;
  pitch: number;
}

export function evaluateAttention(params: {
  face: { centerX: number; centerY: number; height: number } | null;
  keypoints?: Array<{ x: number; y: number }> | null;
  neutralYaw?: number;
  neutralPitch?: number;
}): AttentionEvaluation {
  const { face, keypoints, neutralYaw, neutralPitch } = params;
  if (!face) {
    return { attentive: false, reason: "no_face", yaw: 0, pitch: 0.5 };
  }
  if (face.height < 0.12) {
    return { attentive: false, reason: "too_far", yaw: 0, pitch: 0.5 };
  }
  if (!keypoints || keypoints.length < 4) {
    const centered = face.centerX >= 0.12 && face.centerX <= 0.88;
    return {
      attentive: centered,
      reason: centered ? "looking" : "turned_away",
      yaw: 0,
      pitch: 0.5,
    };
  }

  const rightEye = keypoints[0];
  const leftEye = keypoints[1];
  const nose = keypoints[2];
  const mouth = keypoints[3];

  const eyeMidX = (rightEye.x + leftEye.x) / 2;
  const eyeMidY = (rightEye.y + leftEye.y) / 2;
  const eyeDist = Math.hypot(leftEye.x - rightEye.x, leftEye.y - rightEye.y);
  if (eyeDist < 0.015) {
    return { attentive: false, reason: "turned_away", yaw: 1, pitch: 0.5 };
  }

  const yaw = (nose.x - eyeMidX) / eyeDist;
  const eyeToMouthY = mouth.y - eyeMidY;
  if (eyeToMouthY <= 0.01) {
    return { attentive: false, reason: "looking_down", yaw, pitch: 1 };
  }

  const pitch = (nose.y - eyeMidY) / eyeToMouthY;
  const baseYaw = neutralYaw ?? 0;
  const basePitch = neutralPitch ?? 0.5;

  if (Math.abs(yaw - baseYaw) > 0.36) {
    return { attentive: false, reason: "turned_away", yaw, pitch };
  }
  if (
    pitch > 0.72 ||
    pitch - basePitch > 0.19 ||
    pitch < 0.2 ||
    basePitch - pitch > 0.24
  ) {
    return { attentive: false, reason: "looking_down", yaw, pitch };
  }

  return { attentive: true, reason: "looking", yaw, pitch };
}
