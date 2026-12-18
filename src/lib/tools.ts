import type OpenAI from "openai";
import { Resend } from "resend";
import { getTodayISO, VIENNA_BUSINESS_DIRECTORY } from "./presets";
import { addCalendarEvent, addEmailArtifact, addToolTrace, getSessionState } from "./store";

export const AGENT_TOOL_DEFINITIONS: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "lookup_business",
      description:
        "Look up phone number, address, opening hours, and notes for a Vienna business, clinic, restaurant, or service provider.",
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Business or doctor name, e.g. 'Dr. Huber' or 'Figlmüller'",
          },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_calendar",
      description:
        "Check the user's schedule for a specific date (YYYY-MM-DD) to find busy times and free slots before agreeing to an appointment time.",
      parameters: {
        type: "object",
        properties: {
          date: {
            type: "string",
            description: "Date in YYYY-MM-DD format. Defaults to today if omitted.",
          },
        },
        required: ["date"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "book_calendar_event",
      description:
        "Book a confirmed appointment or reservation into the user's calendar once a time is agreed upon.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "Event title, e.g. 'Doctor Checkup - Dr. Huber'" },
          date: { type: "string", description: "Date in YYYY-MM-DD format" },
          startTime: { type: "string", description: "24h start time in HH:MM, e.g. '17:00'" },
          endTime: { type: "string", description: "24h end time in HH:MM, e.g. '17:30'" },
          location: { type: "string", description: "Address or location" },
          notes: { type: "string", description: "Booking notes or confirmation details" },
        },
        required: ["title", "date", "startTime", "endTime"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "send_confirmation_email",
      description:
        "Send a real confirmation/summary email to the user (or caregiver) after booking an appointment or resolving a document.",
      parameters: {
        type: "object",
        properties: {
          to: {
            type: "string",
            description: "Recipient email address. Leave empty or pass user's configured email.",
          },
          subject: { type: "string", description: "Clear email subject line" },
          body: { type: "string", description: "Plain-text summary of the booking or action taken" },
        },
        required: ["subject", "body"],
      },
    },
  },
];

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(":").map((n) => parseInt(n, 10));
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

function eventsOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  const s1 = timeToMinutes(aStart);
  const e1 = timeToMinutes(aEnd);
  const s2 = timeToMinutes(bStart);
  const e2 = timeToMinutes(bEnd);
  return s1 < e2 && s2 < e1;
}

export async function executeAgentTool(
  toolName: string,
  rawArgs: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const started = Date.now();
  try {
    let result: Record<string, unknown>;

    switch (toolName) {
      case "lookup_business": {
        const query = String(rawArgs.query ?? "").toLowerCase().trim();
        const matches = VIENNA_BUSINESS_DIRECTORY.filter(
          (b) =>
            b.name.toLowerCase().includes(query) ||
            b.category.toLowerCase().includes(query) ||
            query.split(/\s+/).some((tok) => tok.length > 2 && b.name.toLowerCase().includes(tok))
        );
        result =
          matches.length > 0
            ? { found: true, matches }
            : {
                found: false,
                query,
                note: "No exact local directory match; use user-provided business details during the call.",
              };
        break;
      }

      case "check_calendar": {
        const date = String(rawArgs.date || getTodayISO());
        const state = getSessionState();
        const dayEvents = state.calendar
          .filter((e) => e.date === date)
          .sort((a, b) => a.startTime.localeCompare(b.startTime));

        const candidateWindows = [
          ["09:00", "10:00"],
          ["10:00", "11:00"],
          ["11:00", "12:00"],
          ["13:00", "14:00"],
          ["14:00", "15:00"],
          ["15:30", "16:30"],
          ["16:30", "17:30"],
          ["17:00", "18:00"],
          ["19:00", "20:00"],
        ];
        const freeSlots = candidateWindows
          .filter(
            ([s, e]) => !dayEvents.some((ev) => eventsOverlap(s, e, ev.startTime, ev.endTime))
          )
          .map(([s, e]) => `${s}-${e}`);

        result = {
          date,
          busySlots: dayEvents.map((e) => ({
            title: e.title,
            startTime: e.startTime,
            endTime: e.endTime,
            location: e.location,
          })),
          freeSlots,
        };
        break;
      }

      case "book_calendar_event": {
        const title = String(rawArgs.title || "Booked Appointment");
        const date = String(rawArgs.date || getTodayISO());
        const startTime = String(rawArgs.startTime || "17:00");
        const endTime = String(rawArgs.endTime || "17:30");
        const location = rawArgs.location ? String(rawArgs.location) : "Vienna";
        const notes = rawArgs.notes ? String(rawArgs.notes) : "Booked autonomously by SignRelay";

        const state = getSessionState();
        const conflict = state.calendar.find(
          (ev) => ev.date === date && eventsOverlap(startTime, endTime, ev.startTime, ev.endTime)
        );

        if (conflict) {
          result = {
            booked: false,
            conflictDetected: true,
            conflictingEvent: conflict,
            message: `Conflict with "${conflict.title}" (${conflict.startTime}-${conflict.endTime}). Ask user or receptionist for another time.`,
          };
          break;
        }

        const created = addCalendarEvent({
          title,
          date,
          startTime,
          endTime,
          location,
          notes,
          bookedByAgent: true,
        });

        result = {
          booked: true,
          event: created,
        };
        break;
      }

      case "send_confirmation_email": {
        const state = getSessionState();
        const to = String(rawArgs.to || "").trim() || state.userEmail || "mike@example.com";
        const subject = String(rawArgs.subject || "SignRelay Booking Confirmation");
        const body = String(rawArgs.body || "Your appointment has been confirmed.");
        const resendKey = process.env.RESEND_API_KEY?.trim();

        if (resendKey) {
          const resend = new Resend(resendKey);
          const from = process.env.RESEND_FROM_EMAIL?.trim() || "onboarding@resend.dev";
          const { data, error } = await resend.emails.send({
            from,
            to: [to],
            subject,
            text: body,
          });

          if (error) {
            const artifact = addEmailArtifact({
              to,
              subject,
              body,
              provider: "resend",
              status: "failed",
              error: error.message,
            });
            result = { sent: false, provider: "resend", error: error.message, artifact };
          } else {
            const artifact = addEmailArtifact({
              to,
              subject,
              body,
              provider: "resend",
              status: "sent",
              providerId: data?.id,
            });
            result = { sent: true, provider: "resend", id: data?.id, artifact };
          }
        } else {
          const artifact = addEmailArtifact({
            to,
            subject,
            body,
            provider: "simulated",
            status: "simulated",
          });
          result = {
            sent: true,
            provider: "simulated",
            note: "RESEND_API_KEY not set; logged confirmation email card for demo.",
            artifact,
          };
        }
        break;
      }

      default:
        result = { error: `Unknown tool: ${toolName}` };
    }

    addToolTrace({
      toolName,
      args: rawArgs,
      result,
      status: "error" in result ? "error" : "success",
      durationMs: Date.now() - started,
    });
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const errorResult = { error: message };
    addToolTrace({
      toolName,
      args: rawArgs,
      result: errorResult,
      status: "error",
      durationMs: Date.now() - started,
    });
    return errorResult;
  }
}
