"use client";

export interface DemoTurn {
  speaker: "receptionist" | "agent";
  text: string;
}

function createAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = w.AudioContext || w.webkitAudioContext;
  if (!Ctor) return null;
  try {
    const ctx = new Ctor();
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  } catch {
    return null;
  }
}

export function playDialRingtone(options?: {
  rings?: number;
  onEnded?: () => void;
}): () => void {
  const rings = Math.max(1, options?.rings ?? 2);
  let stopped = false;
  const timers: ReturnType<typeof setTimeout>[] = [];
  const ctx = createAudioContext();
  let masterGain: GainNode | null = null;
  const oscillators: OscillatorNode[] = [];

  const cleanup = () => {
    if (stopped) return;
    stopped = true;
    for (const id of timers) clearTimeout(id);
    timers.length = 0;

    if (ctx) {
      try {
        if (masterGain && ctx.state !== "closed") {
          const now = ctx.currentTime;
          masterGain.gain.cancelScheduledValues(now);
          masterGain.gain.setTargetAtTime(0, now, 0.015);
        }
        for (const osc of oscillators) {
          try {
            osc.stop(ctx.currentTime + 0.04);
          } catch {
            // ignore already-stopped oscillator
          }
        }
        setTimeout(() => {
          void ctx.close().catch(() => {});
        }, 60);
      } catch {
        // ignore audio context cleanup errors
      }
    }
  };

  if (!ctx) {
    const totalMs = rings * 1000;
    const t = setTimeout(() => {
      if (!stopped) options?.onEnded?.();
    }, totalMs);
    timers.push(t);
    return cleanup;
  }

  try {
    masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0, ctx.currentTime);
    masterGain.connect(ctx.destination);

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    osc1.type = "sine";
    osc2.type = "sine";
    osc1.frequency.setValueAtTime(440, ctx.currentTime);
    osc2.frequency.setValueAtTime(480, ctx.currentTime);
    osc1.connect(masterGain);
    osc2.connect(masterGain);
    osc1.start();
    osc2.start();
    oscillators.push(osc1, osc2);

    const pulseMs = 550;
    const pauseMs = 450;
    const cycleMs = pulseMs + pauseMs;
    const baseTime = ctx.currentTime + 0.02;

    for (let i = 0; i < rings; i++) {
      const start = baseTime + (i * cycleMs) / 1000;
      const onEnd = start + pulseMs / 1000;
      masterGain.gain.setValueAtTime(0, start);
      masterGain.gain.linearRampToValueAtTime(0.055, start + 0.015);
      masterGain.gain.setValueAtTime(0.055, Math.max(start + 0.015, onEnd - 0.015));
      masterGain.gain.linearRampToValueAtTime(0, onEnd);
    }

    const doneTimer = setTimeout(() => {
      cleanup();
      options?.onEnded?.();
    }, rings * cycleMs + 50);
    timers.push(doneTimer);
  } catch {
    cleanup();
  }

  return cleanup;
}

export function playConnectChime(): void {
  const ctx = createAudioContext();
  if (!ctx) return;

  try {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.connect(ctx.destination);

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.connect(gain);

    const now = ctx.currentTime + 0.01;
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.setValueAtTime(680, now + 0.06);

    gain.gain.linearRampToValueAtTime(0.045, now + 0.012);
    gain.gain.setValueAtTime(0.045, now + 0.1);
    gain.gain.linearRampToValueAtTime(0, now + 0.13);

    osc.start(now);
    osc.stop(now + 0.14);

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 220);
  } catch {
    try {
      void ctx.close();
    } catch {
      // ignore
    }
  }
}

/**
 * Show the demo call's turns one by one as captions, paced at reading speed.
 * Nothing is spoken here: Mazed is the only voice in Unmute, so the demo is
 * silent apart from its ring and connect sounds. Returns a cancel function.
 */
export function playDemoCaptions(
  turns: DemoTurn[],
  options: {
    onTurnStart?: (turn: DemoTurn, index: number) => void;
    onTurnEnd?: (turn: DemoTurn, index: number) => void;
    onAllDone?: () => void;
  }
): () => void {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const step = (index: number) => {
    if (cancelled) return;
    if (index >= turns.length) {
      options.onAllDone?.();
      return;
    }
    const turn = turns[index];
    if (!turn.text.trim()) {
      step(index + 1);
      return;
    }
    options.onTurnStart?.(turn, index);
    const words = turn.text.trim().split(/\s+/).length;
    const readMs = Math.min(7000, Math.max(1600, words * 320 + 600));
    timer = setTimeout(() => {
      if (cancelled) return;
      options.onTurnEnd?.(turn, index);
      step(index + 1);
    }, readMs);
  };

  timer = setTimeout(() => step(0), 0);
  return () => {
    cancelled = true;
    if (timer !== null) clearTimeout(timer);
  };
}
