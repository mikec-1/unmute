"use client";

import { AnimatePresence, motion } from "motion/react";
import {
  Activity,
  Calendar,
  CheckCircle2,
  Download,
  Mail,
} from "lucide-react";
import type {
  CalendarEvent,
  EmailArtifact,
  ToolTraceItem,
} from "@/lib/types";

interface AgentTracePanelProps {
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
  toolTraces,
  calendar,
  emails,
}: AgentTracePanelProps) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
      className="flex flex-col gap-5 rounded-3xl border border-stone-200/80 bg-white p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_12px_32px_-16px_rgba(20,20,19,0.1)]"
    >
      {/* 1. Live Schedule */}
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-[#141413]" />
            <h2 className="text-sm font-semibold tracking-tight text-[#141413]">
              Live Schedule
            </h2>
          </div>
          <span className="tabular-nums rounded-full bg-[#F3F1EC] px-2 py-0.5 font-mono text-[10px] font-medium text-[#63615C]">
            {calendar.length} slots
          </span>
        </div>

        <div className="studio-scroll max-h-56 space-y-2 overflow-y-auto pr-0.5">
          <AnimatePresence initial={false}>
            {calendar.map((ev) => (
              <motion.div
                key={ev.id}
                layout
                initial={{ opacity: 0, y: 6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                className={`flex items-start justify-between gap-2.5 rounded-2xl border p-3 transition-colors ${
                  ev.bookedByAgent
                    ? "border-emerald-200 bg-emerald-50/75"
                    : "border-stone-200/70 bg-[#FAF9F6]"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {ev.bookedByAgent ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-stone-400" />
                    )}
                    <p className="truncate text-xs font-semibold text-[#141413]">
                      {ev.title}
                    </p>
                  </div>
                  <p className="tabular-nums mt-1 font-mono text-[11px] text-[#63615C]">
                    {ev.date} · {ev.startTime}–{ev.endTime}
                  </p>
                  {ev.location && (
                    <p className="mt-0.5 truncate text-[11px] text-[#63615C]">
                      {ev.location}
                    </p>
                  )}
                  {ev.bookedByAgent && (
                    <span className="mt-1.5 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                      Booked by Unmute
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => downloadIcs(ev)}
                  title="Download .ics calendar invite"
                  className="shrink-0 rounded-xl border border-stone-200 bg-white p-2 text-[#63615C] transition hover:border-stone-300 hover:text-[#141413]"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>

      <hr className="border-stone-200/70" />

      {/* 2. Confirmation Mail */}
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-[#141413]" />
            <h2 className="text-sm font-semibold tracking-tight text-[#141413]">
              Confirmation Mail
            </h2>
          </div>
          {emails.length > 0 && (
            <span className="tabular-nums rounded-full bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-800">
              {emails.length}
            </span>
          )}
        </div>

        <div className="studio-scroll max-h-40 space-y-2 overflow-y-auto pr-0.5">
          {emails.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-stone-200 bg-[#FAF9F6] px-3 py-3 text-xs text-[#63615C]">
              Confirmation email appears here automatically once a slot is
              booked.
            </p>
          ) : (
            <AnimatePresence initial={false}>
              {emails.map((em) => (
                <motion.div
                  key={em.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-[#141413]">
                      {em.subject}
                    </p>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        em.provider === "resend" && em.status === "sent"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-stone-200/80 text-[#63615C]"
                      }`}
                    >
                      {em.provider === "resend" ? em.status : "Preview"}
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-[#63615C]">
                    To: {em.to}
                  </p>
                  <p className="mt-1.5 line-clamp-3 whitespace-pre-line text-[11px] leading-relaxed text-[#63615C]">
                    {em.body}
                  </p>
                </motion.div>
              ))}
            </AnimatePresence>
          )}
        </div>
      </div>

      <hr className="border-stone-200/70" />

      {/* 3. Autonomous Tool Activity */}
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#141413]" />
            <h2 className="text-sm font-semibold tracking-tight text-[#141413]">
              Agent Activity
            </h2>
          </div>
          <span className="tabular-nums rounded-full bg-[#F3F1EC] px-2 py-0.5 font-mono text-[10px] font-medium text-[#63615C]">
            {toolTraces.length} {toolTraces.length === 1 ? "call" : "calls"}
          </span>
        </div>

        <div className="studio-scroll max-h-52 space-y-2 overflow-y-auto pr-0.5">
          {toolTraces.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-stone-200 bg-[#FAF9F6] px-3 py-3 text-xs text-[#63615C]">
              Live tool executions (calendar checks, bookings, coaching cues)
              stream here.
            </p>
          ) : (
            [...toolTraces].reverse().map((trace) => (
              <details
                key={trace.id}
                className="group rounded-2xl border border-stone-200/70 bg-[#FAF9F6] px-3 py-2 text-xs transition hover:border-stone-300"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        trace.status === "success"
                          ? "bg-emerald-500"
                          : "bg-rose-500"
                      }`}
                    />
                    <code className="truncate font-mono text-[11px] font-medium text-[#141413]">
                      {trace.toolName}
                    </code>
                  </span>
                  <span className="tabular-nums shrink-0 font-mono text-[10px] text-[#63615C]">
                    {trace.durationMs}ms
                  </span>
                </summary>
                <div className="mt-2.5 space-y-2 border-t border-stone-200/70 pt-2">
                  <div>
                    <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[#63615C]">
                      Args
                    </p>
                    <pre className="studio-scroll overflow-x-auto rounded-xl border border-stone-200/70 bg-white p-2 font-mono text-[10px] text-[#141413]">
                      {JSON.stringify(trace.args, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <p className="mb-1 font-mono text-[10px] uppercase tracking-wider text-[#63615C]">
                      Result
                    </p>
                    <pre className="studio-scroll overflow-x-auto rounded-xl border border-stone-200/70 bg-white p-2 font-mono text-[10px] text-[#141413]">
                      {JSON.stringify(trace.result, null, 2)}
                    </pre>
                  </div>
                </div>
              </details>
            ))
          )}
        </div>
      </div>
    </motion.section>
  );
}
