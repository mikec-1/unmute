// Copyright (c) 2026 Unmute team. Written at Grok Build Hackathon Vienna on 18 December 2026.
//
// Runs in the browser: tracks the body with MediaPipe Holistic, draws the
// tracked points over the video and hands each finished sign to the caller.
// Camera frames never leave the device.
import { SignCutter, frameFeatures } from "./signMatcher";

export type EngineEvent = "ready" | "signing" | "retry" | "framing" | "error";
/** Called with an event, or with a finished sign sample (see signMatcher.toSample). */
export type EngineReport = (event: EngineEvent, sample?: number[]) => void;
/** In-progress sample while the hands are up, or null once the sign ends. */
export type LiveSample = (sample: number[] | null) => void;

/** How often to emit a partial sample. Full matching every frame is unnecessary. */
const LIVE_MATCH_MS = 160;

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/wasm"; // same version as the installed package
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/holistic_landmarker/holistic_landmarker/float16/latest/holistic_landmarker.task";

/** MediaPipe prints a harmless INFO line through console.error, which opens Next's dev error overlay. */
function quiet<T>(fn: () => T): T {
  const original = console.error;
  console.error = (...args: unknown[]) => {
    if (typeof args[0] === "string" && args[0].startsWith("INFO:")) return;
    original(...args);
  };
  try { return fn(); } finally { console.error = original; }
}

export async function startSignEngine(
  video: HTMLVideoElement,
  report: EngineReport,
  signal: AbortSignal,
  /** Asked every frame: draw the tracked points over the video or not. */
  showPoints: () => boolean = () => true,
  /** Partial sign, about every LIVE_MATCH_MS, so the camera can show matchPercent live. */
  onPartial: LiveSample = () => {},
): Promise<void> {
  const vision = await import("@mediapipe/tasks-vision");
  const fileset = await vision.FilesetResolver.forVisionTasks(WASM);
  if (signal.aborted) return;
  const tracker = await quiet(() => vision.HolisticLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL, delegate: "GPU" },
    runningMode: "VIDEO",
  }));
  if (signal.aborted) return tracker.close();

  // A canvas over the video with the same classes, so the mirror and crop match it.
  const canvas = document.createElement("canvas");
  canvas.className = video.className;
  canvas.style.cssText = "position:absolute;inset:0;pointer-events:none;opacity:1";
  video.after(canvas);
  const ctx = canvas.getContext("2d");
  const draw = ctx ? new vision.DrawingUtils(ctx) : null;

  const cutter = new SignCutter();
  let raf = 0;
  let lastTime = -1;
  let framed = true;
  let lastPartial = 0;
  let partialOpen = false;
  signal.addEventListener("abort", () => {
    cancelAnimationFrame(raf);
    canvas.remove();
    tracker.close();
  }, { once: true });

  const tick = () => {
    if (signal.aborted) return;
    raf = requestAnimationFrame(tick);
    if (video.readyState < 2 || video.currentTime === lastTime) return;
    lastTime = video.currentTime;
    const now = performance.now();
    let result;
    try {
      result = quiet(() => tracker.detectForVideo(video, now));
    } catch {
      return report("error");
    }
    const pose = result.poseLandmarks[0];
    const left = result.leftHandLandmarks[0];
    const right = result.rightHandLandmarks[0];

    if (ctx && draw && !showPoints()) ctx.clearRect(0, 0, canvas.width, canvas.height);
    else if (ctx && draw) {
      if (canvas.width !== video.videoWidth) canvas.width = video.videoWidth || 640;
      if (canvas.height !== video.videoHeight) canvas.height = video.videoHeight || 480;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // Faint: everything the tracker finds. Bright: the hands and shoulders the matcher reads.
      draw.drawLandmarks(result.faceLandmarks[0], { color: "rgba(255,255,255,0.3)", radius: 0.6, lineWidth: 0 });
      draw.drawConnectors(pose, vision.HolisticLandmarker.POSE_CONNECTIONS, { color: "rgba(255,255,255,0.45)", lineWidth: 2 });
      if (pose) draw.drawLandmarks([pose[11], pose[12]], { color: "#fbbf24", radius: 5 });
      for (const [hand, color] of [[left, "#f472b6"], [right, "#38bdf8"]] as const) {
        draw.drawConnectors(hand, vision.HolisticLandmarker.HAND_CONNECTIONS, { color, lineWidth: 3 });
        draw.drawLandmarks(hand, { color: "#ffffff", radius: 2.5, lineWidth: 0 });
      }
    }

    const frame = frameFeatures({ pose, left, right });
    if (Boolean(frame) !== framed) {
      framed = Boolean(frame);
      if (!cutter.signing) report(framed ? "ready" : "framing");
    }
    const cut = cutter.push(frame, now);
    if (cut === "start") report("signing");
    else if (cut === "short") report("retry");
    else if (cut) report("ready", cut);

    if (cutter.signing) {
      if (now - lastPartial >= LIVE_MATCH_MS) {
        lastPartial = now;
        const preview = cutter.preview();
        if (preview) {
          partialOpen = true;
          try { onPartial(preview); } catch { /* live percent is display-only */ }
        }
      }
    } else if (partialOpen) {
      partialOpen = false;
      try { onPartial(null); } catch { /* live percent is display-only */ }
    }
  };
  report("ready");
  tick();
}
