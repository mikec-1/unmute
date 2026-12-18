import type { GestureKey } from "./types";

/**
 * Hand shapes for the demo loading screen.
 *
 * Each pose is built from joint angles with a small forward-kinematics model of a right hand,
 * palm towards the camera, then projected to the MediaPipe-style 21 points the loader draws
 * (unit space, y down). Building from angles keeps the anatomy honest: fingers only bend
 * towards the palm, folded fingers end on the palm, straight ones stay straight.
 */

export type Pose = Array<[number, number]>;

export type LoaderSignMotion = "wave" | "nod" | "sway";

export interface LoaderSign {
  /** The app gesture this shape triggers (see DEFAULT_CUSTOM_SIGNS). */
  key: GestureKey;
  /** Short name of the hand shape. */
  name: string;
  /** What it says on a call, shortened from the app's meaning. */
  meaning: string;
  /** One line telling the user what the sign is for. */
  caption: string;
  /** Idle motion while the sign is held. */
  motion: LoaderSignMotion;
  pose: Pose;
}

// ---------------------------------------------------------------------------
// Forward kinematics (y up, z towards the viewer, wrist at the origin)
// ---------------------------------------------------------------------------

type V3 = [number, number, number];

interface FingerAngles {
  /** Flexion at the knuckle, degrees (0 = straight, ~90 = folded). */
  mcp: number;
  pip: number;
  dip: number;
  /** Sideways spread, degrees; positive leans towards the little finger. */
  spread?: number;
}

interface ThumbAngles {
  /** Angle of the thumb's metacarpal away from straight up, towards the thumb side. */
  yaw: number;
  /** How far the thumb comes forward out of the palm plane. */
  lift: number;
  /** Flexion at the thumb's knuckle and at its tip joint, bending across the palm. */
  mcp: number;
  ip: number;
}

interface HandAngles {
  thumb: ThumbAngles;
  index: FingerAngles;
  middle: FingerAngles;
  ring: FingerAngles;
  pinky: FingerAngles;
  /** Turn of the whole hand in the picture plane, degrees, clockwise positive. */
  roll?: number;
}

const FINGER_BASE: Array<{ mcp: [number, number]; angle: number; lengths: [number, number, number] }> = [
  { mcp: [-0.085, 0.255], angle: -7, lengths: [0.15, 0.095, 0.08] }, // index
  { mcp: [0, 0.27], angle: 0, lengths: [0.165, 0.105, 0.085] }, // middle
  { mcp: [0.075, 0.255], angle: 6, lengths: [0.155, 0.1, 0.08] }, // ring
  { mcp: [0.14, 0.215], angle: 14, lengths: [0.12, 0.075, 0.068] }, // little
];

const THUMB_CMC: V3 = [-0.055, 0.055, 0.01];
const THUMB_LENGTHS: [number, number, number] = [0.1, 0.075, 0.065];

const rad = (d: number) => (d * Math.PI) / 180;

function add(a: V3, b: V3, s = 1): V3 {
  return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
}

function normalize(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function blend(f: V3, b: V3, deg: number): V3 {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return [f[0] * c + b[0] * s, f[1] * c + b[1] * s, f[2] * c + b[2] * s];
}

function buildFinger(i: number, a: FingerAngles): V3[] {
  const base = FINGER_BASE[i];
  const ang = rad(base.angle + (a.spread ?? 0));
  const forward: V3 = [Math.sin(ang), Math.cos(ang), 0];
  const palmNormal: V3 = [0, 0, 1];
  const joints: V3[] = [[base.mcp[0], base.mcp[1], 0]];
  let bend = 0;
  [a.mcp, a.pip, a.dip].forEach((flex, k) => {
    bend += flex;
    const dir = blend(forward, palmNormal, bend);
    joints.push(add(joints[joints.length - 1], dir, base.lengths[k]));
  });
  return joints; // MCP, PIP, DIP, TIP
}

function buildThumb(t: ThumbAngles): V3[] {
  const yaw = rad(t.yaw);
  const lift = rad(t.lift);
  const forward: V3 = [
    -Math.sin(yaw) * Math.cos(lift),
    Math.cos(yaw) * Math.cos(lift),
    Math.sin(lift),
  ];
  // The thumb flexes across the palm, towards the little-finger side.
  const across: V3 = [1, -0.1, 0];
  const dot = across[0] * forward[0] + across[1] * forward[1] + across[2] * forward[2];
  const bendDir = normalize(add(across, forward, -dot));
  const joints: V3[] = [THUMB_CMC];
  joints.push(add(THUMB_CMC, forward, THUMB_LENGTHS[0]));
  let bend = 0;
  [t.mcp, t.ip].forEach((flex, k) => {
    bend += flex;
    const dir = blend(forward, bendDir, bend);
    joints.push(add(joints[joints.length - 1], dir, THUMB_LENGTHS[k + 1]));
  });
  return joints; // CMC, MCP, IP, TIP
}

/** Builds the 21 points, turns the hand, flips y to screen space and centres it in the unit box. */
function buildPose(h: HandAngles): Pose {
  const pts: V3[] = [[0, 0, 0], ...buildThumb(h.thumb)];
  const fingers = [h.index, h.middle, h.ring, h.pinky];
  fingers.forEach((f, i) => pts.push(...buildFinger(i, f)));

  const r = rad(h.roll ?? 0);
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  // Clockwise turn on screen (y up): (x, y) -> (x cos + y sin, -x sin + y cos)
  const flat = pts.map(([x, y]) => [x * cos + y * sin, -(-x * sin + y * cos)] as [number, number]);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [x, y] of flat) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const SCALE = 1.2;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return flat.map(([x, y]) => [
    round(0.5 + (x - cx) * SCALE),
    round(0.5 + (y - cy) * SCALE),
  ]);
}

function round(n: number) {
  return Math.round(n * 1000) / 1000;
}

const STRAIGHT: FingerAngles = { mcp: 0, pip: 0, dip: 0 };
const FOLDED: FingerAngles = { mcp: 88, pip: 100, dip: 55 };
const THUMB_OUT: ThumbAngles = { yaw: 44, lift: 18, mcp: 4, ip: 6 };
/** Thumb runs along the index side of the fist, then stands up from its knuckle. */
const THUMB_UP: ThumbAngles = { yaw: 32, lift: 10, mcp: -52, ip: -6 };
/** Thumb wrapped over the front of the folded index and middle fingers. */
const THUMB_OVER_FINGERS: ThumbAngles = { yaw: -4, lift: 30, mcp: 74, ip: 30 };

/** Relaxed, half-open hand the loader starts from before forming the sign. */
export const REST_POSE: Pose = buildPose({
  thumb: { yaw: 30, lift: 25, mcp: 10, ip: 12 },
  index: { mcp: 14, pip: 18, dip: 10, spread: -2 },
  middle: { mcp: 16, pip: 20, dip: 10 },
  ring: { mcp: 18, pip: 22, dip: 12, spread: 1 },
  pinky: { mcp: 20, pip: 24, dip: 12, spread: 3 },
});

export const LOADER_SIGNS: LoaderSign[] = [
  {
    key: "Open_Palm",
    name: "Open palm",
    meaning: "Hi / Goodbye",
    caption: "A flat, open hand says hello or goodbye.",
    motion: "wave",
    pose: buildPose({
      thumb: THUMB_OUT,
      index: { ...STRAIGHT, spread: -6 },
      middle: { ...STRAIGHT, spread: -1 },
      ring: { ...STRAIGHT, spread: 4 },
      pinky: { ...STRAIGHT, spread: 9 },
    }),
  },
  {
    key: "Thumb_Up",
    name: "Thumbs up",
    meaning: "Yes",
    caption: "Thumbs up answers yes, that works for me.",
    motion: "nod",
    pose: buildPose({
      thumb: THUMB_UP,
      index: FOLDED,
      middle: FOLDED,
      ring: FOLDED,
      pinky: FOLDED,
      roll: 82,
    }),
  },
  {
    key: "Thumb_Down",
    name: "Thumbs down",
    meaning: "No",
    caption: "Thumbs down answers no, that doesn't work.",
    motion: "nod",
    pose: buildPose({
      thumb: THUMB_UP,
      index: FOLDED,
      middle: FOLDED,
      ring: FOLDED,
      pinky: FOLDED,
      roll: -98,
    }),
  },
  {
    key: "Closed_Fist",
    name: "Closed fist",
    meaning: "Hold on",
    caption: "A closed fist asks them to hold on or repeat that.",
    motion: "sway",
    pose: buildPose({
      thumb: THUMB_OVER_FINGERS,
      index: { ...FOLDED, spread: 2 },
      middle: FOLDED,
      ring: { ...FOLDED, spread: -2 },
      pinky: { ...FOLDED, spread: -5 },
    }),
  },
  {
    key: "Victory",
    name: "Two fingers up",
    meaning: "Thank you",
    caption: "Index and middle finger up in a V says thank you.",
    motion: "sway",
    pose: buildPose({
      thumb: { yaw: -8, lift: 28, mcp: 80, ip: 34 },
      index: { ...STRAIGHT, spread: -9 },
      middle: { ...STRAIGHT, spread: 8 },
      ring: { ...FOLDED, spread: -2 },
      pinky: { ...FOLDED, spread: -5 },
    }),
  },
  {
    key: "ILoveYou",
    name: "I love you",
    meaning: "Thank you, goodbye",
    caption: "The ASL “I love you” hand ends the call warmly.",
    motion: "sway",
    pose: buildPose({
      thumb: THUMB_OUT,
      index: { ...STRAIGHT, spread: -4 },
      middle: FOLDED,
      ring: FOLDED,
      pinky: { ...STRAIGHT, spread: 8 },
    }),
  },
  {
    key: "Pointing_Up",
    name: "Point up",
    meaning: "Option 1",
    caption: "One finger pointing up picks the first option.",
    motion: "sway",
    pose: buildPose({
      thumb: THUMB_OVER_FINGERS,
      index: STRAIGHT,
      middle: FOLDED,
      ring: { ...FOLDED, spread: -2 },
      pinky: { ...FOLDED, spread: -5 },
    }),
  },
  {
    key: "Fingers_3",
    name: "Three",
    meaning: "Option 3",
    caption: "Thumb, index and middle finger up count three.",
    motion: "sway",
    pose: buildPose({
      thumb: THUMB_OUT,
      index: { ...STRAIGHT, spread: -6 },
      middle: { ...STRAIGHT, spread: 3 },
      ring: { ...FOLDED, spread: -2 },
      pinky: { ...FOLDED, spread: -5 },
    }),
  },
  {
    key: "Fingers_4",
    name: "Four",
    meaning: "Option 4",
    caption: "Four fingers up, thumb tucked in, counts four.",
    motion: "sway",
    pose: buildPose({
      thumb: { yaw: -12, lift: 20, mcp: 58, ip: 34 },
      index: { ...STRAIGHT, spread: -5 },
      middle: { ...STRAIGHT, spread: -1 },
      ring: { ...STRAIGHT, spread: 3 },
      pinky: { ...STRAIGHT, spread: 7 },
    }),
  },
];

// ---------------------------------------------------------------------------
// Non-repeating order: a shuffled deck kept in localStorage
// ---------------------------------------------------------------------------

export const LOADER_DECK_KEY = "unmute.loader.deck.v1";

export interface LoaderDeckState {
  /** Indices still to show, in order. */
  deck: number[];
  /** Index shown on the most recent load. */
  last: number | null;
}

export function shuffledIndices(n: number, rand: () => number = Math.random): number[] {
  const out = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function isIndex(v: unknown, n: number): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v < n;
}

/**
 * Takes the next sign from the deck. When the deck is empty (or stored data is unusable) it
 * deals a fresh shuffle whose first card is never the sign shown last, so no sign repeats on
 * two loads in a row and all n are shown before any comes back.
 */
export function drawFromDeck(
  stored: unknown,
  n: number,
  rand: () => number = Math.random
): { index: number; state: LoaderDeckState } {
  const s = (stored && typeof stored === "object" ? stored : {}) as Partial<LoaderDeckState>;
  const last = isIndex(s.last, n) ? s.last : null;
  let deck =
    Array.isArray(s.deck) &&
    s.deck.every((v) => isIndex(v, n)) &&
    new Set(s.deck).size === s.deck.length &&
    s.deck[0] !== last
      ? [...s.deck]
      : [];

  if (deck.length === 0) {
    deck = shuffledIndices(n, rand);
    if (n > 1 && deck[0] === last) {
      const j = 1 + Math.floor(rand() * (n - 1));
      [deck[0], deck[j]] = [deck[j], deck[0]];
    }
  }

  const index = deck.shift() as number;
  return { index, state: { deck, last: index } };
}

let memoryLast: number | null = null;

/** Client-only: picks the sign for this load and advances the stored deck. */
export function pickNextLoaderSign(rand: () => number = Math.random): number {
  const n = LOADER_SIGNS.length;
  try {
    const raw = window.localStorage.getItem(LOADER_DECK_KEY);
    let stored: unknown = null;
    try {
      stored = raw ? JSON.parse(raw) : null;
    } catch {
      stored = null;
    }
    const { index, state } = drawFromDeck(stored, n, rand);
    window.localStorage.setItem(LOADER_DECK_KEY, JSON.stringify(state));
    memoryLast = index;
    return index;
  } catch {
    // Storage blocked (private mode, disabled cookies): random, but never the last one shown.
    let index = Math.floor(rand() * n);
    if (n > 1 && index === memoryLast) {
      index = (index + 1 + Math.floor(rand() * (n - 1))) % n;
    }
    memoryLast = index;
    return index;
  }
}
