export type AppMode = "call" | "vision";

export type GestureKey =
  | "Thumb_Up"
  | "Thumb_Down"
  | "Open_Palm"
  | "Closed_Fist"
  | "Pointing_Up"
  | "Victory"
  | "ILoveYou"
  | "Fingers_1"
  | "Fingers_2"
  | "Fingers_3"
  | "Fingers_4"
  | "Fingers_5"
  | "Head_Nod"
  | "Head_Shake";

export interface SignEvent {
  gesture: GestureKey;
  meaning: string;
  confidence: number;
  source: "camera" | "button" | "keyboard";
  timestamp: string;
}

export type CustomSignMap = Record<GestureKey, string>;

export type MessageTone = "neutral" | "question" | "conflict" | "confirmed";

export interface CallMessage {
  id: string;
  speaker: "receptionist" | "agent" | "user_sign" | "system";
  text: string;
  timestamp: string;
  tone?: MessageTone;
  gesture?: GestureKey;
}

export interface ToolTraceItem {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  result: Record<string, unknown>;
  status: "success" | "error";
  timestamp: string;
  durationMs: number;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  location?: string;
  notes?: string;
  bookedByAgent?: boolean;
}

export interface EmailArtifact {
  id: string;
  to: string;
  subject: string;
  body: string;
  sentAt: string;
  provider: "resend" | "simulated";
  status: "sent" | "simulated" | "failed";
  providerId?: string;
  error?: string;
}

export interface DemoPreset {
  id: string;
  label: string;
  targetBusiness: string;
  goal: string;
  userContext: string;
  sampleReceptionistLine: string;
}

export interface SessionState {
  activeMode: AppMode;
  activeGoal: string;
  targetBusiness: string;
  userName: string;
  userEmail: string;
  callActive: boolean;
  messages: CallMessage[];
  toolTraces: ToolTraceItem[];
  calendar: CalendarEvent[];
  emails: EmailArtifact[];
  pendingUserSigns: SignEvent[];
  lastGuidance: string;
  suggestedSigns: GestureKey[];
}

export type AgentInputType =
  | "start_call"
  | "receptionist_speech"
  | "sign"
  | "text"
  | "camera_frame";

export interface AgentRequest {
  mode: AppMode;
  inputType: AgentInputType;
  payload: string;
  gesture?: GestureKey;
  goal?: string;
  targetBusiness?: string;
  userName?: string;
  userEmail?: string;
  customSigns?: Partial<CustomSignMap>;
  imageBase64?: string;
  /**
   * Recent call lines sent by the Mazed worker ("CALLER: …", "UNMUTE: …").
   * When set, Grok composes from this instead of the server transcript and
   * does not log to the server store (the live call transcript lives in the room).
   */
  transcript?: string[];
  /** Worker request time (ns); a hint from an older request never overwrites a newer one. */
  requestStamp?: number;
}

export interface AgentResponse {
  spokenReply: string;
  guidanceForUser: string;
  suggestedSigns: GestureKey[];
  tone: MessageTone;
  toolsExecuted: string[];
  usedMockFallback?: boolean;
  /** Guidance only: 2-3 short first-person replies the user can tap to send. */
  suggestedReplies?: string[];
  /** Guidance only: personal details the other person asked for (full_name, phone, ...). */
  requestedDetails?: string[];
}
