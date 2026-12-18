"use client";

import { useEffect, useRef, useState } from "react";

/** MediaPipe-style 21-point hand in unit space (palm facing camera). */
type Pose = Array<[number, number]>;

const BONES: Array<[number, number]> = [
  [0, 1],
  [1, 2],
  [2, 3],
  [3, 4],
  [0, 5],
  [5, 6],
  [6, 7],
  [7, 8],
  [0, 9],
  [9, 10],
  [10, 11],
  [11, 12],
  [0, 13],
  [13, 14],
  [14, 15],
  [15, 16],
  [0, 17],
  [17, 18],
  [18, 19],
  [19, 20],
  [5, 9],
  [9, 13],
  [13, 17],
];

/** Palm triangulation for mannequin surface fill */
const PALM_TRIS: Array<[number, number, number]> = [
  [0, 5, 9],
  [0, 9, 13],
  [0, 13, 17],
  [5, 9, 13],
  [9, 13, 17],
  [0, 1, 5],
  [0, 17, 1],
];

/** Approximate finger thickness at each bone (normalized) */
const BONE_RADIUS: Record<string, number> = {
  "0-1": 0.028,
  "1-2": 0.024,
  "2-3": 0.02,
  "3-4": 0.016,
  "0-5": 0.032,
  "5-6": 0.022,
  "6-7": 0.018,
  "7-8": 0.014,
  "0-9": 0.034,
  "9-10": 0.022,
  "10-11": 0.018,
  "11-12": 0.014,
  "0-13": 0.032,
  "13-14": 0.02,
  "14-15": 0.016,
  "15-16": 0.013,
  "0-17": 0.028,
  "17-18": 0.018,
  "18-19": 0.015,
  "19-20": 0.012,
  "5-9": 0.03,
  "9-13": 0.03,
  "13-17": 0.028,
};

const TIPS = [4, 8, 12, 16, 20];
const KNUCKLES = [2, 3, 6, 7, 10, 11, 14, 15, 18, 19];

/** Open palm — mannequin rest */
const OPEN: Pose = [
  [0.5, 0.88],
  [0.38, 0.8],
  [0.3, 0.68],
  [0.24, 0.56],
  [0.2, 0.44],
  [0.42, 0.62],
  [0.4, 0.48],
  [0.39, 0.34],
  [0.38, 0.22],
  [0.5, 0.6],
  [0.5, 0.44],
  [0.5, 0.3],
  [0.5, 0.16],
  [0.58, 0.62],
  [0.6, 0.48],
  [0.61, 0.34],
  [0.62, 0.22],
  [0.66, 0.66],
  [0.7, 0.54],
  [0.73, 0.44],
  [0.76, 0.34],
];

/** Closed fist */
const FIST: Pose = [
  [0.5, 0.86],
  [0.4, 0.78],
  [0.34, 0.68],
  [0.36, 0.58],
  [0.42, 0.52],
  [0.44, 0.64],
  [0.46, 0.54],
  [0.48, 0.5],
  [0.5, 0.52],
  [0.5, 0.62],
  [0.5, 0.52],
  [0.5, 0.48],
  [0.5, 0.5],
  [0.56, 0.64],
  [0.54, 0.54],
  [0.52, 0.5],
  [0.5, 0.52],
  [0.62, 0.68],
  [0.58, 0.58],
  [0.54, 0.54],
  [0.5, 0.54],
];

/** Thumb up (Confirm) */
const THUMB_UP: Pose = [
  [0.52, 0.86],
  [0.46, 0.72],
  [0.44, 0.56],
  [0.44, 0.4],
  [0.44, 0.26],
  [0.5, 0.66],
  [0.54, 0.58],
  [0.56, 0.54],
  [0.58, 0.52],
  [0.56, 0.68],
  [0.6, 0.6],
  [0.62, 0.56],
  [0.64, 0.54],
  [0.6, 0.72],
  [0.64, 0.64],
  [0.66, 0.6],
  [0.68, 0.58],
  [0.64, 0.78],
  [0.68, 0.7],
  [0.7, 0.66],
  [0.72, 0.64],
];

/** Victory / peace */
const VICTORY: Pose = [
  [0.5, 0.88],
  [0.4, 0.8],
  [0.34, 0.7],
  [0.32, 0.6],
  [0.34, 0.52],
  [0.42, 0.62],
  [0.38, 0.46],
  [0.34, 0.3],
  [0.32, 0.16],
  [0.5, 0.6],
  [0.52, 0.44],
  [0.54, 0.28],
  [0.56, 0.14],
  [0.58, 0.64],
  [0.6, 0.56],
  [0.6, 0.52],
  [0.58, 0.5],
  [0.66, 0.68],
  [0.68, 0.6],
  [0.68, 0.56],
  [0.66, 0.54],
];

/** Pointing up */
const POINT: Pose = [
  [0.5, 0.88],
  [0.4, 0.8],
  [0.34, 0.7],
  [0.36, 0.62],
  [0.42, 0.58],
  [0.44, 0.62],
  [0.44, 0.46],
  [0.44, 0.3],
  [0.44, 0.14],
  [0.52, 0.62],
  [0.54, 0.54],
  [0.54, 0.5],
  [0.52, 0.48],
  [0.58, 0.64],
  [0.6, 0.56],
  [0.6, 0.52],
  [0.58, 0.5],
  [0.64, 0.68],
  [0.66, 0.6],
  [0.66, 0.56],
  [0.64, 0.54],
];

/** Flat / open_palm “5” */
const FIVE: Pose = OPEN.map(([x, y]) => [x + (x - 0.5) * 0.08, y] as [number, number]);

const POSES: Array<{ name: string; pose: Pose }> = [
  { name: "Open", pose: OPEN },
  { name: "Confirm", pose: THUMB_UP },
  { name: "Victory", pose: VICTORY },
  { name: "Point", pose: POINT },
  { name: "Fist", pose: FIST },
  { name: "Five", pose: FIVE },
];

interface Particle {
  /** offset along bone perpendicular (or joint radial x) */
  ox: number;
  oy: number;
  jz: number;
  along: number;
  size: number;
  phase: number;
  kind: "joint" | "bone" | "palm" | "ring" | "nail" | "code" | "hatch";
  glyph?: string;
  /** encoded third index for palm triangles / rings */
  jz2?: number;
  alpha?: number;
}

const CODE_GLYPHS = "01<>[]{};:/\\|#+*=·¤°";

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function easeInOut(t: number) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

function mixPose(a: Pose, b: Pose, t: number): Pose {
  const e = easeInOut(t);
  return a.map((p, i) => [lerp(p[0], b[i][0], e), lerp(p[1], b[i][1], e)]);
}

function boneKey(a: number, b: number) {
  return `${a}-${b}`;
}

function encodeBone(a: number, b: number) {
  return a + b * 100;
}

function decodeBone(jz: number): [number, number] {
  return [jz % 100, Math.floor(jz / 100)];
}

function buildParticles(): Particle[] {
  const particles: Particle[] = [];

  // Dense joint spheres (mannequin balls)
  for (let j = 0; j < 21; j++) {
    const isWrist = j === 0;
    const isTip = TIPS.includes(j);
    const layers = isWrist ? 5 : isTip ? 4 : 3;
    for (let layer = 0; layer < layers; layer++) {
      const count = isWrist ? 36 : isTip ? 28 : 22;
      const rBase = (isWrist ? 0.034 : isTip ? 0.016 : 0.02) * (0.35 + layer * 0.22);
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2 + layer * 0.2;
        const r = rBase * (0.85 + Math.random() * 0.3);
        particles.push({
          ox: Math.cos(ang) * r,
          oy: Math.sin(ang) * r,
          jz: j,
          along: 0,
          size: isTip ? 0.7 + Math.random() * 0.9 : 0.55 + Math.random() * 1.2,
          phase: Math.random() * Math.PI * 2,
          kind: "joint",
          alpha: 0.35 + (1 - layer / layers) * 0.45,
        });
      }
    }
  }

  // Multi-strand cylindrical bones
  for (const [a, b] of BONES) {
    const radius = BONE_RADIUS[boneKey(a, b)] ?? 0.02;
    const strands = 7;
    const segs = 36;
    for (let s = 0; s < strands; s++) {
      const ang = (s / strands) * Math.PI * 2;
      for (let i = 0; i < segs; i++) {
        const along = i / (segs - 1);
        // taper toward tips
        const taper = 0.65 + 0.35 * Math.sin(along * Math.PI);
        const r = radius * taper * (0.55 + 0.45 * ((s % 3) / 3));
        particles.push({
          ox: Math.cos(ang) * r,
          oy: Math.sin(ang) * r,
          jz: encodeBone(a, b),
          along,
          size: 0.45 + Math.random() * 0.85,
          phase: Math.random() * Math.PI * 2,
          kind: "bone",
          alpha: 0.28 + (s % 2) * 0.12,
        });
      }
    }
    // Center marrow line denser
    for (let i = 0; i < 36; i++) {
      particles.push({
        ox: (Math.random() - 0.5) * 0.004,
        oy: (Math.random() - 0.5) * 0.004,
        jz: encodeBone(a, b),
        along: i / 35,
        size: 0.7 + Math.random() * 0.6,
        phase: Math.random() * Math.PI * 2,
        kind: "bone",
        alpha: 0.55,
      });
    }
  }

  // Palm surface fill (barycentric samples)
  for (const [i0, i1, i2] of PALM_TRIS) {
    for (let n = 0; n < 64; n++) {
      let u = Math.random();
      let v = Math.random();
      if (u + v > 1) {
        u = 1 - u;
        v = 1 - v;
      }
      const w = 1 - u - v;
      particles.push({
        ox: u,
        oy: v,
        jz: i0,
        jz2: i1 + i2 * 100,
        along: w,
        size: 0.4 + Math.random() * 0.9,
        phase: Math.random() * Math.PI * 2,
        kind: "palm",
        alpha: 0.2 + Math.random() * 0.25,
      });
    }
    // Edge stitches
    for (const [ea, eb] of [
      [i0, i1],
      [i1, i2],
      [i2, i0],
    ] as Array<[number, number]>) {
      for (let i = 0; i < 24; i++) {
        particles.push({
          ox: (Math.random() - 0.5) * 0.006,
          oy: (Math.random() - 0.5) * 0.006,
          jz: encodeBone(ea, eb),
          along: i / 23,
          size: 0.5 + Math.random() * 0.7,
          phase: Math.random() * Math.PI * 2,
          kind: "hatch",
          alpha: 0.4,
        });
      }
    }
  }

  // Knuckle rings
  for (const j of KNUCKLES) {
    for (let i = 0; i < 40; i++) {
      const ang = (i / 40) * Math.PI * 2;
      particles.push({
        ox: Math.cos(ang) * 0.022,
        oy: Math.sin(ang) * 0.022,
        jz: j,
        along: 0,
        size: 0.55 + Math.random() * 0.5,
        phase: ang,
        kind: "ring",
        alpha: 0.55,
      });
    }
  }

  // Fingernail pads
  for (const tip of TIPS) {
    for (let i = 0; i < 32; i++) {
      const ang = (i / 32) * Math.PI * 2;
      const r = 0.01 + (i % 4) * 0.003;
      particles.push({
        ox: Math.cos(ang) * r,
        oy: Math.sin(ang) * r * 0.7,
        jz: tip,
        along: 0,
        size: 0.6 + Math.random() * 0.7,
        phase: Math.random() * Math.PI * 2,
        kind: "nail",
        alpha: 0.65,
      });
    }
  }

  // Code glyphs along silhouette bones
  for (const [a, b] of BONES) {
    for (let i = 0; i < 8; i++) {
      particles.push({
        ox: (Math.random() - 0.5) * 0.04,
        oy: (Math.random() - 0.5) * 0.04,
        jz: encodeBone(a, b),
        along: Math.random(),
        size: 0.8 + Math.random() * 1.2,
        phase: Math.random() * Math.PI * 2,
        kind: "code",
        glyph: CODE_GLYPHS[Math.floor(Math.random() * CODE_GLYPHS.length)],
        alpha: 0.18 + Math.random() * 0.2,
      });
    }
  }

  // Floating code field
  for (let i = 0; i < 90; i++) {
    particles.push({
      ox: (Math.random() - 0.5) * 0.7,
      oy: (Math.random() - 0.5) * 0.85,
      jz: Math.floor(Math.random() * 21),
      along: Math.random(),
      size: 0.7 + Math.random() * 1.1,
      phase: Math.random() * Math.PI * 2,
      kind: "code",
      glyph: CODE_GLYPHS[Math.floor(Math.random() * CODE_GLYPHS.length)],
      alpha: 0.1 + Math.random() * 0.15,
    });
  }

  return particles;
}

interface DemoLoadingScreenProps {
  onComplete: () => void;
  /** Total visible duration before fade-out starts */
  durationMs?: number;
}

export function DemoLoadingScreen({
  onComplete,
  durationMs = 4200,
}: DemoLoadingScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [progress, setProgress] = useState(0);
  const [poseName, setPoseName] = useState(POSES[0].name);
  const [exiting, setExiting] = useState(false);
  const doneRef = useRef(false);
  const particlesRef = useRef<Particle[] | null>(null);
  if (!particlesRef.current) particlesRef.current = buildParticles();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    const start = performance.now();
    const particles = particlesRef.current!;
    const poseHold = 700;
    const poseMorph = 550;
    const cycle = poseHold + poseMorph;
    let lastUi = 0;
    let lastPoseLabel = "";

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const draw = (now: number) => {
      const elapsed = Math.max(0, now - start);
      const t = Math.min(1, elapsed / durationMs);
      if (now - lastUi > 80) {
        lastUi = now;
        setProgress(t);
      }

      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, h);

      // Soft vignette grid (code / terminal feel)
      ctx.strokeStyle = "rgba(255,255,255,0.03)";
      ctx.lineWidth = 1;
      const grid = 48;
      for (let x = 0; x < w; x += grid) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }
      for (let y = 0; y < h; y += grid) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }

      const cycleIndex =
        ((Math.floor(elapsed / cycle) % POSES.length) + POSES.length) %
        POSES.length;
      const cycleT = (elapsed % cycle) / cycle;
      const from = POSES[cycleIndex];
      const to = POSES[(cycleIndex + 1) % POSES.length];
      const morphT =
        cycleT < poseHold / cycle
          ? 0
          : (elapsed % cycle - poseHold) / poseMorph;
      const pose = mixPose(from.pose, to.pose, Math.min(1, Math.max(0, morphT)));
      const label = morphT < 0.5 ? from.name : to.name;
      if (label !== lastPoseLabel) {
        lastPoseLabel = label;
        setPoseName(label);
      }

      const handScale = Math.min(w, h) * 0.78;
      const ox = w * 0.5 - handScale * 0.5;
      const oy = h * 0.4 - handScale * 0.52;

      const jointXY = (j: number): [number, number] => {
        const p = pose[j];
        return [ox + p[0] * handScale, oy + p[1] * handScale];
      };

      const bonePoint = (
        a: number,
        b: number,
        along: number,
        offX: number,
        offY: number
      ): [number, number] => {
        const [ax, ay] = jointXY(a);
        const [bx, by] = jointXY(b);
        const mx = lerp(ax, bx, along);
        const my = lerp(ay, by, along);
        const dx = bx - ax;
        const dy = by - ay;
        const len = Math.hypot(dx, dy) || 1;
        const px = -dy / len;
        const py = dx / len;
        return [
          mx + (px * offX + (dx / len) * offY) * handScale,
          my + (py * offX + (dy / len) * offY) * handScale,
        ];
      };

      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      // Soft palm silhouette fill
      ctx.beginPath();
      const silhouette = [0, 1, 2, 3, 4, 8, 12, 16, 20, 19, 18, 17, 0];
      silhouette.forEach((j, idx) => {
        const [x, y] = jointXY(j);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.fillStyle = "rgba(255,255,255,0.03)";
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.22)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Thick wireframe structure
      for (const [a, b] of BONES) {
        const [ax, ay] = jointXY(a);
        const [bx, by] = jointXY(b);
        ctx.strokeStyle = "rgba(255,255,255,0.12)";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }

      // Palm mesh edges
      for (const [i0, i1, i2] of PALM_TRIS) {
        const pts = [i0, i1, i2].map(jointXY);
        ctx.strokeStyle = "rgba(255,255,255,0.16)";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        ctx.lineTo(pts[1][0], pts[1][1]);
        ctx.lineTo(pts[2][0], pts[2][1]);
        ctx.closePath();
        ctx.stroke();
      }

      // Particle volume
      for (const p of particles) {
        const flicker =
          0.62 + 0.38 * Math.sin(now * 0.005 + p.phase) * (0.45 + t * 0.55);
        const a = (p.alpha ?? 0.4) * flicker;
        let x = 0;
        let y = 0;

        if (p.kind === "joint" || p.kind === "ring" || p.kind === "nail") {
          const [jx, jy] = jointXY(p.jz);
          x = jx + p.ox * handScale;
          y = jy + p.oy * handScale;
        } else if (p.kind === "palm") {
          const i1 = (p.jz2 ?? 0) % 100;
          const i2 = Math.floor((p.jz2 ?? 0) / 100);
          const [x0, y0] = jointXY(p.jz);
          const [x1, y1] = jointXY(i1);
          const [x2, y2] = jointXY(i2);
          const u = p.ox;
          const v = p.oy;
          const wgt = p.along;
          x = x0 * wgt + x1 * u + x2 * v;
          y = y0 * wgt + y1 * u + y2 * v;
        } else if (p.kind === "code" && p.jz < 21) {
          const [jx, jy] = jointXY(p.jz);
          x = jx + p.ox * handScale + Math.sin(now * 0.001 + p.phase) * 5;
          y = jy + p.oy * handScale + Math.cos(now * 0.0012 + p.phase) * 4;
        } else {
          const [ja, jb] = decodeBone(p.jz);
          [x, y] = bonePoint(ja, jb, p.along, p.ox, p.oy);
          if (p.kind === "code") {
            x += Math.sin(now * 0.001 + p.phase) * 3;
            y += Math.cos(now * 0.0011 + p.phase) * 2;
          }
        }

        if (p.kind === "code") {
          ctx.fillStyle = `rgba(255,255,255,${a})`;
          ctx.font = `${8 + p.size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.fillText(p.glyph || "·", x, y);
        } else if (p.kind === "nail") {
          ctx.fillStyle = `rgba(255,255,255,${Math.min(0.95, a + 0.2)})`;
          ctx.beginPath();
          ctx.ellipse(x, y, p.size * 1.1, p.size * 0.75, 0, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === "ring") {
          ctx.fillStyle = `rgba(255,255,255,${a})`;
          ctx.fillRect(x - p.size * 0.4, y - p.size * 0.4, p.size, p.size);
        } else {
          ctx.fillStyle = `rgba(255,255,255,${a})`;
          ctx.beginPath();
          ctx.arc(x, y, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Crisp mannequin joint caps
      for (let j = 0; j < 21; j++) {
        const [jx, jy] = jointXY(j);
        const r = j === 0 ? 6.5 : TIPS.includes(j) ? 3.6 : 4.2;
        const grd = ctx.createRadialGradient(jx - 1, jy - 1, 0, jx, jy, r);
        grd.addColorStop(0, "rgba(255,255,255,0.98)");
        grd.addColorStop(0.55, "rgba(210,210,214,0.9)");
        grd.addColorStop(1, "rgba(120,120,124,0.55)");
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(jx, jy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.55)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.strokeStyle = "rgba(0,0,0,0.45)";
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.arc(jx, jy, r * 0.55, 0.2, Math.PI * 1.1);
        ctx.stroke();
      }

      // Wrist cuff detail
      {
        const [wx, wy] = jointXY(0);
        const [t1x, t1y] = jointXY(1);
        const [p5x, p5y] = jointXY(5);
        const ang = Math.atan2(wy - (t1y + p5y) * 0.5, wx - (t1x + p5x) * 0.5);
        ctx.save();
        ctx.translate(wx, wy);
        ctx.rotate(ang + Math.PI / 2);
        for (let i = 0; i < 5; i++) {
          ctx.strokeStyle = `rgba(255,255,255,${0.15 + i * 0.05})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(0, 8 + i * 3.5, 22 - i, 9 - i * 0.4, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (elapsed < durationMs) {
        raf = requestAnimationFrame(draw);
      } else if (!doneRef.current) {
        doneRef.current = true;
        setProgress(1);
        setExiting(true);
        window.setTimeout(() => onComplete(), 480);
      }
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [durationMs, onComplete]);

  const pct = Math.round(progress * 100);

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col bg-black text-white transition-opacity duration-500 ${
        exiting ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-label="Loading Unmute"
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      <div className="relative z-10 mt-auto flex flex-col items-center px-6 pb-10 pt-6 sm:pb-14">
        <p className="font-display text-3xl font-bold tracking-[-0.04em] text-white sm:text-4xl">
          Unmute
        </p>
        <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.22em] text-white/45">
          {poseName}
          <span className="text-white/25"> · </span>
          calibrating signs
        </p>

        <div className="mt-8 w-full max-w-md">
          <div className="mb-2 flex items-end justify-between font-mono text-[11px] tabular-nums text-white/55">
            <span>Loading demo</span>
            <span className="text-sm text-white">{pct}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden bg-white/15">
            <div
              className="h-full bg-white transition-[width] duration-100 ease-linear"
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
