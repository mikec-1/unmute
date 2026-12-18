import { NextResponse } from "next/server";
import { GESTURE_META } from "@/lib/gestureUtils";
import { getTodayISO } from "@/lib/presets";
import { addToolTrace, getSessionState, popPendingUserSigns, updateGuidance } from "@/lib/store";
import { executeAgentTool } from "@/lib/tools";
import type { GestureKey } from "@/lib/types";

const GESTURE_KEYS = new Set<string>(Object.keys(GESTURE_META));

const HOUR_SIGN: Record<number, GestureKey> = {
  1: "Fingers_1",
  13: "Fingers_1",
  2: "Fingers_2",
  14: "Fingers_2",
  3: "Fingers_3",
  15: "Fingers_3",
  4: "Fingers_4",
  16: "Fingers_4",
  5: "Fingers_5",
  17: "Fingers_5",
};

interface BusySlot {
  title?: string;
  startTime?: string;
  endTime?: string;
}

interface BookedEvent {
  title?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
}

function asGestureList(raw: unknown): GestureKey[] {
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,\s]+/)
      : [];
  const out: GestureKey[] = [];
  for (const item of items) {
    const key = String(item).trim();
    if (GESTURE_KEYS.has(key) && !out.includes(key as GestureKey)) {
      out.push(key as GestureKey);
    }
  }
  return out.slice(0, 4);
}

function readBusy(result: Record<string, unknown>): BusySlot[] {
  if (!Array.isArray(result.busySlots)) return [];
  return result.busySlots.filter(
    (item): item is BusySlot => typeof item === "object" && item !== null
  );
}

function readFree(result: Record<string, unknown>): string[] {
  if (!Array.isArray(result.freeSlots)) return [];
  return result.freeSlots.map((slot) => String(slot));
}

function signsForFreeSlots(freeSlots: string[]): GestureKey[] {
  const ranked = [...freeSlots].sort((a, b) => {
    const score = (slot: string) => {
      const hour = Number(slot.slice(0, 2));
      if (hour === 17) return 100;
      if (hour >= 15) return hour;
      return 0;
    };
    return score(b) - score(a);
  });

  const signs: GestureKey[] = [];
  for (const slot of ranked) {
    const sign = HOUR_SIGN[Number(slot.slice(0, 2))];
    if (sign && !signs.includes(sign)) signs.push(sign);
    if (signs.length >= 2) break;
  }
  for (const extra of ["Thumb_Up", "Closed_Fist"] as GestureKey[]) {
    if (!signs.includes(extra)) signs.push(extra);
  }
  return signs.slice(0, 4);
}

function coachingForCalendar(result: Record<string, unknown>): {
  guidance: string;
  suggestedSigns: GestureKey[];
} {
  const date = String(result.date || "today");
  const busy = readBusy(result);
  const free = readFree(result);
  const fiveFree = free.some((slot) => slot.startsWith("17:"));
  const signs = fiveFree
    ? (["Fingers_5", "Thumb_Up", "Closed_Fist"] as GestureKey[])
    : signsForFreeSlots(free);

  if (busy.length === 0) {
    return {
      guidance: `${date} is open. Thumbs up accepts their time. A fist means wait.`,
      suggestedSigns: signs,
    };
  }

  const busyText = busy
    .map(
      (slot) =>
        `${slot.startTime ?? "?"}–${slot.endTime ?? "?"} ${slot.title ?? "Busy"}`
    )
    .join("; ");
  const offer = fiveFree
    ? "5 PM is free — show 5 or thumbs up to book."
    : `Free: ${free.slice(0, 3).join(", ") || "none listed"}.`;

  return {
    guidance: `Busy: ${busyText}. ${offer} Fist means wait.`,
    suggestedSigns: signs,
  };
}

function coachingForBooking(result: Record<string, unknown>): {
  guidance: string;
  suggestedSigns: GestureKey[];
} | null {
  if (
    result.conflictDetected &&
    typeof result.conflictingEvent === "object" &&
    result.conflictingEvent !== null
  ) {
    const conflict = result.conflictingEvent as BookedEvent;
    return {
      guidance: `That time conflicts with ${conflict.title ?? "another event"} (${conflict.startTime}–${conflict.endTime}). Ask for another slot. Thumbs down declines. Fist means wait.`,
      suggestedSigns: ["Thumb_Down", "Closed_Fist", "Fingers_5"],
    };
  }

  if (result.booked && typeof result.event === "object" && result.event !== null) {
    const event = result.event as BookedEvent;
    return {
      guidance: `Booked ${event.title ?? "the appointment"} on ${event.date} ${event.startTime}–${event.endTime}.`,
      suggestedSigns: ["Thumb_Up", "ILoveYou"],
    };
  }

  return null;
}

function applyUserCoaching(args: Record<string, unknown>): Record<string, unknown> {
  const guidance = String(args.guidance ?? args.guidanceForUser ?? "").trim();
  if (!guidance) {
    return { updated: false, error: "Missing guidance" };
  }
  const parsed = asGestureList(args.suggestedSigns ?? args.suggested_signs);
  const suggestedSigns =
    parsed.length > 0 ? parsed : (["Thumb_Up", "Closed_Fist"] as GestureKey[]);
  updateGuidance(guidance, suggestedSigns);
  return {
    updated: true,
    guidance,
    suggestedSigns,
    tone: String(args.tone ?? "neutral"),
  };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const tool = String(body.tool || body.name || "").trim();
    const args = (
      typeof body.args === "object" && body.args !== null
        ? body.args
        : typeof body.arguments === "object" && body.arguments !== null
          ? body.arguments
          : body
    ) as Record<string, unknown>;

    if (!tool) {
      return NextResponse.json(
        {
          error: "Missing 'tool' name",
          supportedTools: [
            "get_latest_user_sign",
            "lookup_business",
            "check_calendar",
            "book_calendar_event",
            "send_confirmation_email",
            "update_user_coaching",
          ],
        },
        { status: 400 }
      );
    }

    if (tool === "get_latest_user_sign") {
      const started = Date.now();
      const pending = popPendingUserSigns();
      const state = getSessionState();
      const result = {
        hasNewSigns: pending.length > 0,
        signs: pending,
        latestGuidance: state.lastGuidance,
      };
      addToolTrace({
        toolName: "mazed:get_latest_user_sign",
        args,
        result,
        status: "success",
        durationMs: Date.now() - started,
      });
      return NextResponse.json({ ok: true, tool, result });
    }

    if (tool === "update_user_coaching") {
      const started = Date.now();
      const result = applyUserCoaching(args);
      addToolTrace({
        toolName: "update_user_coaching",
        args,
        result,
        status: result.updated ? "success" : "error",
        durationMs: Date.now() - started,
      });
      return NextResponse.json({ ok: result.updated === true, tool, result });
    }

    if (tool === "check_calendar" && !args.date) {
      args.date = getTodayISO();
    }

    const result = await executeAgentTool(tool, args);
    if (!("error" in result)) {
      const coaching =
        tool === "check_calendar"
          ? coachingForCalendar(result)
          : tool === "book_calendar_event"
            ? coachingForBooking(result)
            : null;
      if (coaching) {
        updateGuidance(coaching.guidance, coaching.suggestedSigns);
        result.coaching = coaching;
      }
    }

    return NextResponse.json({ ok: !("error" in result), tool, result });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Mazed tool error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
