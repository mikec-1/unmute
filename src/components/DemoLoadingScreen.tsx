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
  ox: number;
  oy: number;
  jz: number; // which joint influence
  along: number; // 0–1 along bone or joint bloom
  size: number;
  phase: number;
  kind: "joint" | "bone" | "code";
  glyph?: string;
}

const CODE_GLYPHS = "01<>[]{};:/\\|#+*·";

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

function buildParticles(): Particle[] {
  const particles: Particle[] = [];
  // Joint blooms
  for (let j = 0; j < 21; j++) {
    const count = j === 0 ? 28 : 18;
    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2;
      const r = 0.008 + Math.random() * 0.018;
      particles.push({
        ox: Math.cos(ang) * r,
        oy: Math.sin(ang) * r,
        jz: j,
        along: 0,
        size: 0.8 + Math.random() * 1.6,
        phase: Math.random() * Math.PI * 2,
        kind: "joint",
      });
    }
  }
  // Bone strands
  for (const [a, b] of BONES) {
    const n = 22;
    for (let i = 0; i < n; i++) {
      particles.push({
        ox: (Math.random() - 0.5) * 0.012,
        oy: (Math.random() - 0.5) * 0.012,
        jz: a + b * 100, // encode joint pair
        along: i / (n - 1),
        size: 0.5 + Math.random() * 1.1,
        phase: Math.random() * Math.PI * 2,
        kind: "bone",
      });
    }
  }
  // Sparse code motes near the hand
  for (let i = 0; i < 48; i++) {
    particles.push({
      ox: (Math.random() - 0.5) * 0.55,
      oy: (Math.random() - 0.5) * 0.7,
      jz: Math.floor(Math.random() * 21),
      along: Math.random(),
      size: 0.7 + Math.random() * 0.9,
      phase: Math.random() * Math.PI * 2,
      kind: "code",
      glyph: CODE_GLYPHS[Math.floor(Math.random() * CODE_GLYPHS.length)],
    });
  }
  return particles;
}

function decodeBone(jz: number): [number, number] {
  const a = jz % 100;
  const b = Math.floor(jz / 100);
  return [a, b];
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
      const elapsed = now - start;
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

      const cycleIndex = Math.floor(elapsed / cycle) % POSES.length;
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

      const handScale = Math.min(w, h) * 0.72;
      const ox = w * 0.5 - handScale * 0.5;
      const oy = h * 0.42 - handScale * 0.55;

      const jointXY = (j: number): [number, number] => {
        const p = pose[j];
        return [ox + p[0] * handScale, oy + p[1] * handScale];
      };

      // Mannequin bone lines (thin wire)
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const [a, b] of BONES) {
        const [ax, ay] = jointXY(a);
        const [bx, by] = jointXY(b);
        ctx.strokeStyle = "rgba(255,255,255,0.18)";
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.stroke();
      }

      // Particles
      for (const p of particles) {
        const flicker =
          0.55 + 0.45 * Math.sin(now * 0.006 + p.phase) * (0.5 + t * 0.5);
        let x = 0;
        let y = 0;
        if (p.kind === "joint") {
          const [jx, jy] = jointXY(p.jz);
          x = jx + p.ox * handScale;
          y = jy + p.oy * handScale;
          ctx.fillStyle = `rgba(255,255,255,${0.55 * flicker})`;
          ctx.beginPath();
          ctx.arc(x, y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === "bone") {
          const [ja, jb] = decodeBone(p.jz);
          const [ax, ay] = jointXY(ja);
          const [bx, by] = jointXY(jb);
          x = lerp(ax, bx, p.along) + p.ox * handScale;
          y = lerp(ay, by, p.along) + p.oy * handScale;
          ctx.fillStyle = `rgba(255,255,255,${0.35 * flicker})`;
          ctx.fillRect(x, y, p.size, p.size);
        } else {
          const [jx, jy] = jointXY(p.jz);
          x = jx + p.ox * handScale + Math.sin(now * 0.001 + p.phase) * 6;
          y = jy + p.oy * handScale + Math.cos(now * 0.0012 + p.phase) * 4;
          ctx.fillStyle = `rgba(255,255,255,${0.22 * flicker})`;
          ctx.font = `${9 + p.size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          ctx.fillText(p.glyph || "·", x, y);
        }
      }

      // Joint nodes (mannequin knuckles)
      for (let j = 0; j < 21; j++) {
        const [jx, jy] = jointXY(j);
        const r = j === 0 ? 4.5 : 3.2;
        ctx.fillStyle = "rgba(255,255,255,0.92)";
        ctx.beginPath();
        ctx.arc(jx, jy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.35)";
        ctx.lineWidth = 1;
        ctx.stroke();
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
