// Copyright (c) 2026 Team Unmute.
// Head nod (Yes) and head shake (No) from how far the head is turned, not from where the face
// sits in the picture. Pure functions only, so scripts/check-head-motion.mjs can test it in Node.

/** yaw: nose left/right of the eye midpoint, in eye distances. pitch: nose height between eyes (0) and mouth (1). */
export interface HeadSample {
  yaw: number;
  pitch: number;
  t: number;
}

/** What the camera setup measured while the person looked straight at the screen and held still. */
export interface HeadBaseline {
  neutralYaw?: number;
  neutralPitch?: number;
  yawNoise?: number;
  pitchNoise?: number;
}

export const HEAD_WINDOW_MS = 1400;
// A shake must pass this far to BOTH sides of the resting position; a nod must swing this much in total.
const SHAKE_SIDE = 0.1;
const NOD_SWING = 0.16;

const spread = (v: number[]) => Math.max(...v) - Math.min(...v);

/** How often the value turns around, ignoring moves smaller than minStep. */
function turns(values: number[], minStep: number): number {
  let count = 0;
  let anchor = values[0];
  let dir = 0;
  for (const v of values) {
    const delta = v - anchor;
    if (Math.abs(delta) < minStep) continue;
    const d = delta > 0 ? 1 : -1;
    if (dir !== 0 && d !== dir) count += 1;
    dir = d;
    anchor = v;
  }
  return count;
}

export function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
}

export function detectHeadYesNo(
  history: HeadSample[],
  base: HeadBaseline = {}
): "Head_Nod" | "Head_Shake" | null {
  if (history.length < 8) return null;
  const latest = history[history.length - 1].t;
  const recent = history.filter((p) => p.t >= latest - HEAD_WINDOW_MS);
  if (recent.length < 8) return null;

  const yaws = recent.map((p) => p.yaw);
  const pitches = recent.map((p) => p.pitch);
  // A shaky camera or face raises the bar: the move must clearly beat the measured jitter.
  const side = Math.max(SHAKE_SIDE, 5 * (base.yawNoise ?? 0));
  const swing = Math.max(NOD_SWING, 8 * (base.pitchNoise ?? 0));
  // Without a calibration, the middle of the window stands in for the resting position.
  const restYaw = base.neutralYaw ?? (Math.max(...yaws) + Math.min(...yaws)) / 2;

  const yawScore = spread(yaws) / (2 * side);
  const pitchScore = spread(pitches) / swing;

  const shake =
    Math.max(...yaws) - restYaw >= side &&
    restYaw - Math.min(...yaws) >= side &&
    // Without a calibrated resting position one glance to the side and back looks like a shake.
    turns(yaws, side) >= (base.neutralYaw === undefined ? 2 : 1);
  // Down, up, down again (or up, down, up): one dip of the head is not a Yes.
  const nod = spread(pitches) >= swing && turns(pitches, swing * 0.6) >= 2;

  if (shake && yawScore > pitchScore * 1.3) return "Head_Shake";
  if (nod && pitchScore > yawScore * 1.3) return "Head_Nod";
  return null;
}
