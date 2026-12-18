"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  ArrowUp,
  Calendar,
  CheckCircle2,
  Download,
  Mail,
  Mic,
  MicOff,
  Pencil,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { DEMO_PRESETS } from "@/lib/presets";
import type {
  CalendarEvent,
  CallMessage,
  EmailArtifact,
  GestureKey,
  ToolTraceItem,
} from "@/lib/types";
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
  callActive: boolean;
  elapsedLabel: string;
  messages: CallMessage[];
  calendar: CalendarEvent[];
  emails: EmailArtifact[];
  toolTraces: ToolTraceItem[];
  lastGuidance: string;
  suggestedSigns?: GestureKey[];
  busy: boolean;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  onChangeTargetBusiness: (val: string) => void;
  onChangeGoal: (val: string) => void;
  onSendReceptionistLine: (text: string) => void;
  onOpenScheduleDrawer: () => void;
  perceptStatus: PerceptStatus;
  perceptError: string | null;
  perceptMicEnabled: boolean;
  perceptCameraShared: boolean;
  perceptAgentJoined: boolean;
  onTogglePerceptMic: () => void;
  onTogglePerceptCamera: () => void;
}

const CLEAN_SIGN_NAMES: Record<GestureKey, string> = {
  Thumb_Up: "Confirm",
  Thumb_Down: "Decline",
  Open_Palm: "5 PM",
  Closed_Fist: "Wait",
  Pointing_Up: "Option 1",
  Victory: "Ask ÖGK",
  ILoveYou: "Thanks",
  Fingers_1: "1 PM",
  Fingers_2: "2 PM",
  Fingers_3: "3 PM",
  Fingers_4: "4 PM",
  Fingers_5: "5 PM",
  Head_Nod: "Nod Yes",
  Head_Shake: "Shake No",
};

const MINI_WAVE = [
  { id: 0, peak: 12, base: 4, dur: 0.85 },
  { id: 1, peak: 16, base: 5, dur: 0.65 },
  { id: 2, peak: 10, base: 4, dur: 0.95 },
  { id: 3, peak: 14, base: 5, dur: 0.75 },
];

function downloadIcs(ev: CalendarEvent) {
  const dateCompact = ev.date.replace(/-/g, "");
  const startCompact = ev.startTime.replace(":", "") + "00";
  const endCompact = ev.endTime.replace(":", "") + "00";
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Unmute//Hackathon//EN",
    "BEGIN:VEVENT",
    `UID:${ev.id}@unmute.local`,
    `DTSTART:${dateCompact}T${startCompact}`,
    `DTEND:${dateCompact}T${endCompact}`,
    `SUMMARY:${ev.title}`,
    `LOCATION:${ev.location || "Vienna"}`,
    `DESCRIPTION:${ev.notes || "Booked autonomously by Unmute"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${ev.id}.ics`;
  a.click();
  URL.revokeObjectURL(url);
}

export function CallPanel({
  targetBusiness,
  goal,
  callActive,
  elapsedLabel,
  messages,
  calendar,
  emails,
  toolTraces,
  lastGuidance,
  suggestedSigns = [],
  busy,
  autoSpeak,
  onToggleAutoSpeak,
  onChangeTargetBusiness,
  onChangeGoal,
  onSendReceptionistLine,
  onOpenScheduleDrawer,
  perceptStatus,
  perceptError,
  perceptMicEnabled,
  perceptCameraShared,
  perceptAgentJoined,
  onTogglePerceptMic,
  onTogglePerceptCamera,
}: CallPanelProps) {
  const [micListening, setMicListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [receptionistInput, setReceptionistInput] = useState("");
  const [micError, setMicError] = useState<string | null>(null);
  const [showGoalEditor, setShowGoalEditor] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const bookedEvents = calendar.filter((ev) => ev.bookedByAgent);

  useEffect(() => {
    const scroller = bottomRef.current?.parentElement;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [messages, interimText, bookedEvents.length, emails.length]);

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

  const isLive = perceptStatus === "connected" || callActive;
  const waveActive =
    (perceptStatus === "connected" && perceptMicEnabled) || micListening;

  return (
    <section className="flex h-full flex-col bg-white">
      {/* Call Stage Header */}
      <div className="border-b border-stone-200/80 px-6 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {/* Miniature Acoustic Indicator */}
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center gap-[2.5px] rounded-xl bg-[#F3F1EC]"
              aria-hidden="true"
            >
              {MINI_WAVE.map((b) => (
                <motion.span
                  key={b.id}
                  animate={
                    waveActive
                      ? { height: [b.base, b.peak, b.base + 1, b.base] }
                      : { height: 4 }
                  }
                  transition={
                    waveActive
                      ? {
                          repeat: Infinity,
                          duration: b.dur,
                          ease: "easeInOut",
                        }
                      : { duration: 0.2 }
                  }
                  className={`w-[2.5px] rounded-full ${
                    perceptStatus === "connected"
                      ? "bg-[#15803D]"
                      : micListening
                        ? "bg-amber-600"
                        : "bg-stone-400"
                  }`}
                />
              ))}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-[15px] font-semibold tracking-tight text-[#111110]">
                  {targetBusiness}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowGoalEditor((v) => !v)}
                  title="Edit call target & goal"
                  className="rounded-md p-1 text-[#6B6963] transition hover:bg-[#F3F1EC] hover:text-[#111110]"
                >
                  <Pencil className="h-3 w-3" strokeWidth={1.75} />
                </button>
              </div>
              <p className="truncate text-xs text-[#6B6963]">
                {isLive ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#15803D]" />
                    <span className="tabular-nums font-mono text-[11px] font-medium text-[#15803D]">
                      {elapsedLabel}
                    </span>
                    <span>· {goal}</span>
                  </span>
                ) : (
                  <span>{goal}</span>
                )}
              </p>
            </div>
          </div>

          {/* Hardware Audio / Vision Controls */}
          <div className="flex items-center gap-1.5">
            {perceptStatus === "connected" ? (
              <>
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                    perceptAgentJoined
                      ? "bg-[#EEF9F1] text-[#15803D]"
                      : "bg-[#FEF7E6] text-[#B45309]"
                  }`}
                >
                  {perceptAgentJoined ? "Voice Agent Active" : "Joining room…"}
                </span>

                <button
                  type="button"
                  onClick={onTogglePerceptMic}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    perceptMicEnabled
                      ? "border-stone-200 bg-white text-[#111110] hover:bg-stone-50"
                      : "border-rose-200 bg-rose-50 text-rose-700"
                  }`}
                >
                  {perceptMicEnabled ? (
                    <>
                      <Mic className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Mic On</span>
                    </>
                  ) : (
                    <>
                      <MicOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Muted</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onTogglePerceptCamera}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    perceptCameraShared
                      ? "border-amber-200 bg-amber-50 text-amber-900"
                      : "border-stone-200 bg-white text-[#6B6963] hover:text-[#111110]"
                  }`}
                >
                  {perceptCameraShared ? (
                    <>
                      <Video className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Vision On</span>
                    </>
                  ) : (
                    <>
                      <VideoOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Share Cam</span>
                    </>
                  )}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                    micListening
                      ? "border-rose-200 bg-rose-50 text-rose-700"
                      : "border-stone-200 bg-white text-[#111110] hover:bg-stone-50"
                  }`}
                >
                  {micListening ? (
                    <>
                      <MicOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Stop Mic</span>
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Listen Mic</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onToggleAutoSpeak}
                  title="Toggle browser spoken voice for local fallback"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 bg-white text-[#6B6963] transition hover:text-[#111110]"
                >
                  {autoSpeak ? (
                    <Volume2 className="h-3.5 w-3.5 text-[#111110]" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Collapsible Target / Goal Editor */}
        <AnimatePresence>
          {showGoalEditor && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden"
            >
              <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-stone-200 bg-[#FAF9F6] p-3 sm:grid-cols-3">
                <input
                  type="text"
                  value={targetBusiness}
                  onChange={(e) => onChangeTargetBusiness(e.target.value)}
                  placeholder="Business or doctor"
                  className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-[#111110] focus:border-[#111110] focus:outline-none"
                />
                <input
                  type="text"
                  value={goal}
                  onChange={(e) => onChangeGoal(e.target.value)}
                  placeholder="Goal for this call"
                  className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs text-[#111110] focus:border-[#111110] focus:outline-none sm:col-span-2"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {(perceptError || micError) && (
          <p className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs text-rose-800">
            {perceptError || micError}
          </p>
        )}
      </div>

      {/* Pinned Calendar & Coaching Strip */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b px-6 py-2.5 text-xs transition-colors ${
          guidanceTone === "conflict"
            ? "border-amber-200/80 bg-[#FEF7E6] text-[#92400E]"
            : guidanceTone === "confirmed"
              ? "border-emerald-200/80 bg-[#EEF9F1] text-[#166534]"
              : "border-stone-200/70 bg-[#F7F6F3] text-[#111110]"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {guidanceTone === "conflict" ? (
            <AlertCircle className="h-4 w-4 shrink-0 text-[#B45309]" />
          ) : guidanceTone === "confirmed" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
          ) : (
            <Calendar className="h-4 w-4 shrink-0 text-[#6B6963]" />
          )}
          <p className="text-[13px] font-medium leading-snug">{lastGuidance}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {suggestedSigns.length > 0 && (
            <div className="hidden items-center gap-1 sm:flex">
              <span className="text-[10px] font-semibold uppercase tracking-wider opacity-60">
                Suggested:
              </span>
              {suggestedSigns.slice(0, 3).map((s) => (
                <span
                  key={s}
                  className="rounded-full border border-black/10 bg-white/80 px-2 py-0.5 text-[11px] font-medium text-[#111110]"
                >
                  {CLEAN_SIGN_NAMES[s]}
                </span>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={onOpenScheduleDrawer}
            className="text-[11px] font-semibold underline decoration-black/20 underline-offset-4 transition hover:decoration-black/60"
          >
            Schedule ({calendar.length})
          </button>
        </div>
      </div>

      {/* Chronological Call Transcript & Inline Outcomes */}
      <div className="studio-scroll flex-1 space-y-4 overflow-y-auto px-6 py-5">
        {messages.length === 0 && bookedEvents.length === 0 && emails.length === 0 ? (
          <div className="flex h-full min-h-[220px] flex-col items-center justify-center px-6 text-center">
            <p className="font-serif text-2xl italic text-[#111110]">
              Ready to speak for you.
            </p>
            <p className="mt-2 max-w-[42ch] text-xs leading-relaxed text-[#6B6963]">
              Start the call above. Everything{" "}
              <span className="font-medium text-[#111110]">
                {targetBusiness}
              </span>{" "}
              says appears on the left; everything Unmute relays for you appears
              on the right.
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
                    className="py-1 text-center font-mono text-[11px] text-[#6B6963]"
                  >
                    {m.text}
                  </motion.div>
                );
              }

              if (m.speaker === "user_sign") {
                return (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.16 }}
                    className="flex items-center gap-3 py-1"
                  >
                    <div className="h-px flex-1 bg-stone-200/70" />
                    <span className="text-[11px] font-medium text-[#6B6963]">
                      You relayed ·{" "}
                      <span className="text-[#111110]">
                        {m.gesture ? CLEAN_SIGN_NAMES[m.gesture] : m.text}
                      </span>
                    </span>
                    <div className="h-px flex-1 bg-stone-200/70" />
                  </motion.div>
                );
              }

              const isAgent = m.speaker === "agent";
              return (
                <motion.div
                  key={m.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
                  className={`flex flex-col ${
                    isAgent ? "items-end" : "items-start"
                  }`}
                >
                  <span className="mb-1 px-1 text-[11px] font-medium text-[#6B6963]">
                    {isAgent ? "Spoken for you" : targetBusiness}
                  </span>
                  <div
                    className={`max-w-[78%] rounded-2xl px-4 py-3 text-[14px] leading-relaxed ${
                      isAgent
                        ? "rounded-tr-sm bg-[#111110] text-white"
                        : "rounded-tl-sm bg-[#F3F2EE] text-[#111110]"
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
          <div className="flex flex-col items-start">
            <span className="mb-1 px-1 text-[11px] font-medium text-[#6B6963]">
              {targetBusiness} · listening
            </span>
            <div className="max-w-[78%] rounded-2xl rounded-tl-sm border border-dashed border-stone-300 bg-[#FAF9F6] px-4 py-2.5 text-sm italic text-[#6B6963]">
              {interimText}
            </div>
          </div>
        )}

        {/* Inline Autonomous Outcome Receipts (Calendar Booking + Confirmation Email) */}
        {bookedEvents.map((ev) => (
          <motion.div
            key={`inline-${ev.id}`}
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            className="mx-auto flex max-w-md items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-[#F3FBF6] p-3.5"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#111110]">
                  {ev.title}
                </p>
                <p className="tabular-nums mt-0.5 font-mono text-[11px] text-[#166534]">
                  {ev.date} · {ev.startTime}–{ev.endTime}
                </p>
                {ev.location && (
                  <p className="truncate text-[11px] text-[#6B6963]">
                    {ev.location}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => downloadIcs(ev)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111110] transition hover:bg-emerald-50"
            >
              <Download className="h-3 w-3" />
              <span>.ics</span>
            </button>
          </motion.div>
        ))}

        {emails.map((em) => (
          <motion.div
            key={`inline-${em.id}`}
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            className="mx-auto flex max-w-md items-start justify-between gap-3 rounded-2xl border border-stone-200 bg-[#FAF9F6] p-3.5"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <Mail className="mt-0.5 h-4 w-4 shrink-0 text-[#111110]" />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#111110]">
                  {em.subject}
                </p>
                <p className="font-mono text-[10px] text-[#6B6963]">
                  To {em.to}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-medium text-[#6B6963] border border-stone-200">
              {em.provider === "resend" ? em.status : "Preview"}
            </span>
          </motion.div>
        ))}

        {toolTraces.length > 0 && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={onOpenScheduleDrawer}
              className="rounded-full border border-stone-200/80 bg-[#FAF9F6] px-3 py-1 font-mono text-[10px] text-[#6B6963] transition hover:border-stone-300 hover:text-[#111110]"
            >
              {toolTraces.length} agent action
              {toolTraces.length === 1 ? "" : "s"} logged · Inspect
            </button>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Discrete Demo Testing Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const clean = receptionistInput.trim();
          if (!clean || busy || perceptStatus === "connecting") return;
          onSendReceptionistLine(clean);
          setReceptionistInput("");
        }}
        className="flex flex-wrap items-center gap-2 border-t border-stone-200/70 bg-[#FAFAF8] px-6 py-2.5"
      >
        <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#6B6963]">
          Test Caller
        </span>
        <input
          type="text"
          value={receptionistInput}
          onChange={(e) => setReceptionistInput(e.target.value)}
          disabled={perceptStatus === "connecting"}
          placeholder="Simulate receptionist speech (e.g. 'We have 2 PM or 5 PM today')…"
          className="min-w-[200px] flex-1 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs text-[#111110] placeholder:text-stone-400 focus:border-[#111110] focus:outline-none"
        />
        {activePreset && (
          <button
            type="button"
            disabled={busy || perceptStatus === "connecting"}
            onClick={() =>
              onSendReceptionistLine(activePreset.sampleReceptionistLine)
            }
            className="rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#111110] transition hover:bg-stone-100 disabled:opacity-45"
          >
            Sample offer
          </button>
        )}
        <button
          type="submit"
          disabled={
            busy ||
            perceptStatus === "connecting" ||
            !receptionistInput.trim()
          }
          aria-label="Send simulated receptionist line"
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#111110] text-white transition hover:bg-[#2a2a28] disabled:opacity-30"
        >
          <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </form>
    </section>
  );
}
