import { NextResponse } from "next/server";
import { z } from "zod";
import { runGrokAgent } from "@/lib/grokAgent";
import { getSessionState } from "@/lib/store";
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
  payload: z.string().default(""),
  gesture: z.string().optional(),
  goal: z.string().optional(),
  targetBusiness: z.string().optional(),
  userName: z.string().optional(),
  userEmail: z.string().optional(),
  customSigns: z.record(z.string()).optional(),
  imageBase64: z.string().optional(),
});

export async function POST(request: Request) {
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
    const response = await runGrokAgent({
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
    });

    return NextResponse.json({
      response,
      state: getSessionState(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Agent execution error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
