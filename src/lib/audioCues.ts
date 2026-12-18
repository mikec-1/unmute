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

const RECEPTIONIST_VOICE_PREFS = [
  "samantha",
  "karen",
  "moira",
  "tessa",
  "victoria",
  "google us english",
  "google uk english female",
];

const AGENT_VOICE_PREFS = [
  "daniel",
  "alex",
  "arthur",
  "reed",
  "aaron",
  "google uk english male",
];

function pickVoice(
  voices: SpeechSynthesisVoice[],
  preferredNames: string[],
  avoidVoice?: SpeechSynthesisVoice | null
): SpeechSynthesisVoice | null {
  const englishVoices = voices.filter((v) =>
    v.lang.toLowerCase().startsWith("en")
  );
  const pool = englishVoices.length > 0 ? englishVoices : voices;
  if (pool.length === 0) return null;

  for (const pref of preferredNames) {
    const match = pool.find(
      (v) =>
        v.name.toLowerCase().includes(pref) &&
        (!avoidVoice || v.name !== avoidVoice.name)
    );
    if (match) return match;
  }

  return (
    pool.find((v) => !avoidVoice || v.name !== avoidVoice.name) || pool[0]
  );
}

export function speakDemoTurns(
  turns: DemoTurn[],
  options: {
    enabled: boolean;
    onTurnStart?: (turn: DemoTurn, index: number) => void;
    onTurnEnd?: (turn: DemoTurn, index: number) => void;
    onAllDone?: () => void;
  }
): () => void {
  let cancelled = false;
  let activeTimer: ReturnType<typeof setTimeout> | null = null;
  const hasSpeech =
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof SpeechSynthesisUtterance !== "undefined";

  const clearActiveTimer = () => {
    if (activeTimer !== null) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
  };

  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    clearActiveTimer();
    if (hasSpeech) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore speech cancel errors
      }
    }
  };

  if (turns.length === 0) {
    const t = setTimeout(() => {
      if (!cancelled) options.onAllDone?.();
    }, 0);
    activeTimer = t;
    return cancel;
  }

  if (options.enabled && hasSpeech) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }

  const runVisualStep = (index: number) => {
    if (cancelled) return;
    if (index >= turns.length) {
      options.onAllDone?.();
      return;
    }
    const turn = turns[index];
    options.onTurnStart?.(turn, index);
    activeTimer = setTimeout(() => {
      if (cancelled) return;
      options.onTurnEnd?.(turn, index);
      runVisualStep(index + 1);
    }, 650);
  };

  if (!options.enabled || !hasSpeech) {
    runVisualStep(0);
    return cancel;
  }

  const voices = window.speechSynthesis.getVoices();
  const receptionistVoice = pickVoice(voices, RECEPTIONIST_VOICE_PREFS);
  const agentVoice = pickVoice(voices, AGENT_VOICE_PREFS, receptionistVoice);

  const runSpeechStep = (index: number) => {
    if (cancelled) return;
    if (index >= turns.length) {
      options.onAllDone?.();
      return;
    }

    const turn = turns[index];
    if (!turn.text.trim()) {
      runSpeechStep(index + 1);
      return;
    }

    options.onTurnStart?.(turn, index);

    let settled = false;
    const advance = () => {
      if (settled || cancelled) return;
      settled = true;
      clearActiveTimer();
      options.onTurnEnd?.(turn, index);
      runSpeechStep(index + 1);
    };

    const watchdogMs = Math.max(2800, turn.text.length * 85 + 1600);
    activeTimer = setTimeout(advance, watchdogMs);

    try {
      const utter = new SpeechSynthesisUtterance(turn.text);
      if (turn.speaker === "receptionist") {
        if (receptionistVoice) utter.voice = receptionistVoice;
        utter.pitch = 1.08;
        utter.rate = 1.02;
      } else {
        if (agentVoice) utter.voice = agentVoice;
        utter.pitch = 0.94;
        utter.rate = 1.0;
      }
      utter.onend = advance;
      utter.onerror = advance;
      window.speechSynthesis.speak(utter);
    } catch {
      advance();
    }
  };

  runSpeechStep(0);
  return cancel;
}
