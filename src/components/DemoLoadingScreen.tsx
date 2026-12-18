"use client";

import { useEffect, useRef, useState } from "react";

/** MediaPipe-style 21-point hand in unit space (palm facing camera). */
type Pt = { x: number; y: number };

const OPEN: Pt[] = [
  { x: 0.5, y: 0.88 },
  { x: 0.42, y: 0.72 },
  { x: 0.34, y: 0.58 },
  { x: 0.28, y: 0.46 },
  { x: 0.22, y: 0.36 },
  { x: 0.46, y: 0.52 },
  { x: 0.44, y: 0.36 },
  { x: 0.43, y: 0.24 },
  { x: 0.42, y: 0.14 },
  { x: 0.54, y: 0.5 },
  { x: 0.54, y: 0.32 },
  { x: 0.54, y: 0.18 },
  { x: 0.54, y: 0.08 },
  { x: 0.62, y: 0.52 },
  { x: 0.64, y: 0.36 },
  { x: 0.65, y: 0.24 },
  { x: 0.66, y: 0.14 },
  { x: 0.7, y: 0.56 },
  { x: 0.74, y: 0.44 },
  { x: 0.76, y: 0.34 },
  { x: 0.78, y: 0.26 },
];

const CONFIRM: Pt[] = [
  { x: 0.5, y: 0.88 },
  { x: 0.4, y: 0.7 },
  { x: 0.3, y: 0.55 },
  { x: 0.24, y: 0.42 },
  { x: 0.2, y: 0.32 },
  { x: 0.46, y: 0.54 },
  { x: 0.45, y: 0.42 },
  { x: 0.44, y: 0.34 },
  { x: 0.43, y: 0.28 },
  { x: 0.54, y: 0.52 },
  { x: 0.54, y: 0.4 },
  { x: 0.54, y: 0.32 },
  { x: 0.54, y: 0.26 },
  { x: 0.62, y: 0.54 },
  { x: 0.64, y: 0.42 },
  { x: 0.65, y: 0.34 },
  { x: 0.66, y: 0.28 },
  { x: 0.7, y: 0.58 },
  { x: 0.73, y: 0.48 },
  { x: 0.75, y: 0.4 },
  { x: 0.76, y: 0.34 },
];

const VICTORY: Pt[] = [
  { x: 0.5, y: 0.88 },
  { x: 0.42, y: 0.72 },
  { x: 0.34, y: 0.58 },
  { x: 0.28, y: 0.48 },
  { x: 0.24, y: 0.4 },
  { x: 0.44, y: 0.5 },
  { x: 0.4, y: 0.32 },
  { x: 0.37, y: 0.18 },
  { x: 0.34, y: 0.08 },
  { x: 0.56, y: 0.5 },
  { x: 0.58, y: 0.32 },
  { x: 0.6, y: 0.18 },
  { x: 0.62, y: 0.08 },
  { x: 0.64, y: 0.54 },
  { x: 0.66, y: 0.46 },
  { x: 0.67, y: 0.4 },
  { x: 0.68, y: 0.36 },
  { x: 0.72, y: 0.58 },
  { x: 0.74, y: 0.52 },
  { x: 0.75, y: 0.48 },
  { x: 0.76, y: 0.44 },
];

const POINT: Pt[] = [
  { x: 0.5, y: 0.88 },
  { x: 0.42, y: 0.72 },
  { x: 0.34, y: 0.6 },
  { x: 0.28, y: 0.5 },
  { x: 0.24, y: 0.42 },
  { x: 0.48, y: 0.5 },
  { x: 0.48, y: 0.32 },
  { x: 0.48, y: 0.18 },
  { x: 0.48, y: 0.06 },
  { x: 0.56, y: 0.52 },
  { x: 0.58, y: 0.44 },
  { x: 0.59, y: 0.38 },
  { x: 0.6, y: 0.34 },
  { x: 0.64, y: 0.56 },
  { x: 0.66, y: 0.5 },
  { x: 0.67, y: 0.46 },
  { x: 0.68, y: 0.42 },
  { x: 0.72, y: 0.6 },
  { x: 0.74, y: 0.56 },
  { x: 0.75, y: 0.52 },
  { x: 0.76, y: 0.48 },
];

const FIST: Pt[] = [
  { x: 0.5, y: 0.86 },
  { x: 0.38, y: 0.7 },
  { x: 0.3, y: 0.58 },
  { x: 0.28, y: 0.5 },
  { x: 0.32, y: 0.46 },
  { x: 0.46, y: 0.56 },
  { x: 0.46, y: 0.48 },
  { x: 0.46, y: 0.42 },
  { x: 0.46, y: 0.38 },
  { x: 0.54, y: 0.56 },
  { x: 0.54, y: 0.48 },
  { x: 0.54, y: 0.42 },
  { x: 0.54, y: 0.38 },
  { x: 0.62, y: 0.58 },
  { x: 0.62, y: 0.5 },
  { x: 0.62, y: 0.44 },
  { x: 0.62, y: 0.4 },
  { x: 0.7, y: 0.62 },
  { x: 0.7, y: 0.56 },
  { x: 0.7, y: 0.52 },
  { x: 0.7, y: 0.48 },
];

const FIVE: Pt[] = [
  { x: 0.5, y: 0.9 },
  { x: 0.38, y: 0.7 },
  { x: 0.28, y: 0.54 },
  { x: 0.2, y: 0.4 },
  { x: 0.14, y: 0.28 },
  { x: 0.42, y: 0.48 },
  { x: 0.38, y: 0.3 },
  { x: 0.36, y: 0.16 },
  { x: 0.34, y: 0.04 },
  { x: 0.52, y: 0.46 },
  { x: 0.52, y: 0.26 },
  { x: 0.52, y: 0.12 },
  { x: 0.52, y: 0.0 },
  { x: 0.62, y: 0.48 },
  { x: 0.66, y: 0.3 },
  { x: 0.68, y: 0.16 },
  { x: 0.7, y: 0.04 },
  { x: 0.72, y: 0.54 },
  { x: 0.78, y: 0.4 },
  { x: 0.82, y: 0.28 },
  { x: 0.86, y: 0.18 },
];

const POSES = [OPEN, CONFIRM, VICTORY, POINT, FIST, FIVE] as const;
const POSE_HOLD_MS = 900;
const POSE_BLEND_MS = 700;
const CYCLE_MS = POSE_HOLD_MS + POSE_BLEND_MS;

const FINGER_CHAINS = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
] as const;

const FINGER_RADII = [
  [0.055, 0.048, 0.04, 0.034],
  [0.048, 0.042, 0.036, 0.03],
  [0.05, 0.044, 0.038, 0.032],
  [0.046, 0.04, 0.034, 0.028],
  [0.042, 0.036, 0.03, 0.026],
] as const;

type Dust = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
};

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function smoothstep(t: number) {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

function blendPose(a: readonly Pt[], b: readonly Pt[], t: number): Pt[] {
  const s = smoothstep(t);
  return a.map((p, i) => ({
    x: lerp(p.x, b[i].x, s),
    y: lerp(p.y, b[i].y, s),
  }));
}

function toScreen(p: Pt, cx: number, cy: number, scale: number): Pt {
  return { x: cx + (p.x - 0.5) * scale, y: cy + (p.y - 0.5) * scale };
}

function mid(a: Pt, b: Pt): Pt {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** Filled stadium (capsule) between two points. */
function fillCapsule(
  ctx: CanvasRenderingContext2D,
  a: Pt,
  b: Pt,
  r0: number,
  r1: number,
  fill: CanvasGradient | string
) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  ctx.beginPath();
  ctx.moveTo(a.x + nx * r0, a.y + ny * r0);
  ctx.lineTo(b.x + nx * r1, b.y + ny * r1);
  ctx.arc(b.x, b.y, r1, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
  ctx.lineTo(a.x - nx * r0, a.y - ny * r0);
  ctx.arc(a.x, a.y, r0, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function fillCircle(
  ctx: CanvasRenderingContext2D,
  p: Pt,
  r: number,
  fill: CanvasGradient | string
) {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
}

function palmGradient(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number
) {
  const g = ctx.createRadialGradient(cx - r * 0.2, cy - r * 0.25, r * 0.1, cx, cy, r);
  g.addColorStop(0, "rgba(220, 225, 232, 0.95)");
  g.addColorStop(0.45, "rgba(160, 170, 182, 0.92)");
  g.addColorStop(1, "rgba(88, 96, 108, 0.88)");
  return g;
}

function fingerGradient(
  ctx: CanvasRenderingContext2D,
  a: Pt,
  b: Pt,
  r: number
) {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const g = ctx.createRadialGradient(mx - r * 0.3, my - r * 0.3, 0, mx, my, r * 1.6);
  g.addColorStop(0, "rgba(210, 216, 224, 0.96)");
  g.addColorStop(0.55, "rgba(140, 150, 162, 0.9)");
  g.addColorStop(1, "rgba(72, 80, 92, 0.85)");
  return g;
}

function drawPalm(
  ctx: CanvasRenderingContext2D,
  pts: Pt[],
  scale: number
) {
  const wrist = pts[0];
  const mcp = [pts[5], pts[9], pts[13], pts[17]];
  const thumbMcp = pts[1];

  // Soft palm silhouette from wrist + MCPs + thumb base
  const outline: Pt[] = [
    { x: wrist.x - scale * 0.06, y: wrist.y + scale * 0.02 },
    { x: wrist.x + scale * 0.08, y: wrist.y + scale * 0.02 },
    {
      x: mcp[3].x + scale * 0.04,
      y: mcp[3].y + scale * 0.02,
    },
    mcp[3],
    mcp[2],
    mcp[1],
    mcp[0],
    {
      x: thumbMcp.x - scale * 0.02,
      y: thumbMcp.y + scale * 0.04,
    },
    { x: wrist.x - scale * 0.08, y: wrist.y - scale * 0.04 },
  ];

  const cx =
    outline.reduce((s, p) => s + p.x, 0) / outline.length;
  const cy =
    outline.reduce((s, p) => s + p.y, 0) / outline.length;
  const pr =
    Math.max(
      ...outline.map((p) => Math.hypot(p.x - cx, p.y - cy))
    ) * 1.05;

  ctx.beginPath();
  ctx.moveTo(outline[0].x, outline[0].y);
  for (let i = 1; i < outline.length; i++) {
    const cur = outline[i];
    const next = outline[(i + 1) % outline.length];
    const c2 = mid(cur, next);
    ctx.quadraticCurveTo(cur.x, cur.y, c2.x, c2.y);
  }
  ctx.closePath();
  ctx.fillStyle = palmGradient(ctx, cx, cy, pr);
  ctx.fill();

  // Soft edge glow (flesh volume, not bones)
  ctx.save();
  ctx.globalCompositeOperation = "source-atop";
  const rim = ctx.createRadialGradient(cx, cy, pr * 0.35, cx, cy, pr);
  rim.addColorStop(0, "rgba(0,0,0,0)");
  rim.addColorStop(1, "rgba(20, 24, 30, 0.35)");
  ctx.fillStyle = rim;
  ctx.fill();
  ctx.restore();
}

function drawThumb(
  ctx: CanvasRenderingContext2D,
  pts: Pt[],
  scale: number
) {
  const chain = [pts[0], pts[1], pts[2], pts[3], pts[4]];
  const radii = [
    scale * 0.07,
    scale * 0.058,
    scale * 0.05,
    scale * 0.042,
    scale * 0.036,
  ];

  // Fleshy lobe at thumb base
  const lobe = mid(pts[0], pts[1]);
  fillCircle(
    ctx,
    { x: lobe.x - scale * 0.02, y: lobe.y },
    scale * 0.09,
    palmGradient(ctx, lobe.x, lobe.y, scale * 0.1)
  );

  for (let i = 0; i < chain.length - 1; i++) {
    fillCapsule(
      ctx,
      chain[i],
      chain[i + 1],
      radii[i],
      radii[i + 1],
      fingerGradient(ctx, chain[i], chain[i + 1], radii[i])
    );
  }
  fillCircle(
    ctx,
    chain[chain.length - 1],
    radii[radii.length - 1],
    fingerGradient(
      ctx,
      chain[chain.length - 2],
      chain[chain.length - 1],
      radii[radii.length - 1]
    )
  );
}

function drawFinger(
  ctx: CanvasRenderingContext2D,
  pts: Pt[],
  indices: readonly number[],
  radiiUnit: readonly number[],
  scale: number
) {
  const joints = indices.map((i) => pts[i]);
  const radii = radiiUnit.map((r) => r * scale);

  // Attach from palm MCP with slightly wider base
  const mcp = joints[0];
  fillCircle(ctx, mcp, radii[0] * 1.15, fingerGradient(ctx, mcp, joints[1], radii[0]));

  for (let i = 0; i < joints.length - 1; i++) {
    fillCapsule(
      ctx,
      joints[i],
      joints[i + 1],
      radii[i],
      radii[i + 1],
      fingerGradient(ctx, joints[i], joints[i + 1], radii[i])
    );
  }
  fillCircle(
    ctx,
    joints[joints.length - 1],
    radii[radii.length - 1],
    fingerGradient(
      ctx,
      joints[joints.length - 2],
      joints[joints.length - 1],
      radii[radii.length - 1]
    )
  );
}

function spawnDustOnHand(
  dust: Dust[],
  pts: Pt[],
  scale: number,
  count: number
) {
  for (let i = 0; i < count; i++) {
    const joint = pts[Math.floor(Math.random() * pts.length)];
    const ang = Math.random() * Math.PI * 2;
    const rad = (Math.random() * 0.04 + 0.01) * scale;
    dust.push({
      x: joint.x + Math.cos(ang) * rad,
      y: joint.y + Math.sin(ang) * rad,
      vx: (Math.random() - 0.5) * 0.15,
      vy: (Math.random() - 0.5) * 0.15 - 0.05,
      life: 0,
      maxLife: 40 + Math.random() * 50,
      size: 0.6 + Math.random() * 1.4,
    });
  }
}

type Props = {
  onComplete: () => void;
  durationMs?: number;
};

export function DemoLoadingScreen({
  onComplete,
  durationMs = 3200,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [progress, setProgress] = useState(0);
  const doneRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let start = performance.now();
    const dust: Dust[] = [];
    let lastDust = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    const frame = (now: number) => {
      const elapsed = Math.max(0, now - start);
      const t = Math.min(1, elapsed / durationMs);
      setProgress(t);

      const w = window.innerWidth;
      const h = window.innerHeight;
      const cx = w * 0.5;
      const cy = h * 0.46;
      const scale = Math.min(w, h) * 0.55;

      // Pose morph cycle
      const cycleT = (elapsed % (CYCLE_MS * POSES.length)) / CYCLE_MS;
      const poseIdx =
        ((Math.floor(cycleT) % POSES.length) + POSES.length) % POSES.length;
      const local = cycleT - Math.floor(cycleT);
      const holdFrac = POSE_HOLD_MS / CYCLE_MS;
      let pose: Pt[];
      if (local < holdFrac) {
        pose = [...POSES[poseIdx]];
      } else {
        const blendT = (local - holdFrac) / (1 - holdFrac);
        const next = POSES[(poseIdx + 1) % POSES.length];
        pose = blendPose(POSES[poseIdx], next, blendT);
      }

      const screen = pose.map((p) => toScreen(p, cx, cy, scale));

      // Background
      ctx.clearRect(0, 0, w, h);
      const bg = ctx.createRadialGradient(cx, cy, 20, cx, cy, Math.max(w, h) * 0.7);
      bg.addColorStop(0, "#1a1c20");
      bg.addColorStop(0.55, "#0c0d10");
      bg.addColorStop(1, "#050506");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Soft ambient halo behind hand
      const halo = ctx.createRadialGradient(cx, cy, scale * 0.1, cx, cy, scale * 0.55);
      halo.addColorStop(0, "rgba(180, 190, 200, 0.12)");
      halo.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, scale * 0.55, 0, Math.PI * 2);
      ctx.fill();

      // --- Soft body (armature hidden) ---
      ctx.save();
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 28;
      ctx.shadowOffsetY = 10;

      drawPalm(ctx, screen, scale);
      // Pinky → index then thumb on top for occlusion
      for (let f = FINGER_CHAINS.length - 1; f >= 1; f--) {
        drawFinger(ctx, screen, FINGER_CHAINS[f], FINGER_RADII[f], scale);
      }
      drawThumb(ctx, screen, scale);
      drawFinger(ctx, screen, FINGER_CHAINS[0], FINGER_RADII[0], scale);

      ctx.restore();

      // Surface dust / code particles (texture, not structure)
      if (now - lastDust > 48) {
        spawnDustOnHand(dust, screen, scale, 3);
        lastDust = now;
      }
      for (let i = dust.length - 1; i >= 0; i--) {
        const d = dust[i];
        d.life += 1;
        d.x += d.vx;
        d.y += d.vy;
        d.vy += 0.002;
        if (d.life >= d.maxLife) {
          dust.splice(i, 1);
          continue;
        }
        const alpha = 1 - d.life / d.maxLife;
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${200 + (i % 40)}, ${205 + (i % 30)}, ${210 + (i % 35)}, ${0.35 * alpha})`;
        ctx.fill();
      }

      // Loading bar
      const barW = Math.min(220, w * 0.4);
      const barH = 3;
      const barX = (w - barW) / 2;
      const barY = h * 0.78;
      ctx.fillStyle = "rgba(255,255,255,0.12)";
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = "rgba(200, 208, 218, 0.85)";
      ctx.fillRect(barX, barY, barW * t, barH);

      if (t >= 1 && !doneRef.current) {
        doneRef.current = true;
        onComplete();
        return;
      }
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [durationMs, onComplete]);

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black"
      role="status"
      aria-live="polite"
      aria-label="Loading demo"
    >
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      <p className="pointer-events-none relative z-10 mt-[58vh] text-sm tracking-[0.2em] text-white/50 uppercase">
        Preparing · {Math.round(progress * 100)}%
      </p>
    </div>
  );
}
