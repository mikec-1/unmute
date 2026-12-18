import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { runGrokAgent } from "@/lib/grokAgent";
import type { GestureKey } from "@/lib/types";

const AgentRequestSchema = z.object({
  mode: z.enum(["call", "vision"]).default("call"),
  inputType: z.enum([
    "start_call",
    "receptionist_speech",
    "sign",
    "text",
    "camera_frame",
  ]),
  payload: z.string().max(2000).default(""),
  gesture: z.string().max(40).optional(),
  goal: z.string().max(1000).optional(),
  targetBusiness: z.string().max(200).optional(),
  userName: z.string().max(100).optional(),
  userEmail: z.string().max(200).optional(),
  customSigns: z
    .record(z.string().max(300))
    .refine((m) => Object.keys(m).length <= 50, "Too many custom signs")
    .optional(),
  imageBase64: z.string().max(8_000_000).optional(),
  transcript: z.array(z.string().max(2000)).max(60).optional(),
  requestStamp: z.number().int().nonnegative().optional(),
});

/**
 * Only the Mazed worker calls this route. When UNMUTE_WORKER_SECRET is set, the
 * request must carry the same secret, so nobody else can spend the Grok key or
 * reach the older tool path (which can send email).
 */
function isAuthorized(request: Request): boolean {
  const secret = process.env.UNMUTE_WORKER_SECRET?.trim();
  if (!secret) return true;
  const given = request.headers.get("x-unmute-worker-secret") ?? "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const body = await request.json();
    const parsed = AgentRequestSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid request payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    // If the worker gives up (a newer sign arrived, or it timed out), stop the Grok call too.
    const response = await runGrokAgent(
      {
        mode: data.mode,
        inputType: data.inputType,
        payload: data.payload,
        gesture: data.gesture as GestureKey | undefined,
        goal: data.goal,
        targetBusiness: data.targetBusiness,
        userName: data.userName,
        userEmail: data.userEmail,
        customSigns: data.customSigns,
        imageBase64: data.imageBase64,
        transcript: data.transcript,
        requestStamp: data.requestStamp,
      },
      { signal: request.signal }
    );

    return NextResponse.json({ response });
  } catch (err) {
    if (request.signal.aborted) {
      return NextResponse.json({ error: "Cancelled" }, { status: 499 });
    }
    const message = err instanceof Error ? err.message : "Agent execution error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
