import { NextResponse } from "next/server";
import { runGrokAgent } from "@/lib/grokAgent";
import { addMessage, getSessionState, setSessionContext } from "@/lib/store";

export async function POST(request: Request) {
  try {
    const expectedSecret = process.env.MAZED_WEBHOOK_SECRET?.trim();
    if (expectedSecret) {
      const provided =
        request.headers.get("x-mazed-secret") ||
        request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
      if (provided !== expectedSecret) {
        return NextResponse.json({ error: "Unauthorized webhook secret" }, { status: 401 });
      }
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const event = String(body.event || body.type || "transcript");
    const transcript = String(
      body.transcript || body.text || body.utterance || body.message || ""
    ).trim();
    const speaker = String(body.speaker || body.role || "receptionist").toLowerCase();

    if (event === "call_started" || event === "call.started") {
      setSessionContext({ callActive: true });
      addMessage({
        speaker: "system",
        text: "Mazed live call connected.",
        tone: "neutral",
      });
      return NextResponse.json({ ok: true, state: getSessionState() });
    }

    if (event === "call_ended" || event === "call.ended") {
      setSessionContext({ callActive: false });
      addMessage({
        speaker: "system",
        text: "Mazed live call ended.",
        tone: "neutral",
      });
      return NextResponse.json({ ok: true, state: getSessionState() });
    }

    if (!transcript) {
      return NextResponse.json({
        ok: true,
        ignored: true,
        reason: "No transcript/text field in webhook payload",
      });
    }

    // If Mazed echoes the agent's own speech, log it without re-triggering Grok
    if (speaker === "agent" || speaker === "assistant") {
      addMessage({ speaker: "agent", text: transcript, tone: "neutral" });
      return NextResponse.json({ ok: true, loggedOnly: true });
    }

    const response = await runGrokAgent({
      mode: "call",
      inputType: "receptionist_speech",
      payload: transcript,
    });

    return NextResponse.json({
      ok: true,
      spokenReply: response.spokenReply,
      guidanceForUser: response.guidanceForUser,
      suggestedSigns: response.suggestedSigns,
      tone: response.tone,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Mazed webhook error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
