import { NextResponse } from "next/server";
import { dialDemoCall, nudgeDemoCall, signalDemoCall } from "@/lib/demoScript";
import type { GestureKey } from "@/lib/types";

const GESTURES = new Set<GestureKey>([
  "Thumb_Up",
  "Thumb_Down",
  "Open_Palm",
  "Closed_Fist",
  "Pointing_Up",
  "Victory",
  "ILoveYou",
  "Fingers_1",
  "Fingers_2",
  "Fingers_3",
  "Fingers_4",
  "Fingers_5",
  "Head_Nod",
  "Head_Shake",
]);

function isGesture(value: unknown): value is GestureKey {
  return typeof value === "string" && GESTURES.has(value as GestureKey);
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    action?: unknown;
    userName?: unknown;
    userEmail?: unknown;
    gesture?: unknown;
    text?: unknown;
  } | null;

  if (!body || !["dial", "user_signal", "nudge"].includes(body.action as string)) {
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  }

  try {
    if (body.action === "dial") {
      const result = await dialDemoCall({
        userName: typeof body.userName === "string" ? body.userName : undefined,
        userEmail: typeof body.userEmail === "string" ? body.userEmail : undefined,
      });
      return NextResponse.json(result);
    }

    if (body.action === "nudge") {
      return NextResponse.json((await nudgeDemoCall()) ?? { turns: [] });
    }

    if (body.gesture !== undefined && body.gesture !== null && !isGesture(body.gesture)) {
      return NextResponse.json({ error: "Unknown gesture" }, { status: 400 });
    }

    const result = await signalDemoCall({
      gesture: isGesture(body.gesture) ? body.gesture : undefined,
      text: typeof body.text === "string" ? body.text : undefined,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Demo call failed";
    const status = /dial the demo call first|gesture or a phrase/i.test(message) ? 400 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
