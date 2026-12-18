// Copyright (c) 2026 Unmute team. Written at Grok Build Hackathon Vienna on 18 December 2026.
//
// Our own sign matcher. It has no trained sign model: a sign is the path the
// hands take, and a new sign is compared with the takes the signer recorded.
// Pure functions only, so scripts/check-sign-matcher.mjs can test it in Node.

export interface Point { x: number; y: number }
/** One camera frame of body points, in fractions of the picture (0 to 1, y down). */
export interface Body { pose?: Point[]; left?: Point[]; right?: Point[] }

const HAND_POINTS = 21;
const HAND_DIM = HAND_POINTS * 2 + 3; // shape, position of the wrist, seen or not
export const FRAME_DIM = HAND_DIM * 2;
export const SAMPLE_FRAMES = 24;
export const MIN_TAKES = 3;

const LEFT_SHOULDER = 11;
const RIGHT_SHOULDER = 12;
const WRIST = 0;
const MIDDLE_KNUCKLE = 9;
/** A wrist lower than this many shoulder widths under the shoulders counts as resting. */
const REST_LINE = 1.1;

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Numbers that describe one frame, the same for a tall or short signer, near or far:
 * each hand's shape relative to its own size, and where the wrist is relative to the shoulders.
 * Returns null when the shoulders are not visible.
 */
export function frameFeatures(body: Body): { features: number[]; active: boolean } | null {
  const ls = body.pose?.[LEFT_SHOULDER];
  const rs = body.pose?.[RIGHT_SHOULDER];
  if (!ls || !rs) return null;
  const width = dist(ls, rs);
  if (!(width > 0.02)) return null;
  const cx = (ls.x + rs.x) / 2;
  const cy = (ls.y + rs.y) / 2;
  const features: number[] = [];
  let active = false;
  for (const hand of [body.left, body.right]) {
    const wrist = hand?.[WRIST];
    const knuckle = hand?.[MIDDLE_KNUCKLE];
    if (!hand || hand.length < HAND_POINTS || !wrist || !knuckle) {
      for (let i = 0; i < HAND_DIM; i++) features.push(0);
      continue;
    }
    const size = dist(wrist, knuckle) || 1e-6;
    for (let i = 0; i < HAND_POINTS; i++) {
      features.push((hand[i].x - wrist.x) / size, (hand[i].y - wrist.y) / size);
    }
    features.push((wrist.x - cx) / width, (wrist.y - cy) / width, 1);
    if (wrist.y < cy + REST_LINE * width) active = true;
  }
  return { features, active };
}

/** Stretch or squeeze a sign to a fixed number of frames, so fast and slow signing compare. */
export function resample(frames: number[][], count = SAMPLE_FRAMES): number[][] {
  if (frames.length === 0) return [];
  const out: number[][] = [];
  for (let i = 0; i < count; i++) {
    const at = count === 1 ? 0 : (i * (frames.length - 1)) / (count - 1);
    const a = frames[Math.floor(at)];
    const b = frames[Math.min(frames.length - 1, Math.floor(at) + 1)];
    const t = at - Math.floor(at);
    out.push(a.map((v, k) => v + (b[k] - v) * t));
  }
  return out;
}

/** A recorded sign as one flat list, rounded to keep browser storage small. */
export function toSample(frames: number[][]): number[] {
  return resample(frames).flat().map((v) => Math.round(v * 1000) / 1000);
}

function frameAt(sample: number[], i: number): number[] {
  return sample.slice(i * FRAME_DIM, (i + 1) * FRAME_DIM);
}

/**
 * Dynamic time warping: the average distance between two signs when each frame
 * may pair with a slightly earlier or later frame of the other. 0 means identical.
 */
export function signDistance(a: number[], b: number[], band = 4): number {
  const n = a.length / FRAME_DIM;
  const m = b.length / FRAME_DIM;
  if (!n || !m || !Number.isInteger(n) || !Number.isInteger(m)) return Infinity;
  const fa = Array.from({ length: n }, (_, i) => frameAt(a, i));
  const fb = Array.from({ length: m }, (_, i) => frameAt(b, i));
  let prev = new Array<number>(m + 1).fill(Infinity);
  prev[0] = 0;
  for (let i = 1; i <= n; i++) {
    const row = new Array<number>(m + 1).fill(Infinity);
    for (let j = Math.max(1, i - band); j <= Math.min(m, i + band); j++) {
      let cost = 0;
      for (let k = 0; k < FRAME_DIM; k++) cost += (fa[i - 1][k] - fb[j - 1][k]) ** 2;
      row[j] = Math.sqrt(cost) + Math.min(prev[j], prev[j - 1], row[j - 1]);
    }
    prev = row;
  }
  return prev[m] / (n + m);
}

export interface Match {
  name: string;
  /** Distance to the closest take of the best phrase. Lower is closer. */
  distance: number;
  /** Distance to the closest take of any other phrase, or Infinity. */
  runnerUp: number;
  sure: boolean;
}

// shortcut: both limits are first guesses, set them from distances seen at a real camera
export const MAX_DISTANCE = 3;
export const MIN_MARGIN = 0.15;
// A sure match is spoken at once, so it needs a closer fit than a match that is only shown.
// shortcut: 2.0 is about a 51% match, a first guess. Set it from distances seen at a real camera.
// About 80% match. Measured on the recorded takes: 0 wrong or untrained sends at this level, 2 (51%) let some through.
export const SURE_DISTANCE = 0.67;
/** The match percent at SURE_DISTANCE: the overlay only shows matches at or above it. */
export const SURE_PERCENT = Math.round(100 * Math.exp(-SURE_DISTANCE / MAX_DISTANCE));

/** The taught phrase closest to a sign. Phrases with fewer than MIN_TAKES takes are ignored. */
export function matchSign(sample: number[], taught: Record<string, number[][]>): Match | null {
  const scored = Object.entries(taught)
    .filter(([, takes]) => takes.length >= MIN_TAKES)
    .map(([name, takes]) => ({ name, distance: Math.min(...takes.map((t) => signDistance(sample, t))) }))
    .sort((x, y) => x.distance - y.distance);
  const best = scored[0];
  if (!best || !Number.isFinite(best.distance)) return null;
  const runnerUp = scored[1]?.distance ?? Infinity;
  const margin = runnerUp === Infinity ? 1 : (runnerUp - best.distance) / runnerUp;
  return { ...best, runnerUp, sure: best.distance <= SURE_DISTANCE && margin >= MIN_MARGIN };
}

/** For display only: 100 for an identical sign, falling as the distance grows. */
export function matchPercent(distance: number): number {
  return Math.round(100 * Math.exp(-distance / MAX_DISTANCE));
}

/**
 * Cuts one sign out of the stream of frames. A sign starts when a hand rises
 * above the rest line and ends when no hand has been up for GAP_MS.
 */
export class SignCutter {
  static GAP_MS = 350;
  static MIN_FRAMES = 6;
  static MAX_MS = 4000;
  private frames: number[][] = [];
  private startedAt = 0;
  private lastActiveAt = 0;

  get signing(): boolean { return this.frames.length > 0; }

  /**
   * The sign in progress, resampled like a finished take, so matchPercent can
   * run before the hands drop. Null until at least two frames have arrived.
   */
  preview(): number[] | null {
    if (this.frames.length < 2) return null;
    return toSample(this.frames);
  }

  // After a 4 s cut with the hands still up, nothing is cut again until they come down.
  private overflow = false;

  reset(): void { this.frames = []; this.overflow = false; }

  /** Feed one frame. Returns "start" when a sign begins, a finished sample, "short" for a blip, or null. */
  push(frame: { features: number[]; active: boolean } | null, t: number): "start" | "short" | number[] | null {
    const active = Boolean(frame?.active);
    if (this.overflow) {
      if (active) return null;
      this.overflow = false;
    }
    if (active && frame) {
      const first = this.frames.length === 0;
      if (first) this.startedAt = t;
      this.frames.push(frame.features);
      this.lastActiveAt = t;
      if (t - this.startedAt < SignCutter.MAX_MS) return first ? "start" : null;
      // Held up too long (a hand resting on the chin, a phone): drop it, never match it.
      this.frames = [];
      this.overflow = true;
      return "short";
    } else if (this.frames.length === 0 || t - this.lastActiveAt < SignCutter.GAP_MS) {
      return null;
    }
    const frames = this.frames;
    this.frames = [];
    return frames.length < SignCutter.MIN_FRAMES ? "short" : toSample(frames);
  }
}
