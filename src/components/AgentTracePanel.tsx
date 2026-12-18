"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  Calendar,
  CheckCircle2,
  Download,
  Mail,
  X,
} from "lucide-react";
import type {
  CalendarEvent,
  EmailArtifact,
  ToolTraceItem,
} from "@/lib/types";

interface AgentTracePanelProps {
  open: boolean;
  onClose: () => void;
  toolTraces: ToolTraceItem[];
  calendar: CalendarEvent[];
  emails: EmailArtifact[];
}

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

export function AgentTracePanel({
  open,
  onClose,
  toolTraces,
  calendar,
  emails,
}: AgentTracePanelProps) {
  const [tab, setTab] = useState<"schedule" | "mail" | "activity">("schedule");

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/15 backdrop-blur-[2px]"
          />

          {/* Slide-Over Studio Drawer */}
          <motion.aside
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 360, damping: 36 }}
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col border-l border-stone-200 bg-white shadow-2xl"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-stone-200/80 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold tracking-tight text-[#111110]">
                  Schedule &amp; Activity
                </h2>
                <p className="text-xs text-[#6B6963]">
                  Calendar slots, confirmation mail, and agent tool calls
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="flex h-8 w-8 items-center justify-center rounded-full border border-stone-200 text-[#6B6963] transition hover:bg-stone-100 hover:text-[#111110]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="border-b border-stone-200/70 px-5 py-2.5">
              <div className="grid grid-cols-3 rounded-xl bg-[#F3F1EC] p-1">
                <button
                  type="button"
                  onClick={() => setTab("schedule")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition ${
                    tab === "schedule"
                      ? "bg-white text-[#111110] shadow-2xs"
                      : "text-[#6B6963] hover:text-[#111110]"
                  }`}
                >
                  <Calendar className="h-3.5 w-3.5" />
                  <span>Schedule ({calendar.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab("mail")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition ${
                    tab === "mail"
                      ? "bg-white text-[#111110] shadow-2xs"
                      : "text-[#6B6963] hover:text-[#111110]"
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>Mail ({emails.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab("activity")}
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition ${
                    tab === "activity"
                      ? "bg-white text-[#111110] shadow-2xs"
                      : "text-[#6B6963] hover:text-[#111110]"
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span>Tools ({toolTraces.length})</span>
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="studio-scroll flex-1 space-y-3 overflow-y-auto p-5">
              {tab === "schedule" &&
                calendar.map((ev) => (
                  <div
                    key={ev.id}
                    className={`flex items-start justify-between gap-3 rounded-2xl border p-4 ${
                      ev.bookedByAgent
                        ? "border-emerald-200 bg-[#F3FBF6]"
                        : "border-stone-200/80 bg-[#FAF9F6]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {ev.bookedByAgent ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
                        ) : (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-stone-400" />
                        )}
                        <p className="text-xs font-semibold text-[#111110]">
                          {ev.title}
                        </p>
                      </div>
                      <p className="tabular-nums mt-1 font-mono text-xs text-[#6B6963]">
                        {ev.date} · {ev.startTime}–{ev.endTime}
                      </p>
                      {ev.location && (
                        <p className="mt-1 text-xs text-[#6B6963]">
                          {ev.location}
                        </p>
                      )}
                      {ev.notes && (
                        <p className="mt-1 text-[11px] text-[#6B6963]">
                          {ev.notes}
                        </p>
                      )}
                      {ev.bookedByAgent && (
                        <span className="mt-2 inline-block rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                          Booked by Unmute
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => downloadIcs(ev)}
                      title="Download .ics calendar invite"
                      className="shrink-0 rounded-xl border border-stone-200 bg-white p-2 text-[#6B6963] transition hover:border-stone-300 hover:text-[#111110]"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  </div>
                ))}

              {tab === "mail" &&
                (emails.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-stone-200 bg-[#FAF9F6] p-4 text-xs text-[#6B6963]">
                    No confirmation emails yet. Once an appointment is booked,
                    Unmute sends a summary automatically.
                  </p>
                ) : (
                  emails.map((em) => (
                    <div
                      key={em.id}
                      className="rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-[#111110]">
                          {em.subject}
                        </p>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            em.provider === "resend" && em.status === "sent"
                              ? "bg-emerald-100 text-emerald-800"
                              : "border border-stone-200 bg-white text-[#6B6963]"
                          }`}
                        >
                          {em.provider === "resend" ? em.status : "Preview"}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-[#6B6963]">
                        To: {em.to}
                      </p>
                      <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-[#111110]">
                        {em.body}
                      </p>
                    </div>
                  ))
                ))}

              {tab === "activity" &&
                (toolTraces.length === 0 ? (
                  <p className="rounded-2xl border border-dashed border-stone-200 bg-[#FAF9F6] p-4 text-xs text-[#6B6963]">
                    No tool calls recorded yet.
                  </p>
                ) : (
                  [...toolTraces].reverse().map((trace) => (
                    <details
                      key={trace.id}
                      className="rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-3.5 text-xs"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <span
                            className={`h-2 w-2 rounded-full ${
                              trace.status === "success"
                                ? "bg-emerald-500"
                                : "bg-rose-500"
                            }`}
                          />
                          <code className="font-mono text-xs font-medium text-[#111110]">
                            {trace.toolName}
                          </code>
                        </span>
                        <span className="tabular-nums font-mono text-[11px] text-[#6B6963]">
                          {trace.durationMs}ms
                        </span>
                      </summary>
                      <div className="mt-3 space-y-2 border-t border-stone-200/80 pt-2.5">
                        <div>
                          <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[#6B6963]">
                            Arguments
                          </p>
                          <pre className="studio-scroll overflow-x-auto rounded-xl border border-stone-200/80 bg-white p-2.5 font-mono text-[11px] text-[#111110]">
                            {JSON.stringify(trace.args, null, 2)}
                          </pre>
                        </div>
                        <div>
                          <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[#6B6963]">
                            Result
                          </p>
                          <pre className="studio-scroll overflow-x-auto rounded-xl border border-stone-200/80 bg-white p-2.5 font-mono text-[11px] text-[#111110]">
                            {JSON.stringify(trace.result, null, 2)}
                          </pre>
                        </div>
                      </div>
                    </details>
                  ))
                ))}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
