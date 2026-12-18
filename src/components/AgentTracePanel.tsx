"use client";

import {
  Activity,
  Calendar,
  CheckCircle2,
  Download,
  Mail,
  Wrench,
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
    "PRODID:-//SignRelay//Hackathon//EN",
    "BEGIN:VEVENT",
    `UID:${ev.id}@signrelay.local`,
    `DTSTART:${dateCompact}T${startCompact}`,
    `DTEND:${dateCompact}T${endCompact}`,
    `SUMMARY:${ev.title}`,
    `LOCATION:${ev.location || "Vienna"}`,
    `DESCRIPTION:${ev.notes || "Booked autonomously by SignRelay"}`,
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
    <section className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="h-5 w-5 text-sky-400" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-zinc-200">
            Autonomous Agent Actions
          </h2>
        </div>
        <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-300">
          {toolTraces.length} tool call{toolTraces.length === 1 ? "" : "s"}
        </span>
      </div>

      {/* Live Tool Execution Trace */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
          <Wrench className="h-3.5 w-3.5 text-sky-400" />
          <span>Grok Tool Trace</span>
        </div>

        <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
          {toolTraces.length === 0 ? (
            <p className="text-xs text-zinc-500">
              Tool calls (`lookup_business`, `check_calendar`,
              `book_calendar_event`, `send_confirmation_email`) appear here live.
            </p>
          ) : (
            [...toolTraces].reverse().map((trace) => (
              <details
                key={trace.id}
                className="rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-2 text-xs"
              >
                <summary className="flex cursor-pointer items-center justify-between gap-2 font-medium text-zinc-200">
                  <span className="flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        trace.status === "success"
                          ? "bg-emerald-400"
                          : "bg-rose-400"
                      }`}
                    />
                    <code>{trace.toolName}</code>
                  </span>
                  <span className="text-[10px] text-zinc-500">
                    {trace.durationMs}ms
                  </span>
                </summary>
                <div className="mt-2 space-y-1 text-[11px] text-zinc-400">
                  <p className="font-semibold text-zinc-300">Args:</p>
                  <pre className="overflow-x-auto rounded bg-zinc-950 p-1.5 text-[10px]">
                    {JSON.stringify(trace.args, null, 2)}
                  </pre>
                  <p className="font-semibold text-zinc-300">Result:</p>
                  <pre className="overflow-x-auto rounded bg-zinc-950 p-1.5 text-[10px]">
                    {JSON.stringify(trace.result, null, 2)}
                  </pre>
                </div>
              </details>
            ))
          )}
        </div>
      </div>

      {/* Calendar Schedule & Agent Bookings */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
          <Calendar className="h-3.5 w-3.5 text-emerald-400" />
          <span>Live Calendar</span>
        </div>
        <div className="max-h-44 space-y-2 overflow-y-auto pr-1">
          {calendar.map((ev) => (
            <div
              key={ev.id}
              className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                ev.bookedByAgent
                  ? "border-emerald-500/50 bg-emerald-500/10"
                  : "border-zinc-800 bg-zinc-900/70"
              }`}
            >
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-zinc-100">
                  {ev.bookedByAgent && (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  )}
                  <span>{ev.title}</span>
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {ev.date} • {ev.startTime}–{ev.endTime}
                  {ev.location ? ` • ${ev.location}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => downloadIcs(ev)}
                title="Download .ics calendar invite"
                className="shrink-0 rounded-md border border-zinc-700 bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800"
              >
                <Download className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Confirmation Emails */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-3">
        <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
          <Mail className="h-3.5 w-3.5 text-violet-400" />
          <span>Confirmation Emails</span>
        </div>
        <div className="max-h-36 space-y-2 overflow-y-auto pr-1">
          {emails.length === 0 ? (
            <p className="text-xs text-zinc-500">
              No emails sent yet. Once booked, Grok sends a confirmation
              automatically.
            </p>
          ) : (
            emails.map((em) => (
              <div
                key={em.id}
                className="rounded-lg border border-violet-500/30 bg-violet-500/10 p-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-violet-200">
                    {em.subject}
                  </span>
                  <span className="rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] uppercase text-zinc-300">
                    {em.provider === "resend" ? em.status : "demo preview"}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-zinc-400">To: {em.to}</p>
                <p className="mt-1 whitespace-pre-line text-[11px] text-zinc-300">
                  {em.body}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
