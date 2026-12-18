import { createInitialCalendarEvents, DEMO_PRESETS } from "./presets";
import type {
  AppMode,
  CalendarEvent,
  CallMessage,
  EmailArtifact,
  GestureKey,
  SessionState,
  SignEvent,
  ToolTraceItem,
} from "./types";

const globalForStore = globalThis as unknown as {
  __signRelayState?: SessionState;
};

function createFreshState(): SessionState {
  const defaultPreset = DEMO_PRESETS[0];
  return {
    activeMode: "call",
    activeGoal: defaultPreset.goal,
    targetBusiness: defaultPreset.targetBusiness,
    userName: "Mike",
    userEmail: process.env.DEMO_USER_EMAIL || "mike@example.com",
    callActive: false,
    messages: [],
    toolTraces: [],
    calendar: createInitialCalendarEvents(),
    emails: [],
    pendingUserSigns: [],
    lastGuidance:
      "Pick a scenario and click Start Call, or show a gesture in the camera to steer live.",
    suggestedSigns: ["Thumb_Up", "Fingers_5", "Victory"],
  };
}

export function getSessionState(): SessionState {
  if (!globalForStore.__signRelayState) {
    globalForStore.__signRelayState = createFreshState();
  }
  return globalForStore.__signRelayState;
}

export function resetSessionState(overrides?: Partial<Pick<SessionState, "activeMode" | "activeGoal" | "targetBusiness" | "userName" | "userEmail">>): SessionState {
  const fresh = createFreshState();
  if (overrides) {
    if (overrides.activeMode !== undefined) fresh.activeMode = overrides.activeMode;
    if (overrides.activeGoal !== undefined) fresh.activeGoal = overrides.activeGoal;
    if (overrides.targetBusiness !== undefined) fresh.targetBusiness = overrides.targetBusiness;
    if (overrides.userName !== undefined) fresh.userName = overrides.userName;
    if (overrides.userEmail !== undefined) fresh.userEmail = overrides.userEmail;
  }
  globalForStore.__signRelayState = fresh;
  return fresh;
}

export function setSessionContext(partial: {
  activeMode?: AppMode;
  activeGoal?: string;
  targetBusiness?: string;
  userName?: string;
  userEmail?: string;
  callActive?: boolean;
}): SessionState {
  const state = getSessionState();
  if (partial.activeMode !== undefined) state.activeMode = partial.activeMode;
  if (partial.activeGoal !== undefined) state.activeGoal = partial.activeGoal;
  if (partial.targetBusiness !== undefined) state.targetBusiness = partial.targetBusiness;
  if (partial.userName !== undefined) state.userName = partial.userName;
  if (partial.userEmail !== undefined) state.userEmail = partial.userEmail;
  if (partial.callActive !== undefined) state.callActive = partial.callActive;
  return state;
}

export function addMessage(msg: Omit<CallMessage, "id" | "timestamp">): CallMessage {
  const state = getSessionState();
  const entry: CallMessage = {
    ...msg,
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
  };
  state.messages.push(entry);
  return entry;
}

export function addToolTrace(trace: Omit<ToolTraceItem, "id" | "timestamp">): ToolTraceItem {
  const state = getSessionState();
  const entry: ToolTraceItem = {
    ...trace,
    id: `tool-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
  };
  state.toolTraces.push(entry);
  return entry;
}

export function addCalendarEvent(event: Omit<CalendarEvent, "id">): CalendarEvent {
  const state = getSessionState();
  const entry: CalendarEvent = {
    ...event,
    id: `cal-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  };
  state.calendar.push(entry);
  return entry;
}

export function addEmailArtifact(email: Omit<EmailArtifact, "id" | "sentAt">): EmailArtifact {
  const state = getSessionState();
  const entry: EmailArtifact = {
    ...email,
    id: `email-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sentAt: new Date().toISOString(),
  };
  state.emails.push(entry);
  return entry;
}

export function pushUserSign(sign: SignEvent): void {
  const state = getSessionState();
  state.pendingUserSigns.push(sign);
}

export function popPendingUserSigns(): SignEvent[] {
  const state = getSessionState();
  const items = [...state.pendingUserSigns];
  state.pendingUserSigns = [];
  return items;
}

export function updateGuidance(guidance: string, suggestedSigns: GestureKey[]): void {
  const state = getSessionState();
  state.lastGuidance = guidance;
  state.suggestedSigns = suggestedSigns;
}
