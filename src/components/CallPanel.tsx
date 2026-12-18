"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  Mic,
  MicOff,
  Pencil,
  Radio,
  Sparkles,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { GESTURE_META } from "@/lib/gestureUtils";
import { DEMO_PRESETS } from "@/lib/presets";
import type { CallMessage, GestureKey } from "@/lib/types";
import type { PerceptStatus } from "@/lib/useLiveKitPercept";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface CallPanelProps {
  targetBusiness: string;
  goal: string;
  messages: CallMessage[];
  lastGuidance: string;
  suggestedSigns?: GestureKey[];
  busy: boolean;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  onSelectPreset: (presetId: string) => void;
  onChangeTargetBusiness: (val: string) => void;
  onChangeGoal: (val: string) => void;
  onSendReceptionistLine: (text: string) => void;
  onSendUserText: (text: string) => void;
  perceptConfigured: boolean;
  perceptStatus: PerceptStatus;
  perceptError: string | null;
  perceptMicEnabled: boolean;
  perceptCameraShared: boolean;
  perceptAgentJoined: boolean;
  onConnectPercept: () => void;
  onDisconnectPercept: () => void;
  onTogglePerceptMic: () => void;
  onTogglePerceptCamera: () => void;
}

const WAVE_BARS = [
  { id: 0, peak: 16, base: 5, duration: 0.9 },
  { id: 1, peak: 22, base: 6, duration: 0.7 },
  { id: 2, peak: 14, base: 4, duration: 1.05 },
  { id: 3, peak: 20, base: 6, duration: 0.8 },
  { id: 4, peak: 12, base: 5, duration: 0.95 },
];

function getPresetShortLabel(id: string, fallback: string): string {
  if (id === "doctor-huber") return "Dr. Huber";
  if (id === "figlmueller") return "Figlmüller";
  if (id === "heating-tech") return "WienTherm";
  return fallback;
}

export function CallPanel({
  targetBusiness,
  goal,
  messages,
  lastGuidance,
  suggestedSigns = [],
  busy,
  autoSpeak,
  onToggleAutoSpeak,
  onSelectPreset,
  onChangeTargetBusiness,
  onChangeGoal,
  onSendReceptionistLine,
  onSendUserText,
  perceptConfigured,
  perceptStatus,
  perceptError,
  perceptMicEnabled,
  perceptCameraShared,
  perceptAgentJoined,
  onConnectPercept,
  onDisconnectPercept,
  onTogglePerceptMic,
  onTogglePerceptCamera,
}: CallPanelProps) {
  const [micListening, setMicListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [composerTab, setComposerTab] = useState<"whisper" | "receptionist">(
    "receptionist"
  );
  const [composerText, setComposerText] = useState("");
  const [micError, setMicError] = useState<string | null>(null);
  const [showGoalEditor, setShowGoalEditor] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const mazedEmbedUrl = process.env.NEXT_PUBLIC_MAZED_EMBED_URL?.trim();

  useEffect(() => {
    const scroller = bottomRef.current?.parentElement;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [messages, interimText]);

  const stopMic = useCallback(() => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setMicListening(false);
    setInterimText("");
  }, []);

  const toggleMic = () => {
    if (micListening) {
      stopMic();
      return;
    }
    setMicError(null);
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setMicError(
        "Browser speech recognition unavailable here — use the simulator input below."
      );
      return;
    }

    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const text = res[0]?.transcript || "";
        if (res.isFinal) {
          const clean = text.trim();
          if (clean) onSendReceptionistLine(clean);
          setInterimText("");
        } else {
          interim += text;
        }
      }
      if (interim) setInterimText(interim);
    };
    rec.onerror = (ev) => {
      setMicError(`Mic error: ${ev.error}`);
      setMicListening(false);
    };
    rec.onend = () => {
      setMicListening(false);
    };
    rec.start();
    recognitionRef.current = rec;
    setMicListening(true);
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  useEffect(() => {
    if (perceptStatus === "connected" || perceptStatus === "connecting") {
      stopMic();
    }
  }, [perceptStatus, stopMic]);

  const activePreset = DEMO_PRESETS.find(
    (p) => p.targetBusiness === targetBusiness
  );

  const guidanceLower = lastGuidance.toLowerCase();
  const guidanceTone =
    guidanceLower.includes("conflict") ||
    guidanceLower.includes("busy") ||
    guidanceLower.includes("unavailable")
      ? "conflict"
      : guidanceLower.includes("booked") ||
          guidanceLower.includes("confirmed")
        ? "confirmed"
        : "neutral";

  const waveformActive =
    (perceptStatus === "connected" && perceptMicEnabled) || micListening;

  const handleComposerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = composerText.trim();
    if (!clean || busy) return;
    if (composerTab === "receptionist") {
      if (perceptStatus === "connecting") return;
      onSendReceptionistLine(clean);
    } else {
      onSendUserText(clean);
    }
    setComposerText("");
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col gap-4 rounded-3xl border border-stone-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_32px_-16px_rgba(20,20,19,0.1)]"
    >
      {/* Scenario Selector + Collapsible Goal Summary */}
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-[#F3F1EC] p-1">
            {DEMO_PRESETS.map((p) => {
              const active = p.targetBusiness === targetBusiness;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPreset(p.id)}
                  className={`relative rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "text-[#141413]"
                      : "text-[#63615C] hover:text-[#141413]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="preset-pill"
                      transition={{
                        type: "spring",
                        stiffness: 420,
                        damping: 32,
                      }}
                      className="absolute inset-0 rounded-full bg-white shadow-xs"
                    />
                  )}
                  <span className="relative z-10">
                    {getPresetShortLabel(p.id, p.label)}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowGoalEditor((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#63615C] transition hover:bg-[#F3F1EC] hover:text-[#141413]"
          >
            <Pencil className="h-3 w-3" />
            <span>{showGoalEditor ? "Close" : "Edit goal"}</span>
            <ChevronDown
              className={`h-3 w-3 transition-transform duration-200 ${
                showGoalEditor ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>

        {/* Quiet Goal Summary Line */}
        <div className="flex items-baseline justify-between gap-2 px-1">
          <p className="truncate text-xs text-[#63615C]">
            <span className="font-semibold text-[#141413]">
              {targetBusiness}
            </span>
            {" — "}
            {goal}
          </p>
        </div>

        <AnimatePresence>
          {showGoalEditor && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden"
            >
              <div className="space-y-2 rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-3">
                <input
                  type="text"
                  value={targetBusiness}
                  onChange={(e) => onChangeTargetBusiness(e.target.value)}
                  placeholder="Business or doctor name"
                  className="w-full rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-medium text-[#141413] focus:border-[#141413] focus:outline-none"
                />
                <textarea
                  value={goal}
                  onChange={(e) => onChangeGoal(e.target.value)}
                  rows={2}
                  placeholder="Goal for this call"
                  className="w-full resize-none rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs text-[#141413] focus:border-[#141413] focus:outline-none"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Voice Bridge Studio Bar (Percept-1 LiveKit + Acoustic Waveform) */}
      <div className="rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-3">
            {/* Animated Acoustic Waveform */}
            <div
              className="flex h-8 w-10 items-center justify-center gap-[3px] rounded-xl bg-[#141413] px-2"
              aria-hidden="true"
            >
              {WAVE_BARS.map((bar) => (
                <motion.span
                  key={bar.id}
                  animate={
                    waveformActive
                      ? {
                          height: [bar.base, bar.peak, bar.base + 2, bar.base],
                        }
                      : { height: 4 }
                  }
                  transition={
                    waveformActive
                      ? {
                          repeat: Infinity,
                          duration: bar.duration,
                          ease: "easeInOut",
                        }
                      : { duration: 0.25 }
                  }
                  className={`w-[2.5px] rounded-full ${
                    perceptStatus === "connected"
                      ? "bg-emerald-400"
                      : micListening
                        ? "bg-amber-400"
                        : "bg-stone-400"
                  }`}
                />
              ))}
            </div>

            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-semibold text-[#141413]">
                  Mazed Percept-1
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    perceptStatus === "connected"
                      ? perceptAgentJoined
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                      : perceptStatus === "connecting"
                        ? "bg-amber-100 text-amber-800"
                        : "bg-stone-200/70 text-[#63615C]"
                  }`}
                >
                  {perceptStatus === "connected"
                    ? perceptAgentJoined
                      ? "Agent Active"
                      : "Waiting for agent.py…"
                    : perceptStatus === "connecting"
                      ? "Connecting…"
                      : perceptConfigured
                        ? "Standby"
                        : "Needs LiveKit Keys"}
                </span>
              </div>
              <p className="text-[11px] text-[#63615C]">
                {perceptStatus === "connected"
                  ? "Audio + vision bridged in real time"
                  : "Connect for live voice, or use browser fallback"}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {perceptStatus === "connected" ? (
              <>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={onTogglePerceptMic}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    perceptMicEnabled
                      ? "bg-emerald-600 text-white"
                      : "border border-stone-200 bg-white text-[#63615C]"
                  }`}
                >
                  {perceptMicEnabled ? (
                    <>
                      <Mic className="h-3.5 w-3.5" /> Mic
                    </>
                  ) : (
                    <>
                      <MicOff className="h-3.5 w-3.5" /> Muted
                    </>
                  )}
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={onTogglePerceptCamera}
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-medium transition ${
                    perceptCameraShared
                      ? "bg-amber-500 text-white"
                      : "border border-stone-200 bg-white text-[#141413] hover:bg-stone-100"
                  }`}
                >
                  {perceptCameraShared ? (
                    <>
                      <Video className="h-3.5 w-3.5" /> Vision On
                    </>
                  ) : (
                    <>
                      <VideoOff className="h-3.5 w-3.5" /> Share Cam
                    </>
                  )}
                </motion.button>

                <button
                  type="button"
                  onClick={onDisconnectPercept}
                  className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100"
                >
                  Disconnect
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={toggleMic}
                  title="Listen via browser mic"
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-medium transition ${
                    micListening
                      ? "bg-rose-600 text-white"
                      : "border border-stone-200 bg-white text-[#141413] hover:bg-stone-100"
                  }`}
                >
                  {micListening ? (
                    <>
                      <MicOff className="h-3.5 w-3.5" /> Stop Mic
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" /> Mic
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onToggleAutoSpeak}
                  title="Browser TTS for local fallback"
                  className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#63615C] transition hover:text-[#141413]"
                >
                  {autoSpeak ? (
                    <Volume2 className="h-3.5 w-3.5 text-[#141413]" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                </button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  disabled={perceptStatus === "connecting"}
                  onClick={onConnectPercept}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#141413] px-3.5 py-1.5 text-xs font-semibold text-[#FAF9F6] transition hover:bg-[#2a2a28] disabled:opacity-50"
                >
                  <Radio className="h-3.5 w-3.5" />
                  {perceptStatus === "connecting"
                    ? "Connecting…"
                    : "Connect Percept-1"}
                </motion.button>
              </>
            )}
          </div>
        </div>

        {mazedEmbedUrl && (
          <iframe
            src={mazedEmbedUrl}
            allow="microphone; camera"
            className="mt-2.5 h-32 w-full rounded-xl border border-stone-200"
            title="Mazed Voice Embed"
          />
        )}

        {(perceptError || micError) && (
          <p className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-800">
            {perceptError || micError}
          </p>
        )}
      </div>

      {/* Hero Live Coaching Card (Highest Priority Signal for Non-Verbal/Deaf User) */}
      <motion.div
        layout
        transition={{ duration: 0.25 }}
        className={`rounded-2xl border p-4 transition-colors ${
          guidanceTone === "conflict"
            ? "border-amber-200/90 bg-amber-50/85 text-amber-950"
            : guidanceTone === "confirmed"
              ? "border-emerald-200/90 bg-emerald-50/85 text-emerald-950"
              : "border-stone-200/80 bg-[#F7F6F2] text-[#141413]"
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest opacity-70">
            <Sparkles className="h-3 w-3" />
            Live Steering Cue
          </span>
          {guidanceTone === "conflict" && (
            <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-[10px] font-semibold text-amber-950">
              Schedule Conflict
            </span>
          )}
          {guidanceTone === "confirmed" && (
            <span className="rounded-full bg-emerald-200/70 px-2 py-0.5 text-[10px] font-semibold text-emerald-950">
              Confirmed
            </span>
          )}
        </div>

        <p className="mt-1.5 text-[15px] font-medium leading-snug">
          {lastGuidance}
        </p>

        {suggestedSigns.length > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider opacity-60">
              Next:
            </span>
            {suggestedSigns.map((s) => (
              <span
                key={s}
                className="inline-flex items-center gap-1 rounded-full border border-black/10 bg-white/80 px-2.5 py-0.5 text-[11px] font-medium text-[#141413] shadow-2xs"
              >
                <span>{GESTURE_META[s].emoji}</span>
                <span>{GESTURE_META[s].shortLabel}</span>
              </span>
            ))}
          </div>
        )}
      </motion.div>

      {/* Conversational Live Captions Feed */}
      <div className="studio-scroll flex min-h-[250px] max-h-[340px] flex-col gap-2.5 overflow-y-auto rounded-2xl border border-stone-200/70 bg-[#FAF9F6] p-3.5">
        {messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
            <p className="font-serif text-xl italic text-[#141413]">
              Ready when you are.
            </p>
            <p className="mt-1 max-w-[34ch] text-xs leading-relaxed text-[#63615C]">
              Connect Percept-1 above or click Start Local Call to begin
              checking availability and speaking live.
            </p>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {messages.map((m) => {
              if (m.speaker === "system") {
                return (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="py-1 text-center font-mono text-[10px] text-[#63615C]"
                  >
                    {m.text}
                  </motion.div>
                );
              }

              if (m.speaker === "user_sign") {
                return (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, scale: 0.96, y: 4 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ duration: 0.18 }}
                    className="flex justify-center"
                  >
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-stone-200 bg-white px-3 py-1 text-xs font-medium text-[#141413] shadow-2xs">
                      {m.gesture && (
                        <span>{GESTURE_META[m.gesture].emoji}</span>
                      )}
                      <span>{m.text}</span>
                    </span>
                  </motion.div>
                );
              }

              const isAgent = m.speaker === "agent";
              return (
                <motion.div
                  key={m.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                  className={`flex flex-col ${
                    isAgent ? "items-end" : "items-start"
                  }`}
                >
                  <div className="mb-1 flex items-center gap-1.5 px-1 text-[10px] font-medium text-[#63615C]">
                    <span>{isAgent ? "Unmute Agent" : "Receptionist"}</span>
                    {m.tone === "confirmed" && (
                      <span className="inline-flex items-center gap-0.5 text-emerald-700">
                        <CheckCircle2 className="h-3 w-3" /> Confirmed
                      </span>
                    )}
                  </div>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed ${
                      isAgent
                        ? "rounded-tr-sm bg-[#141413] text-[#FAF9F6]"
                        : "rounded-tl-sm border border-stone-200/80 bg-white text-[#141413]"
                    }`}
                  >
                    {m.text}
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}

        {interimText && (
          <div className="self-start rounded-2xl rounded-tl-sm border border-dashed border-stone-300 bg-white/60 px-3 py-2 text-xs italic text-[#63615C]">
            Hearing &ldquo;{interimText}&rdquo;
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Unified Studio Composer */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-full bg-[#F3F1EC] p-0.5">
            <button
              type="button"
              onClick={() => setComposerTab("receptionist")}
              className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                composerTab === "receptionist"
                  ? "bg-white text-[#141413] shadow-2xs"
                  : "text-[#63615C] hover:text-[#141413]"
              }`}
            >
              Simulate Receptionist
            </button>
            <button
              type="button"
              onClick={() => setComposerTab("whisper")}
              className={`rounded-full px-3 py-1 text-[11px] font-medium transition ${
                composerTab === "whisper"
                  ? "bg-white text-[#141413] shadow-2xs"
                  : "text-[#63615C] hover:text-[#141413]"
              }`}
            >
              Speak for Me
            </button>
          </div>

          {composerTab === "receptionist" && activePreset && (
            <button
              type="button"
              disabled={busy || perceptStatus === "connecting"}
              onClick={() =>
                onSendReceptionistLine(activePreset.sampleReceptionistLine)
              }
              className="rounded-full border border-stone-200 bg-[#FAF9F6] px-2.5 py-1 text-[11px] font-medium text-[#141413] transition hover:bg-[#F3F1EC] disabled:opacity-45"
            >
              Try sample offer
            </button>
          )}
        </div>

        <form
          onSubmit={handleComposerSubmit}
          className="flex items-center gap-2 rounded-2xl border border-stone-200 bg-[#FAF9F6] p-1.5 pl-3.5 focus-within:border-[#141413] focus-within:bg-white transition-colors"
        >
          <input
            type="text"
            value={composerText}
            onChange={(e) => setComposerText(e.target.value)}
            disabled={
              composerTab === "receptionist" && perceptStatus === "connecting"
            }
            placeholder={
              composerTab === "receptionist"
                ? perceptStatus === "connected"
                  ? "Type receptionist line to send to Percept-1…"
                  : "Receptionist says, e.g. 'We have 2 PM or 5 PM today'…"
                : "Type exact details (name, ÖGK number, instruction)…"
            }
            className="flex-1 bg-transparent text-xs text-[#141413] placeholder:text-stone-400 focus:outline-none"
          />
          <motion.button
            type="submit"
            whileTap={{ scale: 0.94 }}
            disabled={
              busy ||
              !composerText.trim() ||
              (composerTab === "receptionist" &&
                perceptStatus === "connecting")
            }
            aria-label="Send message"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#141413] text-[#FAF9F6] transition hover:bg-[#2a2a28] disabled:opacity-35"
          >
            <ArrowUp className="h-4 w-4" />
          </motion.button>
        </form>
      </div>
    </motion.section>
  );
}
