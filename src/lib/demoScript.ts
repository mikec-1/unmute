// A scripted incoming call: Anna from a doctor's practice books a check-up.
// She asks one thing at a time and waits; signs, reply chips, the details card
// and typing all answer her. Unmute speaks exactly what the user said.
import OpenAI from "openai";
import {
  addMessage,
  getSessionState,
  resetSessionState,
  setSessionContext,
  updateGuidance,
} from "./store";
import type { GestureKey, MessageTone, SessionState } from "./types";

export type DemoStage = "confirm_name" | "how_are_you" | "offer_tuesday" | "offer_thursday" | "details" | "anything_else" | "open" | "ended";

export interface DemoTurn {
  speaker: "receptionist" | "agent";
  text: string;
}

export interface DemoCallResponse {
  stage: DemoStage;
  turns: DemoTurn[];
  guidance: string;
  suggestedSigns: GestureKey[];
  replyOptions: string[];
  requestedDetails: string[];
  tone: MessageTone;
  state: SessionState;
}

interface DemoMemory {
  stage: DemoStage;
  slot: string;
  gotName: boolean;
  gotBirth: boolean;
  nudged: boolean;
}

const YES_NO: GestureKey[] = ["Thumb_Up", "Thumb_Down"];

// yes/no: what a thumbs up/down or nod/shake means as an answer to this question.
const STEPS: Record<DemoStage, {
  ask: (name: string, m: DemoMemory) => string;
  guidance: string;
  replies: string[];
  details?: string[];
  yes?: (name: string) => string;
  no?: (name: string) => string;
}> = {
  confirm_name: {
    ask: (name) => `Hello, this is Anna from Dr. Huber's practice. Am I speaking with ${name}?`,
    yes: (name) => `Yes, this is ${name} speaking.`,
    no: () => "No, sorry, wrong number.",
    guidance: "The practice is checking who they're speaking with.",
    replies: ["Yes, speaking", "Sorry, wrong number"],
  },
  how_are_you: {
    ask: () => "How are you doing today?",
    yes: () => "I'm good, thanks!",
    no: () => "Not great, to be honest.",
    guidance: "Anna asked how you are.",
    replies: ["I am good, thanks", "Not great, to be honest"],
  },
  offer_tuesday: {
    ask: () => "I'm calling about your check-up. We have a free slot on Tuesday at 3 pm. Does that work for you?",
    yes: () => "Yes, Tuesday at 3 pm works for me.",
    no: () => "No, Tuesday doesn't work for me.",
    guidance: "Offered: Tuesday at 3 pm for your check-up.",
    replies: ["Yes, that works", "No, that doesn't work", "Could you repeat that?"],
  },
  offer_thursday: {
    ask: () => "How about Thursday at 10 in the morning instead?",
    yes: () => "Yes, Thursday at 10 works.",
    no: () => "No, Thursday doesn't work either.",
    guidance: "New offer: Thursday at 10 am.",
    replies: ["Yes, that works", "No, that doesn't work either", "Could you repeat that?"],
  },
  details: {
    ask: (_, m) =>
      m.gotName ? "And your date of birth?" : m.gotBirth ? "And your full name?" : "I just need your full name and date of birth for the file.",
    guidance: "Anna needs your details for the booking.",
    replies: [],
    details: ["full_name", "date_of_birth"],
  },
  anything_else: {
    ask: () => "Is there anything else I can help you with?",
    yes: () => "Yes, I have one more question.",
    no: () => "No, that's all. Thank you!",
    guidance: "Anna is asking if there's anything else.",
    replies: ["No, that's all. Thank you!", "Yes, one more question"],
  },
  open: {
    ask: () => "Of course, what can I do for you?",
    guidance: "Type or sign your question.",
    replies: [],
  },
  ended: {
    ask: () => "",
    guidance: "Call ended. Press Demo Call to try again.",
    replies: [],
  },
};

const globalForDemo = globalThis as { __unmuteDemoCall?: DemoMemory };

const name = () => getSessionState().userName.trim() || "Mike";

type Intent = "stop" | "repeat" | "yes" | "no" | "bye" | "thanks" | "other";

function intentOf(gesture: GestureKey | undefined, text: string): Intent {
  const t = text.toLowerCase();
  if (gesture === "Closed_Fist") return "stop";
  if (/repeat|say that again|pardon|didn't (get|catch)/.test(t)) return "repeat";
  if (gesture === "Thumb_Up" || gesture === "Head_Nod" || /^(yes|yeah|yep|sure|ok|okay|correct|speaking|that works|sounds good|perfect)\b/.test(t)) return "yes";
  if (gesture === "Thumb_Down" || gesture === "Head_Shake" || /^(no|nope|not really|sorry,? wrong)\b|doesn't work|can't/.test(t)) return "no";
  if (gesture === "ILoveYou" || /\b(bye|goodbye)\b/.test(t)) return "bye";
  if (/\bthank/.test(t)) return "thanks";
  return "other";
}

/** What Anna says back, and where the call goes next. */
function reply(m: DemoMemory, intent: Intent, text: string): { say: string; next: DemoStage } {
  const t = text.toLowerCase();
  const asked = /how are you/.test(t) ? "I'm well, thanks for asking! " : "";
  if (intent === "stop") return { say: "Oh, sorry. Go ahead.", next: m.stage };
  if (intent === "repeat") return { say: `Sure. ${STEPS[m.stage].ask(name(), m)}`, next: m.stage };
  if (intent === "bye" && m.stage !== "anything_else") return { say: "Oh, okay! Talk soon, bye!", next: "ended" };

  switch (m.stage) {
    case "confirm_name":
      if (intent === "no") return { say: `Oh, I'm sorry, I was looking for ${name()}. I must have the wrong number. Have a nice day!`, next: "ended" };
      return asked ? { say: `Hi ${name()}! ${asked}`, next: "offer_tuesday" } : { say: `Lovely, hi ${name()}!`, next: "how_are_you" };
    case "how_are_you":
      return { say: asked + (intent === "no" || /not (great|good)|bad/.test(t) ? "Oh, sorry to hear that. Hopefully we can help." : "Glad to hear it."), next: "offer_tuesday" };
    case "offer_tuesday":
    case "offer_thursday": {
      const slot = m.stage === "offer_tuesday" ? "Tuesday at 3 pm" : "Thursday at 10 am";
      if (intent === "yes") {
        m.slot = slot;
        return { say: `Great, I'll put you down for ${slot}.`, next: "details" };
      }
      if (intent === "no")
        return m.stage === "offer_tuesday"
          ? { say: "No problem.", next: "offer_thursday" }
          : { say: "Okay, I'll check with the doctor for more times and call you back.", next: "anything_else" };
      return { say: `Sorry, was that a yes or a no for ${slot}?`, next: m.stage };
    }
    case "details": {
      if (/name is|full name/.test(t)) m.gotName = true;
      if (/birth|born|\d{1,2}[./ -]\d{1,2}[./ -]\d{2,4}|\b(19|20)\d{2}\b/.test(t)) m.gotBirth = true;
      if (m.gotName && m.gotBirth) return { say: "Thank you, I've got that.", next: "anything_else" };
      if (!m.gotName && !m.gotBirth) return { say: "Sorry, I didn't catch that.", next: "details" };
      return { say: "Thanks.", next: "details" };
    }
    case "anything_else":
      if (intent === "yes") return { say: "", next: "open" };
      return { say: m.slot ? `Alright then, see you on ${m.slot}. Have a lovely day, bye-bye!` : "Alright, have a lovely day. Bye-bye!", next: "ended" };
    case "open":
      return { say: "Okay, I've noted that down and the doctor will get back to you about it.", next: "anything_else" };
    default:
      return { say: "", next: "ended" };
  }
}

function respond(m: DemoMemory, turns: DemoTurn[], next: DemoStage, ask: boolean): DemoCallResponse {
  const moved = next !== m.stage;
  m.stage = next;
  m.nudged = moved ? false : m.nudged;
  const step = STEPS[next];
  if (ask && next !== "ended") turns.push({ speaker: "receptionist", text: step.ask(name(), m) });
  const merged = turns.filter((t) => t.text);
  for (const turn of merged) addMessage({ speaker: turn.speaker, text: turn.text, tone: turn.speaker === "receptionist" ? "question" : "neutral" });
  const signs = next === "ended" || next === "details" || next === "open" ? [] : YES_NO;
  updateGuidance(step.guidance, signs);
  if (next === "ended") setSessionContext({ callActive: false });
  const requestedDetails =
    next === "details"
      ? (step.details ?? []).filter(
          (k) => !(k === "full_name" && m.gotName) && !(k === "birth_date" && m.gotBirth)
        )
      : (step.details ?? []);
  return {
    stage: next,
    turns: merged,
    guidance: step.guidance,
    suggestedSigns: signs,
    replyOptions: step.replies,
    requestedDetails,
    tone: next === "ended" ? "confirmed" : "question",
    state: getSessionState(),
  };
}

export async function dialDemoCall(options?: { userName?: string; userEmail?: string }): Promise<DemoCallResponse> {
  resetSessionState({
    activeMode: "call",
    targetBusiness: "Dr. Huber's practice",
    activeGoal: "Incoming call: book a check-up",
    ...(options?.userName?.trim() ? { userName: options.userName.trim() } : {}),
    ...(options?.userEmail?.trim() ? { userEmail: options.userEmail.trim() } : {}),
  });
  setSessionContext({ callActive: true });
  const m: DemoMemory = { stage: "confirm_name", slot: "", gotName: false, gotBirth: false, nudged: false };
  globalForDemo.__unmuteDemoCall = m;
  return respond(m, [], "confirm_name", true);
}

function memory(): DemoMemory {
  const m = globalForDemo.__unmuteDemoCall;
  if (!m || m.stage === "ended") throw new Error("Dial the demo call first.");
  return m;
}

/** A sign or a few signed words: Grok says what they mean as an answer to the question. */
async function grokSays(question: string, signed: string): Promise<string | null> {
  const apiKey = process.env.XAI_API_KEY?.trim();
  if (!apiKey) return null;
  try {
    const client = new OpenAI({ apiKey, baseURL: process.env.XAI_BASE_URL?.trim() || "https://api.x.ai/v1" });
    const res = await client.chat.completions.create(
      {
        model: process.env.XAI_MODEL?.trim() || "grok-4.7",
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You speak on a phone call for a deaf person who answers in sign language. Turn their signs into the one short, " +
              "natural first-person sentence they mean, as an answer to the other person's last line. Stay faithful: add no facts. " +
              "A thumbs up or nod is yes, a thumbs down or shake is no. Output only the sentence.",
          },
          { role: "user", content: `Other person: "${question}"\nThey signed: ${signed}` },
        ],
      },
      { timeout: 4000, maxRetries: 0 },
    );
    return res.choices[0]?.message?.content?.trim().replace(/^"|"$/g, "") || null;
  } catch {
    return null; // the scripted phrase covers it
  }
}

export async function signalDemoCall(input: { gesture?: GestureKey; text?: string }): Promise<DemoCallResponse> {
  const m = memory();
  const text = input.text?.trim() || "";
  if (!input.gesture && !text) throw new Error("Provide a gesture or a phrase.");

  addMessage({ speaker: "user_sign", text, tone: "neutral", gesture: input.gesture });
  const intent = intentOf(input.gesture, text);
  // A sign or a short signed phrase is read as an answer to what Anna just asked;
  // typed sentences and the details card are spoken as they are.
  let spoken = text;
  const signed = Boolean(input.gesture) || text.split(/\s+/).length <= 3;
  if (signed && intent !== "stop" && intent !== "repeat") {
    const step = STEPS[m.stage];
    spoken = (intent === "yes" ? step.yes?.(name()) : intent === "no" ? step.no?.(name()) : undefined) ?? text;
    spoken = (await grokSays(step.ask(name(), m), text || String(input.gesture))) ?? spoken;
  }
  const { say, next } = reply(m, intent, text);
  // Stop only silences.
  const turns: DemoTurn[] = intent === "stop" ? [] : [{ speaker: "agent", text: spoken }];
  turns.push({ speaker: "receptionist", text: say });
  const askAgain = intent !== "stop" && intent !== "repeat" && (next !== m.stage || m.stage === "details");
  return respond(m, turns, next, askAgain);
}

/** The user went quiet: Anna checks in once per question, like a real person would. */
export async function nudgeDemoCall(): Promise<DemoCallResponse | null> {
  const m = memory();
  if (m.nudged) return null;
  m.nudged = true;
  return respond(m, [{ speaker: "receptionist", text: "Hello? Are you still there? Take your time." }], m.stage, false);
}
