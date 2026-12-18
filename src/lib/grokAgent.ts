// deslop-ignore-file 15 — emoji in agent instructions name a gesture
import OpenAI from "openai";
import { DEFAULT_CUSTOM_SIGNS, getTodayISO, getTomorrowISO } from "./presets";
import {
  addMessage,
  getSessionState,
  pushUserSign,
  setSessionContext,
  updateGuidance,
} from "./store";
import { composeForCall } from "./callComposer";
import { AGENT_TOOL_DEFINITIONS, executeAgentTool } from "./tools";
import type { AgentRequest, AgentResponse, GestureKey, MessageTone } from "./types";

const VALID_GESTURES = new Set<GestureKey>([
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

function normalizeSuggestedSigns(raw: unknown): GestureKey[] {
  if (!Array.isArray(raw)) return ["Thumb_Up", "Thumb_Down"];
  const filtered = raw.filter(
    (item): item is GestureKey => typeof item === "string" && VALID_GESTURES.has(item as GestureKey)
  );
  return filtered.length > 0 ? filtered.slice(0, 4) : ["Thumb_Up", "Thumb_Down"];
}

function normalizeTone(raw: unknown): MessageTone {
  if (raw === "question" || raw === "conflict" || raw === "confirmed" || raw === "neutral") {
    return raw;
  }
  return "neutral";
}

function parseAgentJson(text: string): Partial<AgentResponse> {
  const cleaned = text.trim();
  try {
    return JSON.parse(cleaned) as Partial<AgentResponse>;
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) {
      try {
        return JSON.parse(match[0]) as Partial<AgentResponse>;
      } catch {
        // fall through
      }
    }
  }
  return {
    spokenReply: cleaned || "Understood, let me check that right away.",
    guidanceForUser: "Review the live response and use a gesture to steer.",
    suggestedSigns: ["Thumb_Up", "Thumb_Down"],
    tone: "neutral",
  };
}

function buildSystemPrompt(req: AgentRequest): string {
  const state = getSessionState();
  const signMap = { ...DEFAULT_CUSTOM_SIGNS, ...(req.customSigns || {}) };
  const today = getTodayISO();
  const tomorrow = getTomorrowISO();

  return `You are Unmute, an autonomous AI phone & accessibility proxy agent acting on behalf of ${state.userName} (email: ${state.userEmail}), who is non-verbal / deaf and steers you live using webcam signs, numbers (1-5), head nods, or short typed whispers.

CURRENT CONTEXT:
- Today's date: ${today} (Tomorrow: ${tomorrow})
- Active mode: ${req.mode === "vision" ? "Blind / Vision Assist (analyzing camera snapshot + taking action)" : "Mute / Deaf Live Call Proxy"}
- Target business: ${state.targetBusiness}
- User goal: ${state.activeGoal}

USER'S CUSTOM SIGN MAPPINGS:
${Object.entries(signMap)
  .map(([k, v]) => `- ${k}: "${v}"`)
  .join("\n")}

RULES:
1. You have real tools: lookup_business, check_calendar, book_calendar_event, send_confirmation_email. USE THEM autonomously whenever relevant!
   - On "start_call": spokenReply MUST begin with the words "Hi, hello." Then say you are Unmute, calling on behalf of ${state.userName}, and give one short human reason for calling ${state.targetBusiness}. Do not mention email or read the goal like a checklist. Do not call tools before that hello. After they answer, use lookup_business and check_calendar when a time comes up.
   - On "receptionist_speech": if the receptionist mentions any date/time (e.g. "2 PM or 5 PM"), IMMEDIATELY call check_calendar to detect conflicts. Highlight any busy slot clearly in guidanceForUser, recommend the best gesture in suggestedSigns (e.g. ["Fingers_5", "Thumb_Up", "Thumb_Down"]), and keep spokenReply short (or a polite 1-sentence holding line like "Let me check his schedule for just a second..." if waiting on the user's sign).
   - On "sign" or "text": read the RECENT TRANSCRIPT first, then decide what this sign or phrase means in that moment. Thumb_Up after a free 5 PM offer means book 5 PM, not a generic yes. A taught phrase like "Hi" or "Thank you" is something to say to the receptionist. If they confirmed a free slot, call book_calendar_event AND send_confirmation_email, then put the confirmation in spokenReply.
   - On "camera_frame" (Vision mode): read any document, bill, medicine box, or scene in the image accurately, explain key risks/deadlines clearly in spokenReply & guidanceForUser, and proactively run check_calendar / book_calendar_event / send_confirmation_email if there is an appointment, deadline, or action item.
2. NEVER invent calendar events or claim something is booked unless book_calendar_event succeeded.
3. Return ONLY valid JSON (no markdown fences) with this exact shape:
{
  "spokenReply": "The exact line the voice will say aloud to the receptionist. Reason it from the transcript plus this sign or phrase. 1-2 sentences. Do not address the deaf user here.",
  "guidanceForUser": "High-contrast 1-2 line status & prompt shown to the non-verbal/deaf user (e.g. '2 PM CONFLICTS with Lecture. 5 PM is FREE! Show 5 or thumbs-up to book 5 PM.')",
  "suggestedSigns": ["Fingers_5", "Thumb_Up", "Thumb_Down"],
  "tone": "neutral" | "question" | "conflict" | "confirmed"
}`;
}

export async function runGrokAgent(
  req: AgentRequest,
  options: { signal?: AbortSignal } = {}
): Promise<AgentResponse> {
  // Live Mazed call: Grok only writes the user's line (or their hint); no tools.
  if (Array.isArray(req.transcript)) return composeForCall(req, options);

  setSessionContext({
    activeMode: req.mode,
    activeGoal: req.goal,
    targetBusiness: req.targetBusiness,
    userName: req.userName,
    userEmail: req.userEmail,
    callActive: req.inputType === "start_call" ? true : undefined,
  });

  const state = getSessionState();

  // Log incoming event into conversation transcript
  if (req.inputType === "start_call") {
    addMessage({
      speaker: "system",
      text: `Starting call with ${state.targetBusiness}. Goal: ${state.activeGoal}`,
      tone: "neutral",
    });
  } else if (req.inputType === "receptionist_speech") {
    addMessage({
      speaker: "receptionist",
      text: req.payload,
      tone: "question",
    });
  } else if (req.inputType === "sign") {
    const signLabel = req.gesture ? `[${req.gesture}] ${req.payload}` : req.payload;
    addMessage({
      speaker: "user_sign",
      text: signLabel,
      tone: "neutral",
      gesture: req.gesture,
    });
    if (req.gesture) {
      pushUserSign({
        gesture: req.gesture,
        meaning: req.payload,
        confidence: 1,
        source: "camera",
        timestamp: new Date().toISOString(),
      });
    }
  } else if (req.inputType === "text") {
    addMessage({
      speaker: "user_sign",
      text: `Typed whisper: "${req.payload}"`,
      tone: "neutral",
    });
  } else if (req.inputType === "camera_frame") {
    addMessage({
      speaker: "user_sign",
      text: req.payload || "Captured camera snapshot for Vision Assist",
      tone: "neutral",
    });
  }

  const apiKey = process.env.XAI_API_KEY?.trim();
  if (!apiKey) {
    const fallbackReply =
      "Start a Live Call or Demo a Call above to connect Unmute.";
    addMessage({
      speaker: "agent",
      text: fallbackReply,
      tone: "neutral",
    });
    updateGuidance(fallbackReply, ["Thumb_Up"]);
    return {
      spokenReply: fallbackReply,
      guidanceForUser: fallbackReply,
      suggestedSigns: ["Thumb_Up"],
      tone: "neutral",
      toolsExecuted: [],
      usedMockFallback: true,
    };
  }

  const client = new OpenAI({
    apiKey,
    baseURL: process.env.XAI_BASE_URL?.trim() || "https://api.x.ai/v1",
  });
  const model = process.env.XAI_MODEL?.trim() || "grok-4.7";

  const recentTranscript = state.messages
    .slice(-12)
    .map((m) => `${m.speaker.toUpperCase()}: ${m.text}`)
    .join("\n");

  const userPromptText = `EVENT TYPE: ${req.inputType}
INPUT PAYLOAD: ${req.payload}
${req.gesture ? `DETECTED GESTURE: ${req.gesture}` : ""}

RECENT TRANSCRIPT:
${recentTranscript || "(Call just started)"}`;

  const userContent: OpenAI.Chat.Completions.ChatCompletionContentPart[] = [
    { type: "text", text: userPromptText },
  ];

  if (req.inputType === "camera_frame" && req.imageBase64) {
    const imageUrl = req.imageBase64.startsWith("data:")
      ? req.imageBase64
      : `data:image/jpeg;base64,${req.imageBase64}`;
    userContent.push({
      type: "image_url",
      image_url: { url: imageUrl },
    });
  }

  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: buildSystemPrompt(req) },
    { role: "user", content: userContent },
  ];

  const toolsExecuted: string[] = [];

  for (let round = 0; round < 5; round++) {
    const completion = await client.chat.completions.create({
      model,
      messages,
      tools: AGENT_TOOL_DEFINITIONS,
      tool_choice: "auto",
      temperature: 0.2,
    });

    const choice = completion.choices[0]?.message;
    if (!choice) break;

    messages.push(choice);

    if (!choice.tool_calls || choice.tool_calls.length === 0) {
      const parsed = parseAgentJson(choice.content || "");
      const tone = normalizeTone(parsed.tone);
      const suggestedSigns = normalizeSuggestedSigns(parsed.suggestedSigns);
      const spokenReply =
        parsed.spokenReply || "Got it, let me handle that right away.";
      const guidanceForUser =
        parsed.guidanceForUser || "Waiting for next response or gesture.";

      addMessage({
        speaker: "agent",
        text: spokenReply,
        tone,
      });
      updateGuidance(guidanceForUser, suggestedSigns);

      return {
        spokenReply,
        guidanceForUser,
        suggestedSigns,
        tone,
        toolsExecuted,
      };
    }

    for (const tc of choice.tool_calls) {
      const fnName = tc.function.name;
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(tc.function.arguments || "{}") as Record<string, unknown>;
      } catch {
        parsedArgs = {};
      }
      toolsExecuted.push(fnName);
      const toolResult = await executeAgentTool(fnName, parsedArgs);
      messages.push({
        role: "tool",
        tool_call_id: tc.id,
        content: JSON.stringify(toolResult),
      });
    }
  }

  const fallback: AgentResponse = {
    spokenReply: "One moment please while I confirm the details.",
    guidanceForUser: "Agent hit max tool steps. Confirm with thumbs-up, or type a whisper.",
    suggestedSigns: ["Thumb_Up", "Closed_Fist"],
    tone: "neutral",
    toolsExecuted,
  };
  addMessage({ speaker: "agent", text: fallback.spokenReply, tone: fallback.tone });
  updateGuidance(fallback.guidanceForUser, fallback.suggestedSigns);
  return fallback;
}
