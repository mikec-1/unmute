import { DEFAULT_CUSTOM_SIGNS } from "./presets";
import {
  addMessage,
  getSessionState,
  resetSessionState,
  setSessionContext,
  updateGuidance,
} from "./store";
import type { GestureKey, MessageTone, SessionState } from "./types";

export type DemoStage = "greeting" | "discussing" | "agreed" | "ended";

export interface DemoTurn {
  speaker: "receptionist" | "agent";
  text: string;
}

export interface DemoCallResponse {
  stage: DemoStage;
  turns: DemoTurn[];
  guidance: string;
  suggestedSigns: GestureKey[];
  tone: MessageTone;
  state: SessionState;
}

const DEFAULT_SIGNS: GestureKey[] = ["Thumb_Up", "Thumb_Down", "Closed_Fist"];

interface DemoMemory {
  stage: DemoStage;
  turnsCount: number;
}

const globalForDemo = globalThis as { __unmuteDemoCall?: DemoMemory };

function getMemory(): DemoMemory | null {
  const saved = globalForDemo.__unmuteDemoCall;
  if (!saved) return null;
  const state = getSessionState();
  if (state.messages.length === 0 && !state.callActive) return null;
  return saved;
}

function getCallerName(): string {
  return getSessionState().userName.trim() || "Mike";
}

function appendTurns(
  turns: DemoTurn[],
  agentTone: MessageTone = "neutral"
): void {
  for (const turn of turns) {
    addMessage({
      speaker: turn.speaker,
      text: turn.text,
      tone: turn.speaker === "receptionist" ? "question" : agentTone,
    });
  }
}

export async function dialDemoCall(options?: {
  userName?: string;
  userEmail?: string;
}): Promise<DemoCallResponse> {
  const state = resetSessionState({
    activeMode: "call",
    targetBusiness: "Interactive Demo Call",
    activeGoal: "Natural voice relay demo",
    ...(options?.userName?.trim() ? { userName: options.userName.trim() } : {}),
    ...(options?.userEmail?.trim()
      ? { userEmail: options.userEmail.trim() }
      : {}),
  });
  setSessionContext({ callActive: true });

  const name = getCallerName();
  const turns: DemoTurn[] = [
    {
      speaker: "receptionist",
      text: "Hello! Thanks for calling — who am I speaking with?",
    },
    {
      speaker: "agent",
      text: `Hi there! I'm Unmute, speaking live on behalf of ${name}.`,
    },
    {
      speaker: "receptionist",
      text: `Great to speak with you, ${name}! Quick question — are we still on for meeting up today? You can show 1 for earlier or 2 for later.`,
    },
  ];

  appendTurns(turns, "neutral");
  const guidance =
    "They asked if you're free today (1 for earlier, 2 for later). Respond with Yes, No, 1–5, Wait, Wave, Head Nod/Shake, or ASL words.";
  updateGuidance(guidance, DEFAULT_SIGNS);
  globalForDemo.__unmuteDemoCall = { stage: "greeting", turnsCount: 1 };

  return {
    stage: "greeting",
    turns,
    guidance,
    suggestedSigns: DEFAULT_SIGNS,
    tone: "question",
    state,
  };
}

function buildResult(
  stage: DemoStage,
  turns: DemoTurn[],
  guidance: string,
  suggestedSigns: GestureKey[],
  tone: MessageTone
): DemoCallResponse {
  appendTurns(turns, tone);
  updateGuidance(guidance, suggestedSigns);
  if (stage === "ended") {
    setSessionContext({ callActive: false });
  }
  const prev = globalForDemo.__unmuteDemoCall;
  globalForDemo.__unmuteDemoCall = {
    stage,
    turnsCount: (prev?.turnsCount ?? 1) + 1,
  };
  return {
    stage,
    turns,
    guidance,
    suggestedSigns,
    tone,
    state: getSessionState(),
  };
}

export async function signalDemoCall(input: {
  gesture?: GestureKey;
  text?: string;
}): Promise<DemoCallResponse> {
  const mem = getMemory();
  if (!mem) {
    throw new Error("Dial the demo call first.");
  }

  const gesture = input.gesture;
  const rawText = input.text?.trim() || "";
  if (!gesture && !rawText) {
    throw new Error("Provide a gesture or a phrase.");
  }

  const signLabel = gesture ? DEFAULT_CUSTOM_SIGNS[gesture] : rawText;
  addMessage({
    speaker: "user_sign",
    text: rawText || signLabel,
    tone: "neutral",
    gesture,
  });

  const name = getCallerName();
  const lower = rawText.toLowerCase();

  if (gesture === "Closed_Fist" || /\b(wait|hold|repeat|slow)\b/i.test(lower)) {
    return buildResult(
      mem.stage,
      [
        {
          speaker: "agent",
          text: `One second please — ${name} is checking that and asks if you could hold on just a moment.`,
        },
        {
          speaker: "receptionist",
          text: "No rush at all! Take your time, I'm right here whenever you're ready.",
        },
      ],
      "Caller is holding for you. Sign Yes, No, 1–5, or send an ASL phrase when ready.",
      DEFAULT_SIGNS,
      "neutral"
    );
  }

  const isExplicitGoodbye =
    gesture === "ILoveYou" ||
    (gesture !== "Open_Palm" &&
      /\b(bye|goodbye|see you|hang up)\b/i.test(lower)) ||
    (gesture === "Open_Palm" &&
      (mem.stage === "agreed" || mem.turnsCount >= 4));

  if (isExplicitGoodbye) {
    return buildResult(
      "ended",
      [
        {
          speaker: "agent",
          text: `${name} is waving goodbye and says thank you so much for chatting! Have a great day.`,
        },
        {
          speaker: "receptionist",
          text: `Thank you too, ${name}! Talk soon, goodbye!`,
        },
      ],
      "Call ended cleanly. Click Demo a Call anytime to run again.",
      [],
      "confirmed"
    );
  }

  if (gesture === "Open_Palm") {
    return buildResult(
      "discussing",
      [
        {
          speaker: "agent",
          text: `${name} says hi and is waving hello!`,
        },
        {
          speaker: "receptionist",
          text: `Hey ${name}! Good to connect with you — does option 1 or 2 work better for you?`,
        },
      ],
      "Greeted them! Show Yes, No, 1–5, or nod/shake your head to answer.",
      ["Thumb_Up", "Fingers_1", "Fingers_2"],
      "question"
    );
  }

  if (gesture === "Victory" || /\bthank/i.test(lower)) {
    return buildResult(
      mem.stage,
      [
        {
          speaker: "agent",
          text: `${name} says thank you very much!`,
        },
        {
          speaker: "receptionist",
          text: "You're very welcome! Anything else you want to add before we wrap up?",
        },
      ],
      "Thanked them. Wave goodbye or nod to wrap up.",
      ["Open_Palm", "Thumb_Up", "Head_Nod"],
      "confirmed"
    );
  }

  if (
    gesture === "Thumb_Down" ||
    gesture === "Head_Shake" ||
    /\b(no|nope|not today|can't|cant|different)\b/i.test(lower)
  ) {
    return buildResult(
      "discussing",
      [
        {
          speaker: "agent",
          text: `Actually, ${name} says no to that option — could we try another time or talk through an alternative?`,
        },
        {
          speaker: "receptionist",
          text: "Totally fine! Pick a number 1 to 5 that works best, or let me know what you'd prefer.",
        },
      ],
      "They asked for another option — show 1–5, type/sign an ASL phrase, or nod Yes.",
      ["Fingers_1", "Fingers_2", "Fingers_3"],
      "question"
    );
  }

  // A typed "1" to "5" (or "option 2") answers like the finger gesture, which is off in a call.
  const typedNumber = !gesture ? lower.match(/^(?:option\s*)?([1-5])$/)?.[1] : undefined;
  if (
    typedNumber ||
    gesture === "Fingers_1" ||
    gesture === "Fingers_2" ||
    gesture === "Fingers_3" ||
    gesture === "Fingers_4" ||
    gesture === "Fingers_5" ||
    gesture === "Pointing_Up"
  ) {
    const num =
      typedNumber ??
      (gesture === "Fingers_1" || gesture === "Pointing_Up"
        ? "1"
        : gesture === "Fingers_2"
          ? "2"
          : gesture === "Fingers_3"
            ? "3"
            : gesture === "Fingers_4"
              ? "4"
              : "5");
    return buildResult(
      "agreed",
      [
        {
          speaker: "agent",
          text: `${name} would like option ${num}, please!`,
        },
        {
          speaker: "receptionist",
          text: `Option ${num} works great on my end! Should we lock that in?`,
        },
      ],
      `They confirmed option ${num} works — nod Yes / thumbs up to confirm, or Wave to say goodbye.`,
      ["Thumb_Up", "Head_Nod", "Open_Palm"],
      "confirmed"
    );
  }

  if (
    gesture === "Thumb_Up" ||
    gesture === "Head_Nod" ||
    /^(yes|yeah|yep|sounds good|ok|okay)\b/i.test(lower)
  ) {
    return buildResult(
      "agreed",
      [
        {
          speaker: "agent",
          text: `Yes, ${name} confirms that sounds great!`,
        },
        {
          speaker: "receptionist",
          text: `Awesome, we're all set then! Let me know if you need anything else, ${name}.`,
        },
      ],
      "Agreed! Wave goodbye or sign Thanks to wrap up the call.",
      ["Open_Palm", "Victory"],
      "confirmed"
    );
  }

  // ASL phrases or custom whispers ("Hi", "How are you", "I am good", etc.)
  const isGreeting = /\b(hi|hello|how are you|good morning|good afternoon)\b/i.test(
    lower
  );
  const isFeelingGood = /\b(i am good|i'm good|doing well|great)\b/i.test(lower);

  const agentLine = rawText
    ? `${name} says: "${rawText}".`
    : `${name} signaled: ${signLabel}.`;
  const callerLine = isGreeting
    ? `Hi ${name}! I'm doing well, thanks for asking — how are you doing today?`
    : isFeelingGood
      ? "Glad to hear it! So does today still work for you — yes or no?"
      : "Got it, thanks for letting me know! Does that work for you — yes or no?";

  return buildResult(
    "discussing",
    [
      { speaker: "agent", text: agentLine },
      { speaker: "receptionist", text: callerLine },
    ],
    "Message relayed! Respond with Yes, No, Head Nod/Shake, or another ASL phrase.",
    ["Thumb_Up", "Thumb_Down", "Open_Palm"],
    "neutral"
  );
}
