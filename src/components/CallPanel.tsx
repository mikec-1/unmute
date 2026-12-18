"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  ArrowUp,
  Calendar,
  CheckCircle2,
  Download,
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

export type CallActionStatus = "idle" | "booking" | "emailing";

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
  /** Live caption line (interim + latest agent/line speech) */
  liveCaption?: string | null;
  liveCaptionSpeaker?: "agent" | "receptionist" | null;
  /** True while Unmute / agent audio is in progress */
  agentSpeaking?: boolean;
  /** High-stakes tool progress */
  actionStatus?: CallActionStatus;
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
  liveCaption = null,
  liveCaptionSpeaker = null,
  agentSpeaking = false,
  actionStatus = "idle",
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
  }, [messages, interimText, bookedEvents.length, emails.length, liveCaption]);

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

  return (
    <section className="flex h-full flex-col bg-[var(--panel)]">
      <div className="border-b border-[var(--hairline)] px-4 py-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium text-[var(--ink-muted)]">
              On the line
            </p>
            <div className="mt-0.5 flex items-center gap-2">
              <h2 className="font-display truncate text-xl font-semibold tracking-tight text-[var(--ink)]">
                {targetBusiness}
              </h2>
              <button
                type="button"
                onClick={() => setShowGoalEditor((v) => !v)}
                title="Edit call target & goal"
                className="p-1 text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
              >
                <Pencil className="h-3 w-3" strokeWidth={1.75} />
              </button>
            </div>
            <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
              {isLive ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 bg-[var(--live)]" />
                  <span className="tabular-nums font-mono text-[11px] font-medium text-[var(--live)]">
                    {elapsedLabel}
                  </span>
                  <span className="text-[var(--ink-muted)]">· {goal}</span>
                </span>
              ) : (
                goal
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {perceptStatus === "connected" ? (
              <>
                <span
                  className={`px-2 py-1 text-[11px] font-medium ${
                    perceptAgentJoined
                      ? "bg-[var(--live)]/10 text-[var(--live)]"
                      : "bg-[var(--ink)]/10 text-[var(--ink-muted)]"
                  }`}
                >
                  {perceptAgentJoined ? "Live" : "Connecting…"}
                </span>
                <button
                  type="button"
                  onClick={onTogglePerceptMic}
                  className={`inline-flex items-center gap-1 border px-2 py-1.5 text-xs font-medium transition ${
                    perceptMicEnabled
                      ? "border-[var(--hairline)] text-[var(--ink)] hover:bg-[var(--canvas)]"
                      : "border-[var(--ink)] bg-[var(--ink)] text-white"
                  }`}
                >
                  {perceptMicEnabled ? (
                    <Mic className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <MicOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onTogglePerceptCamera}
                  className={`inline-flex items-center gap-1 border px-2 py-1.5 text-xs font-medium transition ${
                    perceptCameraShared
                      ? "border-[var(--ink)]/40 bg-[var(--ink)]/8 text-[var(--ink)]"
                      : "border-[var(--hairline)] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  {perceptCameraShared ? (
                    <Video className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <VideoOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`inline-flex items-center gap-1.5 border px-2.5 py-1.5 text-xs font-medium transition ${
                    micListening
                      ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                      : "border-[var(--hairline)] text-[var(--ink)] hover:bg-[var(--canvas)]"
                  }`}
                >
                  {micListening ? (
                    <>
                      <MicOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Stop
                    </>
                  ) : (
                    <>
                      <Mic className="h-3.5 w-3.5" strokeWidth={1.75} />
                      Mic
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onToggleAutoSpeak}
                  title="Toggle browser spoken voice for local fallback"
                  className="inline-flex h-8 w-8 items-center justify-center border border-[var(--hairline)] text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
                >
                  {autoSpeak ? (
                    <Volume2 className="h-3.5 w-3.5 text-[var(--ink)]" />
                  ) : (
                    <VolumeX className="h-3.5 w-3.5" />
                  )}
                </button>
              </>
            )}
          </div>
        </div>

        <AnimatePresence>
          {showGoalEditor && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16 }}
              className="overflow-hidden"
            >
              <div className="mt-3 grid grid-cols-1 gap-2 border border-[var(--hairline)] bg-[var(--canvas)] p-2.5">
                <input
                  type="text"
                  value={targetBusiness}
                  onChange={(e) => onChangeTargetBusiness(e.target.value)}
                  placeholder="Business or doctor"
                  className="border border-[var(--hairline)] bg-[var(--panel)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--ink)]"
                />
                <input
                  type="text"
                  value={goal}
                  onChange={(e) => onChangeGoal(e.target.value)}
                  placeholder="Goal for this call"
                  className="border border-[var(--hairline)] bg-[var(--panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--ink)]"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {(perceptError || micError) && (
          <p className="mt-2 border border-[var(--ink)] bg-[var(--ink)] px-2.5 py-1.5 text-xs text-white">
            {perceptError || micError}
          </p>
        )}
      </div>

      <div
        className={`flex flex-wrap items-start justify-between gap-2 border-b px-4 py-2.5 text-xs ${
          guidanceTone === "conflict"
            ? "border-[var(--ink)]/25 bg-[var(--ink)]/8 text-[var(--ink)]"
            : guidanceTone === "confirmed"
              ? "border-[var(--ink)]/20 bg-white text-[var(--ink)]"
              : "border-[var(--hairline)] bg-[var(--canvas)] text-[var(--ink)]"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {guidanceTone === "conflict" ? (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : guidanceTone === "confirmed" ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
          )}
          <div className="min-w-0">
            <p className="text-sm font-semibold leading-snug">{lastGuidance}</p>
            {suggestedSigns.length > 0 && (
              <p className="mt-1 text-[11px] text-current/70">
                {suggestedSigns
                  .slice(0, 3)
                  .map((s) => CLEAN_SIGN_NAMES[s])
                  .join(" · ")}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenScheduleDrawer}
          className="shrink-0 text-[11px] font-semibold underline decoration-current/25 underline-offset-4 hover:decoration-current/60"
        >
          Schedule
        </button>
      </div>

      {(agentSpeaking || actionStatus !== "idle" || liveCaption) && (
        <div
          className="border-b border-[var(--ink)] bg-[var(--ink)] px-4 py-3 text-white"
          aria-live="polite"
          aria-atomic="true"
        >
          <div className="flex flex-wrap items-center gap-2">
            {agentSpeaking && (
              <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--tally)]">
                <span className="tally-live h-2 w-2 bg-[var(--tally)]" />
                Unmute speaking
              </span>
            )}
            {actionStatus === "booking" && (
              <span className="inline-flex items-center gap-1.5 bg-[var(--tally)] px-2 py-0.5 text-xs font-bold text-[var(--booth)]">
                Booking…
              </span>
            )}
            {actionStatus === "emailing" && (
              <span className="inline-flex items-center gap-1.5 bg-[var(--tally)] px-2 py-0.5 text-xs font-bold text-[var(--booth)]">
                Sending email…
              </span>
            )}
          </div>
          {liveCaption && (
            <p className="mt-1.5 text-base font-medium leading-snug sm:text-lg">
              <span className="mr-2 font-mono text-[10px] font-normal uppercase tracking-wider text-white/50">
                {liveCaptionSpeaker === "receptionist" ? "Line" : "Unmute"}
              </span>
              {liveCaption}
            </p>
          )}
        </div>
      )}

      <div className="studio-scroll flex-1 space-y-0 overflow-y-auto px-4 py-3">
        {messages.length === 0 && bookedEvents.length === 0 && emails.length === 0 ? (
          <div className="flex h-full min-h-[160px] flex-col justify-center py-8">
            <p className="text-xs text-[var(--ink-muted)]">No activity yet</p>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((m) => {
              if (m.speaker === "system") {
                return (
                  <p
                    key={m.id}
                    className="font-mono text-[11px] text-[var(--ink-muted)]"
                  >
                    {m.text}
                  </p>
                );
              }

              if (m.speaker === "user_sign") {
                return (
                  <div
                    key={m.id}
                    className="border-l-2 border-[var(--tally)] pl-3 py-0.5"
                  >
                    <p className="font-mono text-[10px] text-[var(--ink-muted)]">
                      You
                    </p>
                    <p className="text-sm text-[var(--ink)]">
                      {m.gesture ? CLEAN_SIGN_NAMES[m.gesture] : m.text}
                      {m.gesture && m.text ? (
                        <span className="text-[var(--ink-muted)]">
                          {" "}
                          — {m.text}
                        </span>
                      ) : null}
                    </p>
                  </div>
                );
              }

              const isAgent = m.speaker === "agent";
              return (
                <div
                  key={m.id}
                  className={`border-l-2 pl-3 py-0.5 ${
                    isAgent
                      ? "border-[var(--ink)]"
                      : "border-[var(--hairline)]"
                  }`}
                >
                  <p className="font-mono text-[10px] text-[var(--ink-muted)]">
                    {isAgent ? "Unmute" : "Line"}
                  </p>
                  <p className="text-sm leading-relaxed text-[var(--ink)]">
                    {m.text}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {interimText && (
          <div className="mt-3 border-l-2 border-dashed border-[var(--hairline)] pl-3">
            <p className="font-mono text-[10px] text-[var(--ink-muted)]">
              {targetBusiness} · listening
            </p>
            <p className="text-sm italic text-[var(--ink-muted)]">{interimText}</p>
          </div>
        )}

        {bookedEvents.map((ev) => (
          <div
            key={`inline-${ev.id}`}
            className="mt-3 flex items-start justify-between gap-3 border border-[var(--live)]/30 bg-[var(--live)]/8 p-3"
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--ink)]">{ev.title}</p>
              <p className="tabular-nums mt-0.5 font-mono text-[11px] text-[var(--live)]">
                {ev.date} · {ev.startTime}–{ev.endTime}
              </p>
            </div>
            <button
              type="button"
              onClick={() => downloadIcs(ev)}
              className="inline-flex shrink-0 items-center gap-1 border border-[var(--live)]/30 bg-[var(--panel)] px-2 py-1 text-[11px] font-medium text-[var(--ink)]"
            >
              <Download className="h-3 w-3" />
              .ics
            </button>
          </div>
        ))}

        {emails.map((em) => (
          <div
            key={`inline-${em.id}`}
            className="mt-3 flex items-start justify-between gap-3 border border-[var(--hairline)] bg-[var(--canvas)] p-3"
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[var(--ink)]">{em.subject}</p>
              <p className="font-mono text-[10px] text-[var(--ink-muted)]">
                To {em.to}
              </p>
            </div>
            <span className="shrink-0 text-[10px] font-medium text-[var(--ink-muted)]">
              {em.provider === "resend" ? em.status : "Preview"}
            </span>
          </div>
        ))}

        {toolTraces.length > 0 && (
          <button
            type="button"
            onClick={onOpenScheduleDrawer}
            className="mt-3 text-left font-mono text-[10px] text-[var(--ink-muted)] underline decoration-[var(--hairline)] underline-offset-4 hover:text-[var(--ink)]"
          >
            {toolTraces.length} action{toolTraces.length === 1 ? "" : "s"} logged
          </button>
        )}

        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          const clean = receptionistInput.trim();
          if (!clean || busy || perceptStatus === "connecting") return;
          onSendReceptionistLine(clean);
          setReceptionistInput("");
        }}
        className="flex flex-wrap items-center gap-1.5 border-t border-[var(--hairline)] px-4 py-2"
      >
        <input
          type="text"
          value={receptionistInput}
          onChange={(e) => setReceptionistInput(e.target.value)}
          disabled={perceptStatus === "connecting"}
          placeholder="Incoming line…"
          className="min-w-[140px] flex-1 border-0 bg-transparent px-0 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
        />
        {activePreset && (
          <button
            type="button"
            disabled={busy || perceptStatus === "connecting"}
            onClick={() =>
              onSendReceptionistLine(activePreset.sampleReceptionistLine)
            }
            title={activePreset.sampleReceptionistLine}
            className="text-[11px] font-medium text-[var(--ink-muted)] transition hover:text-[var(--ink)] disabled:opacity-45"
          >
            Suggest
          </button>
        )}
        <button
          type="submit"
          disabled={
            busy ||
            perceptStatus === "connecting" ||
            !receptionistInput.trim()
          }
          aria-label="Send incoming line"
          className="flex h-7 w-7 items-center justify-center bg-[var(--ink)] text-white transition hover:opacity-90 disabled:opacity-30"
        >
          <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </form>
    </section>
  );
}
