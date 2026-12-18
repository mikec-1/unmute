import {
  DEFAULT_CUSTOM_SIGNS,
  DEMO_PRESETS,
  getTodayISO,
  getTomorrowISO,
  VIENNA_BUSINESS_DIRECTORY,
} from "./presets";
import {
  addMessage,
  getSessionState,
  resetSessionState,
  setSessionContext,
  updateGuidance,
} from "./store";
import { executeAgentTool } from "./tools";
import type { GestureKey, MessageTone, SessionState } from "./types";

export type DemoStage = "offered_today" | "offered_tomorrow" | "booked" | "ended";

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

const OPENING_GUIDANCE =
  "2 PM conflicts with your Algorithms Lecture (14:00–15:30). 5 PM is free — show 5 PM or Confirm to book, or Wait to hold.";

const TODAY_SIGNS: GestureKey[] = ["Fingers_5", "Thumb_Up", "Closed_Fist"];
const AFTER_TWO_PM_SIGNS: GestureKey[] = ["Fingers_5", "Thumb_Up", "Thumb_Down"];
const TOMORROW_SIGNS: GestureKey[] = ["Thumb_Up", "Closed_Fist"];
const DONE_SIGNS: GestureKey[] = ["ILoveYou"];

const TWO_PM = /\b(?:2(?::00)?\s*p\.?\s*m\.?|14:00)\b/i;
const FIVE_PM = /\b(?:5(?::00)?\s*p\.?\s*m\.?|17:00)\b/i;
const YES = /\b(?:yes|yeah|yep|confirm)\b/i;
const DECLINE = /\b(?:no|nope)\b|\btomorrow\b|\banother day\b/i;
const GOODBYE = /thank|\bbye\b|goodbye/i;
const WAIT = /\b(?:wait|hold on|hold)\b/i;
const ELEVEN_THIRTY = /\b11:30\b/;

type Intent = "end" | "wait" | "ogk" | "two" | "five" | "tomorrow" | "eleven" | "relay";

interface Memory {
  stage: DemoStage;
  signs: GestureKey[];
  address: string;
}

interface Slot {
  title: string;
  startTime: string;
  endTime: string;
}

interface BookedSlot {
  date: string;
  startTime: string;
  endTime: string;
  agentText: string;
  receptionistText: string;
  guidance: string;
  subject: string;
  body: string;
}

// ponytail: one demo per server process, same ceiling as the session store
const globalForDemo = globalThis as { __unmuteDemoCall?: Memory };

function memory(): Memory | null {
  const saved = globalForDemo.__unmuteDemoCall;
  if (!saved) return null;
  const state = getSessionState();
  if (state.messages.length === 0 && !state.callActive) return null;
  return saved;
}

function patientName(): string {
  return getSessionState().userName.trim() || "Mike";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function readAddress(lookup: Record<string, unknown>): string {
  const matches = lookup.matches;
  const first = Array.isArray(matches) ? asRecord(matches[0]) : null;
  if (typeof first?.address === "string" && first.address) return first.address;
  return (
    VIENNA_BUSINESS_DIRECTORY.find((entry) => entry.name === "Ordination Dr. Huber")?.address ??
    "Vienna"
  );
}

function readSlots(result: Record<string, unknown>): Slot[] {
  if (!Array.isArray(result.busySlots)) return [];
  const slots: Slot[] = [];
  for (const item of result.busySlots) {
    const slot = asRecord(item);
    if (!slot) continue;
    slots.push({
      title: typeof slot.title === "string" ? slot.title : "Busy",
      startTime: typeof slot.startTime === "string" ? slot.startTime : "?",
      endTime: typeof slot.endTime === "string" ? slot.endTime : "?",
    });
  }
  return slots;
}

function readConflict(result: Record<string, unknown>): Slot | null {
  if (result.conflictDetected !== true) return null;
  const event = asRecord(result.conflictingEvent);
  return {
    title: typeof event?.title === "string" ? event.title : "another event",
    startTime: typeof event?.startTime === "string" ? event.startTime : "?",
    endTime: typeof event?.endTime === "string" ? event.endTime : "?",
  };
}

function toMinutes(hhmm: string): number {
  const [hours, mins] = hhmm.split(":").map((part) => Number(part));
  return (Number.isFinite(hours) ? hours : 0) * 60 + (Number.isFinite(mins) ? mins : 0);
}

function overlapping(start: string, end: string, slots: Slot[]): Slot | undefined {
  const from = toMinutes(start);
  const to = toMinutes(end);
  return slots.find((slot) => from < toMinutes(slot.endTime) && toMinutes(slot.startTime) < to);
}

function say(
  lines: Array<{ speaker: "agent" | "receptionist"; text: string; tone: MessageTone }>
): DemoTurn[] {
  for (const line of lines) {
    addMessage({ speaker: line.speaker, text: line.text, tone: line.tone });
  }
  return lines.map(({ speaker, text }) => ({ speaker, text }));
}

function finish(args: {
  stage: DemoStage;
  turns: DemoTurn[];
  guidance: string;
  suggestedSigns: GestureKey[];
  tone: MessageTone;
}): DemoCallResponse {
  const saved = globalForDemo.__unmuteDemoCall;
  if (saved) {
    saved.stage = args.stage;
    saved.signs = args.suggestedSigns;
  }
  updateGuidance(args.guidance, args.suggestedSigns);
  return { ...args, state: getSessionState() };
}

function intentFor(gesture: GestureKey | undefined, text: string, stage: DemoStage): Intent {
  const sign =
    gesture === "Open_Palm"
      ? "Fingers_5"
      : gesture === "Head_Nod"
        ? "Thumb_Up"
        : gesture === "Head_Shake"
          ? "Thumb_Down"
          : gesture;

  if (sign === "ILoveYou" || (!sign && GOODBYE.test(text))) return "end";
  if (sign === "Closed_Fist" || (!sign && WAIT.test(text))) return "wait";
  if (sign === "Victory") return "ogk";
  if (sign === "Fingers_2" || (!sign && TWO_PM.test(text))) return "two";
  if (sign === "Fingers_5" || (!sign && FIVE_PM.test(text))) return "five";
  if (!sign && ELEVEN_THIRTY.test(text) && stage === "offered_tomorrow") return "eleven";
  if (sign === "Thumb_Down" || (!sign && DECLINE.test(text))) return "tomorrow";
  if (sign === "Thumb_Up" || (!sign && YES.test(text))) {
    if (stage === "offered_tomorrow") return "eleven";
    if (stage === "offered_today") return "five";
  }
  return "relay";
}

function relayLine(phrase: string): string {
  const key = phrase.trim().toLowerCase().replace(/[.!?]+$/g, "");
  const who = patientName();
  if (key === "hi" || key === "hello" || key === "hey") return `Hi — ${who} says hello.`;
  if (key === "how are you") return `${who} asked me to ask: how are you today?`;
  if (key === "i am good" || key === "i'm good" || key === "im good") {
    return `${who} wanted me to tell you he's doing well.`;
  }
  return `${who} asked me to pass this along: "${phrase.trim()}".`;
}

function slotReminder(stage: DemoStage): string {
  const who = patientName();
  if (stage === "offered_tomorrow") {
    return `That's lovely, thank you. Tomorrow we have 10 AM or 11:30 AM — 11:30 is the one that fits ${who}.`;
  }
  if (stage === "booked") {
    return `What a kind thing to pass on. ${who} is already on the book — just say goodbye whenever you're ready.`;
  }
  if (stage === "ended") return "It was lovely talking with you. Goodbye for now.";
  return `That's lovely, thank you. We still have 2 PM or 5 PM today — 5 PM is the one that fits ${who}.`;
}

function coaching(stage: DemoStage): string {
  if (stage === "offered_tomorrow") {
    return "10:00 conflicts with Team Sync (10:00–11:00). 11:30 AM is free — Confirm to book, or Wait to hold.";
  }
  if (stage === "booked") return "Appointment booked. Show Thanks to wrap up the call.";
  if (stage === "ended") return "The call has ended.";
  return OPENING_GUIDANCE;
}

function logSign(gesture: GestureKey | undefined, text: string | undefined): string {
  const phrase = text?.trim() || (gesture ? DEFAULT_CUSTOM_SIGNS[gesture] : "Signal");
  addMessage({
    speaker: "user_sign",
    text: phrase,
    tone: "neutral",
    gesture,
  });
  return phrase;
}

async function sendMail(subject: string, body: string): Promise<Record<string, unknown>> {
  const state = getSessionState();
  return executeAgentTool("send_confirmation_email", {
    to: state.userEmail,
    subject,
    body,
  });
}

function alreadySettled(saved: Memory): DemoCallResponse {
  if (saved.stage === "ended") {
    return finish({
      stage: "ended",
      turns: say([
        { speaker: "agent", text: "We've already wrapped up. Thank you again.", tone: "confirmed" },
        { speaker: "receptionist", text: "Goodbye!", tone: "confirmed" },
      ]),
      guidance: "The call has ended.",
      suggestedSigns: DONE_SIGNS,
      tone: "confirmed",
    });
  }
  const who = patientName();
  return finish({
    stage: "booked",
    turns: say([
      {
        speaker: "agent",
        text: `We're already booked, so I won't put ${who} on the calendar twice.`,
        tone: "confirmed",
      },
      {
        speaker: "receptionist",
        text: "You're all set on our side. Anything else before we say goodbye?",
        tone: "confirmed",
      },
    ]),
    guidance: `${who} is already booked. Show Thanks to wrap up.`,
    suggestedSigns: DONE_SIGNS,
    tone: "confirmed",
  });
}

function toolFailed(saved: Memory, detail: string): DemoCallResponse {
  return finish({
    stage: saved.stage,
    turns: say([
      { speaker: "agent", text: `I wasn't able to lock that in. ${detail}`, tone: "conflict" },
      { speaker: "receptionist", text: "We can try another time whenever you're ready.", tone: "conflict" },
    ]),
    guidance: detail,
    suggestedSigns: saved.signs,
    tone: "conflict",
  });
}

async function confirmSlot(saved: Memory, slot: BookedSlot): Promise<DemoCallResponse> {
  if (saved.stage === "booked" || saved.stage === "ended") return alreadySettled(saved);

  const booked = await executeAgentTool("book_calendar_event", {
    title: "General Checkup - Dr. Huber",
    date: slot.date,
    startTime: slot.startTime,
    endTime: slot.endTime,
    location: saved.address,
    notes: `ÖGK general checkup for ${patientName()}. Booked by Unmute.`,
  });

  if (typeof booked.error === "string") return toolFailed(saved, booked.error);

  const conflict = readConflict(booked);
  if (conflict) {
    const who = patientName();
    return finish({
      stage: saved.stage,
      turns: say([
        {
          speaker: "agent",
          text: `I won't book ${slot.startTime} — ${who} already has ${conflict.title} from ${conflict.startTime} to ${conflict.endTime}.`,
          tone: "conflict",
        },
        {
          speaker: "receptionist",
          text: `I understand. Would another time work better for ${who}?`,
          tone: "conflict",
        },
      ]),
      guidance: `${slot.startTime} conflicts with ${conflict.title} (${conflict.startTime}–${conflict.endTime}). Pick another open time.`,
      suggestedSigns: saved.signs,
      tone: "conflict",
    });
  }

  if (booked.booked !== true) {
    return toolFailed(saved, "The calendar didn't accept that time.");
  }

  const mailed = await sendMail(slot.subject, slot.body);
  const emailNote =
    mailed.sent === true ? "" : " The appointment is saved, but the confirmation email did not send.";

  return finish({
    stage: "booked",
    turns: say([
      { speaker: "agent", text: slot.agentText, tone: "confirmed" },
      { speaker: "receptionist", text: slot.receptionistText, tone: "confirmed" },
    ]),
    guidance: `${slot.guidance}${emailNote}`,
    suggestedSigns: DONE_SIGNS,
    tone: "confirmed",
  });
}

async function chooseTwoPm(saved: Memory): Promise<DemoCallResponse> {
  if (saved.stage === "booked" || saved.stage === "ended") return alreadySettled(saved);
  const who = patientName();
  const result = await executeAgentTool("book_calendar_event", {
    title: "General Checkup - Dr. Huber",
    date: getTodayISO(),
    startTime: "14:00",
    endTime: "14:30",
    location: saved.address,
    notes: `Requested 2 PM checkup for ${who}.`,
  });

  if (typeof result.error === "string") return toolFailed(saved, result.error);

  const conflict = readConflict(result);
  if (conflict) {
    return finish({
      stage: "offered_today",
      turns: say([
        {
          speaker: "agent",
          text: `I can't book 2 PM — ${who} already has ${conflict.title} from ${conflict.startTime} to ${conflict.endTime}. I won't double-book. Is 5 PM still free?`,
          tone: "conflict",
        },
        {
          speaker: "receptionist",
          text: `Of course. Would 5 PM work for ${who} instead?`,
          tone: "conflict",
        },
      ]),
      guidance: `2 PM conflicts with ${conflict.title} (${conflict.startTime}–${conflict.endTime}). 5 PM is free — show 5 PM or Confirm to book, or Decline for another day.`,
      suggestedSigns: AFTER_TWO_PM_SIGNS,
      tone: "conflict",
    });
  }

  if (result.booked === true) {
    const mailed = await sendMail(
      `Dr. Huber checkup today at 2 PM`,
      `Hello ${who},\n\nYou are booked with Ordination Dr. Huber today from 14:00 to 14:30. Please bring your e-card.\n\n— Unmute`
    );
    const emailNote = mailed.sent === true ? "" : " The confirmation email did not send.";
    return finish({
      stage: "booked",
      turns: say([
        {
          speaker: "agent",
          text: `2 PM was actually free, so I've booked ${who} today from 2:00 to 2:30.`,
          tone: "confirmed",
        },
        {
          speaker: "receptionist",
          text: `All set! ${who} is booked with Dr. Huber today at 2 PM. Please bring his e-card!`,
          tone: "confirmed",
        },
      ]),
      guidance: `Booked today 14:00–14:30 with Dr. Huber.${emailNote} Show Thanks to wrap up.`,
      suggestedSigns: DONE_SIGNS,
      tone: "confirmed",
    });
  }

  return toolFailed(saved, "The calendar didn't accept 2 PM.");
}

async function chooseFivePm(saved: Memory): Promise<DemoCallResponse> {
  const who = patientName();
  const today = getTodayISO();
  return confirmSlot(saved, {
    date: today,
    startTime: "17:00",
    endTime: "17:30",
    agentText: `5 PM works. Please book ${who} today from 5:00 to 5:30.`,
    receptionistText: `All set! ${who} is booked with Dr. Huber today at 5 PM. Please bring his e-card!`,
    guidance: `Booked today 17:00–17:30 with Dr. Huber. Confirmation sent to ${getSessionState().userEmail}. Show Thanks to wrap up.`,
    subject: "Dr. Huber checkup today at 5 PM",
    body: `Hello ${who},\n\nYou are booked with Ordination Dr. Huber today from 17:00 to 17:30. Please bring your e-card.\n\n— Unmute`,
  });
}

async function offerTomorrow(saved: Memory): Promise<DemoCallResponse> {
  if (saved.stage === "booked" || saved.stage === "ended") return alreadySettled(saved);
  const tomorrow = getTomorrowISO();
  const result = await executeAgentTool("check_calendar", { date: tomorrow });
  if (typeof result.error === "string") return toolFailed(saved, result.error);

  const busy = readSlots(result);
  const morning = busy.find((slot) => slot.startTime === "10:00") ?? busy[0];
  const lateConflict = overlapping("11:30", "12:00", busy);
  const flag = morning
    ? `${morning.startTime} conflicts with ${morning.title} (${morning.startTime}–${morning.endTime}).`
    : "Tomorrow morning is clear.";
  const offer = lateConflict
    ? `11:30 also conflicts with ${lateConflict.title}.`
    : "11:30 AM is free — Confirm to book, or Wait to hold.";
  const who = patientName();

  return finish({
    stage: "offered_tomorrow",
    turns: say([
      {
        speaker: "agent",
        text: `Today isn't a fit for ${who}. What do you have open tomorrow?`,
        tone: "question",
      },
      {
        speaker: "receptionist",
        text: "Tomorrow we have 10 AM or 11:30 AM.",
        tone: "conflict",
      },
    ]),
    guidance: `${flag} ${offer}`,
    suggestedSigns: TOMORROW_SIGNS,
    tone: "conflict",
  });
}

async function chooseElevenThirty(saved: Memory): Promise<DemoCallResponse> {
  const who = patientName();
  const tomorrow = getTomorrowISO();
  return confirmSlot(saved, {
    date: tomorrow,
    startTime: "11:30",
    endTime: "12:00",
    agentText: `11:30 tomorrow works. Please book ${who} from 11:30 to 12:00.`,
    receptionistText: `All set! ${who} is booked with Dr. Huber tomorrow at 11:30 AM. Please bring his e-card!`,
    guidance: `Booked tomorrow 11:30–12:00 with Dr. Huber. Confirmation sent to ${getSessionState().userEmail}. Show Thanks to wrap up.`,
    subject: "Dr. Huber checkup tomorrow at 11:30 AM",
    body: `Hello ${who},\n\nYou are booked with Ordination Dr. Huber tomorrow from 11:30 to 12:00. Please bring your e-card.\n\n— Unmute`,
  });
}

function hold(saved: Memory): DemoCallResponse {
  return finish({
    stage: saved.stage,
    turns: say([
      { speaker: "agent", text: "Could you hold on for one moment, please?", tone: "neutral" },
      { speaker: "receptionist", text: "Take your time, I'm right here!", tone: "neutral" },
    ]),
    guidance: `Holding. ${coaching(saved.stage)}`,
    suggestedSigns: saved.signs,
    tone: "neutral",
  });
}

function askOgk(saved: Memory): DemoCallResponse {
  const who = patientName();
  return finish({
    stage: saved.stage,
    turns: say([
      {
        speaker: "agent",
        text: `Before we lock a time — do you accept ÖGK, and what should ${who} bring?`,
        tone: "question",
      },
      {
        speaker: "receptionist",
        text: "Yes, we accept ÖGK. Please bring his e-card to the visit.",
        tone: "neutral",
      },
    ]),
    guidance: `ÖGK is accepted. Bring the e-card. ${coaching(saved.stage)}`,
    suggestedSigns: saved.signs,
    tone: "question",
  });
}

function wrapUp(): DemoCallResponse {
  const who = patientName();
  setSessionContext({ callActive: false });
  return finish({
    stage: "ended",
    turns: say([
      {
        speaker: "agent",
        text: `Thank you so much — that's everything ${who} needed. Have a lovely day.`,
        tone: "confirmed",
      },
      {
        speaker: "receptionist",
        text: `You're very welcome. Goodbye, and we'll look forward to seeing ${who}.`,
        tone: "confirmed",
      },
    ]),
    guidance: "Call finished. Show Thanks if you want to say it once more.",
    suggestedSigns: DONE_SIGNS,
    tone: "confirmed",
  });
}

function relay(saved: Memory, phrase: string): DemoCallResponse {
  const offering = saved.stage === "offered_today" || saved.stage === "offered_tomorrow";
  const tone: MessageTone =
    saved.stage === "booked" || saved.stage === "ended" ? "confirmed" : offering ? "conflict" : "neutral";
  return finish({
    stage: saved.stage,
    turns: say([
      { speaker: "agent", text: relayLine(phrase), tone: "neutral" },
      { speaker: "receptionist", text: slotReminder(saved.stage), tone: "neutral" },
    ]),
    guidance: `They heard you. ${coaching(saved.stage)}`,
    suggestedSigns: saved.stage === "booked" || saved.stage === "ended" ? DONE_SIGNS : saved.signs,
    tone,
  });
}

export async function dialDemoCall(input: {
  userName?: string;
  userEmail?: string;
}): Promise<DemoCallResponse> {
  const preset = DEMO_PRESETS.find((item) => item.id === "doctor-huber");
  const userName = input.userName?.trim();
  const userEmail = input.userEmail?.trim();
  globalForDemo.__unmuteDemoCall = undefined;
  resetSessionState({
    activeMode: "call",
    activeGoal:
      preset?.goal ??
      "Book a general checkup appointment today if possible, confirm ÖGK insurance acceptance, and send confirmation email.",
    targetBusiness: "Ordination Dr. Huber",
    ...(userName ? { userName } : {}),
    ...(userEmail ? { userEmail } : {}),
  });
  setSessionContext({ callActive: true });

  const lookup = await executeAgentTool("lookup_business", { query: "Ordination Dr. Huber" });
  await executeAgentTool("check_calendar", { date: getTodayISO() });

  globalForDemo.__unmuteDemoCall = {
    stage: "offered_today",
    signs: TODAY_SIGNS,
    address: readAddress(lookup),
  };

  const who = patientName();
  return finish({
    stage: "offered_today",
    turns: say([
      {
        speaker: "receptionist",
        text: "Ordination Dr. Huber, good afternoon! How can I help you today?",
        tone: "neutral",
      },
      {
        speaker: "agent",
        text: `Hi, I'm Unmute calling on behalf of ${who} to book a general checkup today and confirm you accept ÖGK.`,
        tone: "neutral",
      },
      {
        speaker: "receptionist",
        text: `Yes, we accept ÖGK! Today we only have 2 PM or 5 PM available — which works for ${who}?`,
        tone: "conflict",
      },
    ]),
    guidance: OPENING_GUIDANCE,
    suggestedSigns: TODAY_SIGNS,
    tone: "conflict",
  });
}

export async function signalDemoCall(input: {
  gesture?: GestureKey;
  text?: string;
}): Promise<DemoCallResponse> {
  const saved = memory();
  if (!saved) throw new Error("Dial the demo call first.");
  if (!input.gesture && !input.text?.trim()) {
    throw new Error("Send a gesture or a phrase.");
  }

  const phrase = logSign(input.gesture, input.text);

  switch (intentFor(input.gesture, input.text ?? "", saved.stage)) {
    case "end":
      return wrapUp();
    case "wait":
      return hold(saved);
    case "ogk":
      return askOgk(saved);
    case "two":
      return chooseTwoPm(saved);
    case "five":
      return chooseFivePm(saved);
    case "tomorrow":
      return offerTomorrow(saved);
    case "eleven":
      return chooseElevenThirty(saved);
    default:
      return relay(saved, phrase);
  }
}
