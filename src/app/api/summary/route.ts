// Copyright (c) 2026 Unmute team. Written at Grok Build Hackathon Vienna on 18 December 2026.
import OpenAI from "openai";

export const dynamic = "force-dynamic";

const SPEAKERS: Record<string, string> = {
  agent: "Unmute (speaking for the user)",
  receptionist: "Caller",
  user_sign: "User signed",
  system: "Note",
};

/** Grok sums up a finished call in three short lines for the deaf user. */
export async function POST(request: Request) {
  const apiKey = process.env.XAI_API_KEY?.trim();
  if (!apiKey) return Response.json({ error: "Call summary needs XAI_API_KEY." }, { status: 503 });

  const body = (await request.json().catch(() => null)) as { lines?: unknown } | null;
  const lines = Array.isArray(body?.lines) ? body.lines.slice(-80) : [];
  const transcript = lines
    .filter((l): l is { speaker: string; text: string } =>
      typeof l?.speaker === "string" && typeof l?.text === "string")
    .map((l) => `${SPEAKERS[l.speaker] ?? l.speaker}: ${l.text.slice(0, 500)}`)
    .join("\n");
  if (!transcript) return Response.json({ error: "Nothing to summarise." }, { status: 400 });

  try {
    const client = new OpenAI({ apiKey, baseURL: process.env.XAI_BASE_URL?.trim() || "https://api.x.ai/v1" });
    const res = await client.chat.completions.create({
      model: process.env.XAI_MODEL?.trim() || "grok-4.7",
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "Summarise this phone call for the deaf person it was made for, in at most three short lines: " +
            "who they spoke to, what was agreed, and anything they still need to do. Use only facts from the call. No preamble.",
        },
        { role: "user", content: transcript },
      ],
    });
    const summary = res.choices[0]?.message?.content?.trim();
    return summary ? Response.json({ summary }) : Response.json({ error: "No summary." }, { status: 502 });
  } catch {
    return Response.json({ error: "Grok could not summarise the call." }, { status: 502 });
  }
}
