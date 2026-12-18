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
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[440px] flex-col border-l border-[var(--hairline)] bg-[var(--panel)] shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-[var(--hairline)] px-5 py-4">
              <div>
                <h2 className="font-display text-sm font-semibold tracking-tight text-[var(--ink)]">
                  Schedule &amp; Activity
                </h2>
                <p className="text-xs text-[var(--ink-muted)]">
                  Calendar, mail, and tool calls
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="flex h-8 w-8 items-center justify-center border border-[var(--hairline)] text-[var(--ink-muted)] transition hover:bg-[var(--canvas)] hover:text-[var(--ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex border-b border-[var(--hairline)] px-2">
              {(
                [
                  ["schedule", "Schedule", calendar.length, Calendar],
                  ["mail", "Mail", emails.length, Mail],
                  ["activity", "Tools", toolTraces.length, Activity],
                ] as const
              ).map(([id, label, count, Icon]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  className={`inline-flex flex-1 items-center justify-center gap-1.5 border-b-2 py-2.5 text-xs font-medium transition ${
                    tab === id
                      ? "border-[var(--ink)] text-[var(--ink)]"
                      : "border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label} ({count})
                </button>
              ))}
            </div>

            {/* Body */}
            <div className="studio-scroll flex-1 space-y-3 overflow-y-auto p-5">
              {tab === "schedule" &&
                calendar.map((ev) => (
                  <div
                    key={ev.id}
                    className={`flex items-start justify-between gap-3 border p-3.5 ${
                      ev.bookedByAgent
                        ? "border-[var(--live)]/30 bg-[var(--live)]/8"
                        : "border-[var(--hairline)] bg-[var(--canvas)]"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {ev.bookedByAgent ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--live)]" />
                        ) : (
                          <span className="h-2 w-2 shrink-0 bg-[var(--ink-muted)]" />
                        )}
                        <p className="text-xs font-semibold text-[var(--ink)]">
                          {ev.title}
                        </p>
                      </div>
                      <p className="tabular-nums mt-1 font-mono text-xs text-[var(--ink-muted)]">
                        {ev.date} · {ev.startTime}–{ev.endTime}
                      </p>
                      {ev.location && (
                        <p className="mt-1 text-xs text-[var(--ink-muted)]">
                          {ev.location}
                        </p>
                      )}
                      {ev.notes && (
                        <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                          {ev.notes}
                        </p>
                      )}
                      {ev.bookedByAgent && (
                        <span className="mt-2 inline-block text-[10px] font-semibold text-[var(--live)]">
                          Booked by Unmute
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => downloadIcs(ev)}
                      title="Download .ics calendar invite"
                      className="shrink-0 border border-[var(--hairline)] bg-[var(--panel)] p-2 text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
                    >
                      <Download className="h-4 w-4" />
                    </button>
                  </div>
                ))}

              {tab === "mail" &&
                (emails.length === 0 ? (
                  <p className="border border-dashed border-[var(--hairline)] bg-[var(--canvas)] p-4 text-xs text-[var(--ink-muted)]">
                    No confirmation emails yet. Once an appointment is booked,
                    Unmute sends a summary automatically.
                  </p>
                ) : (
                  emails.map((em) => (
                    <div
                      key={em.id}
                      className="border border-[var(--hairline)] bg-[var(--canvas)] p-4"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs font-semibold text-[var(--ink)]">
                          {em.subject}
                        </p>
                        <span
                          className={`shrink-0 px-2 py-0.5 text-[10px] font-semibold ${
                            em.provider === "resend" && em.status === "sent"
                              ? "bg-[var(--live)]/15 text-[var(--live)]"
                              : "border border-[var(--hairline)] text-[var(--ink-muted)]"
                          }`}
                        >
                          {em.provider === "resend" ? em.status : "Preview"}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-[var(--ink-muted)]">
                        To: {em.to}
                      </p>
                      <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-[var(--ink)]">
                        {em.body}
                      </p>
                    </div>
                  ))
                ))}

              {tab === "activity" &&
                (toolTraces.length === 0 ? (
                  <p className="border border-dashed border-[var(--hairline)] bg-[var(--canvas)] p-4 text-xs text-[var(--ink-muted)]">
                    No tool calls recorded yet.
                  </p>
                ) : (
                  [...toolTraces].reverse().map((trace) => (
                    <details
                      key={trace.id}
                      className="border border-[var(--hairline)] bg-[var(--canvas)] p-3.5 text-xs"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
                        <span className="flex items-center gap-2">
                          <span
                            className={`h-2 w-2 ${
                              trace.status === "success"
                                ? "bg-[var(--live)]"
                                : "bg-[var(--ink)]"
                            }`}
                          />
                          <code className="font-mono text-xs font-medium text-[var(--ink)]">
                            {trace.toolName}
                          </code>
                        </span>
                        <span className="tabular-nums font-mono text-[11px] text-[var(--ink-muted)]">
                          {trace.durationMs}ms
                        </span>
                      </summary>
                      <div className="mt-3 space-y-2 border-t border-[var(--hairline)] pt-2.5">
                        <div>
                          <p className="mb-1 font-mono text-[10px] text-[var(--ink-muted)]">
                            Arguments
                          </p>
                          <pre className="studio-scroll overflow-x-auto border border-[var(--hairline)] bg-[var(--panel)] p-2.5 font-mono text-[11px] text-[var(--ink)]">
                            {JSON.stringify(trace.args, null, 2)}
                          </pre>
                        </div>
                        <div>
                          <p className="mb-1 font-mono text-[10px] text-[var(--ink-muted)]">
                            Result
                          </p>
                          <pre className="studio-scroll overflow-x-auto border border-[var(--hairline)] bg-[var(--panel)] p-2.5 font-mono text-[11px] text-[var(--ink)]">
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
