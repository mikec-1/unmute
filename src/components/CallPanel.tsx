"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  AlertCircle,
  ArrowUp,
  CheckCircle2,
  Mic,
  MicOff,
  Pencil,
  Phone,
  PhoneCall,
  Sparkles,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { CallInviteCard } from "@/components/CallInviteCard";
import { DetailsRequestCard, MyDetailsEditor, useMyDetails } from "@/components/MyDetails";
import type { CallMessage, GestureKey } from "@/lib/types";
import type { PerceptStatus } from "@/lib/useLiveKitPercept";

export type ProductTab = "live" | "demo" | "vision";
export type DemoPhase = "idle" | "dialing" | "ringing" | "connected" | "ended";

interface CallPanelProps {
  activeTab: ProductTab;
  demoPhase: DemoPhase;
  callerName: string;
  targetBusiness: string;
  goal: string;
  callActive: boolean;
  elapsedLabel: string;
  messages: CallMessage[];
  lastGuidance: string;
  suggestedSigns?: GestureKey[];
  busy: boolean;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  onChangeTargetBusiness: (val: string) => void;
  onChangeGoal: (val: string) => void;
  onSendReceptionistLine: (text: string) => void;
  onSendUserMessage: (text: string) => void;
  /** Replies the agent suggests for the last question; a tap relays one like a sign. */
  replyOptions?: string[];
  /** Grok's summary of the call that just ended. */
  callSummary?: string | null;
  /** Personal details the caller just asked for (agent's info_request). */
  requestedDetails?: string[];
  onDismissDetails?: () => void;
  onStartLiveCall: () => void;
  onStartDemoCall: () => void;
  perceptStatus: PerceptStatus;
  perceptError: string | null;
  perceptMicEnabled: boolean;
  perceptCameraShared: boolean;
  perceptAgentJoined: boolean;
  perceptRoomName: string | null;
  perceptCalleeJoined: boolean;
  perceptSpeakerMuted: boolean;
  onTogglePerceptMic: () => void;
  onTogglePerceptSpeaker: () => void;
  onTogglePerceptCamera: () => void;
  liveCaption?: string | null;
  liveCaptionSpeaker?: "agent" | "receptionist" | null;
  agentSpeaking?: boolean;
}

const CLEAN_SIGN_NAMES: Record<GestureKey, string> = {
  Thumb_Up: "Yes",
  Thumb_Down: "No",
  Open_Palm: "Wave",
  Closed_Fist: "Wait",
  Pointing_Up: "1",
  Victory: "Thanks",
  ILoveYou: "Bye",
  Fingers_1: "1",
  Fingers_2: "2",
  Fingers_3: "3",
  Fingers_4: "4",
  Fingers_5: "5",
  Head_Nod: "Nod Yes",
  Head_Shake: "Shake No",
};

export function CallPanel({
  activeTab,
  demoPhase,
  callerName,
  targetBusiness,
  goal,
  callActive,
  elapsedLabel,
  messages,
  lastGuidance,
  suggestedSigns = [],
  busy,
  autoSpeak,
  onToggleAutoSpeak,
  onChangeTargetBusiness,
  onChangeGoal,
  onSendReceptionistLine,
  onSendUserMessage,
  replyOptions = [],
  callSummary = null,
  requestedDetails = [],
  onDismissDetails = () => {},
  onStartLiveCall,
  onStartDemoCall,
  perceptStatus,
  perceptError,
  perceptMicEnabled,
  perceptCameraShared,
  perceptAgentJoined,
  perceptRoomName,
  perceptCalleeJoined,
  perceptSpeakerMuted,
  onTogglePerceptMic,
  onTogglePerceptSpeaker,
  onTogglePerceptCamera,
  liveCaption = null,
  liveCaptionSpeaker = null,
  agentSpeaking = false,
}: CallPanelProps) {
  const [receptionistInput, setReceptionistInput] = useState("");
  const [userInput, setUserInput] = useState("");
  const [showGoalEditor, setShowGoalEditor] = useState(false);
  const [myDetails, setMyDetail] = useMyDetails();

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const scroller = bottomRef.current?.parentElement;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [messages, liveCaption]);

  useEffect(() => {
    if (activeTab !== "live") {
      setShowGoalEditor(false);
    }
  }, [activeTab]);

  const guidanceLower = lastGuidance.toLowerCase();
  const guidanceTone =
    guidanceLower.includes("hold") ||
    guidanceLower.includes("no ") ||
    guidanceLower.includes("another option")
      ? "question"
      : guidanceLower.includes("agreed") ||
          guidanceLower.includes("ended") ||
          guidanceLower.includes("confirmed") ||
          guidanceLower.includes("relayed")
        ? "confirmed"
        : "neutral";

  const isLive =
    perceptStatus === "connected" ||
    demoPhase === "connected" ||
    callActive;

  const eyebrowLabel =
    activeTab === "demo"
      ? demoPhase === "dialing"
        ? "Dialing"
        : demoPhase === "ringing"
          ? "Ringing"
          : demoPhase === "connected"
            ? "Demo call live"
            : demoPhase === "ended"
              ? "Demo ended"
              : "Interactive demo"
      : activeTab === "live"
        ? perceptStatus === "connected"
          ? perceptCalleeJoined
            ? "Live call"
            : "Waiting for answer"
          : "Real-time AI relay"
        : "Vision assist";

  const headingTitle =
    activeTab === "demo"
      ? "Interactive Demo Call"
      : activeTab === "vision"
        ? "Vision Assist"
        : targetBusiness.trim() || "Live Call";

  const remoteSpeakerLabel = activeTab === "demo" ? "Caller" : "Caller";

  return (
    <section className="flex h-full flex-col bg-[var(--panel)]">
      <div className="border-b border-[var(--hairline)] px-4 py-3.5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium text-[var(--ink-muted)]">
              {eyebrowLabel}
            </p>
            <div className="mt-0.5 flex items-center gap-2">
              <h2 className="font-display truncate text-xl font-semibold tracking-tight text-[var(--ink)]">
                {headingTitle}
              </h2>
              {activeTab === "live" && (
                <button
                  type="button"
                  onClick={() => setShowGoalEditor((v) => !v)}
                  title="Edit call target & topic"
                  className="p-1 text-[var(--ink-muted)] transition hover:text-[var(--ink)]"
                >
                  <Pencil className="h-3 w-3" strokeWidth={1.75} />
                </button>
              )}
            </div>
            {(isLive || goal.trim()) && (
              <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                {isLive ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-1.5 w-1.5 bg-[var(--live)]" />
                    <span className="tabular-nums font-mono text-[11px] font-medium text-[var(--live)]">
                      {elapsedLabel}
                    </span>
                    {goal.trim() ? (
                      <span className="text-[var(--ink-muted)]">· {goal}</span>
                    ) : null}
                  </span>
                ) : (
                  goal
                )}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {perceptStatus === "connected" ? (
              <>
                <span
                  className={`px-2 py-1 text-[11px] font-medium ${
                    perceptCalleeJoined || perceptAgentJoined
                      ? "bg-[var(--ink)] text-white"
                      : "bg-[var(--ink)]/10 text-[var(--ink-muted)]"
                  }`}
                >
                  {perceptCalleeJoined
                    ? "Answered"
                    : perceptAgentJoined
                      ? "Ready"
                      : "Joining…"}
                </span>
                <button
                  type="button"
                  onClick={onTogglePerceptCamera}
                  title={
                    perceptCameraShared
                      ? "Stop sharing camera with Unmute"
                      : "Share camera mid-call so Unmute can see & read objects"
                  }
                  className={`inline-flex items-center gap-1 border px-2 py-1.5 text-xs font-medium transition ${
                    perceptCameraShared
                      ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                      : "border-[var(--hairline)] text-[var(--ink)] hover:bg-[var(--canvas)]"
                  }`}
                >
                  {perceptCameraShared ? (
                    <>
                      <Video className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span className="hidden sm:inline">Cam Live</span>
                    </>
                  ) : (
                    <>
                      <VideoOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span className="hidden sm:inline">Share Cam</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={onTogglePerceptMic}
                  title={perceptMicEnabled ? "Mute mic" : "Unmute mic"}
                  className={`inline-flex items-center gap-1 border px-2 py-1.5 text-xs font-medium transition ${
                    perceptMicEnabled
                      ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                      : "border-[var(--hairline)] text-[var(--ink-muted)] hover:bg-[var(--canvas)] hover:text-[var(--ink)]"
                  }`}
                >
                  {perceptMicEnabled ? (
                    <Mic className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <MicOff className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onTogglePerceptSpeaker}
                  title={
                    perceptSpeakerMuted
                      ? "Unmute agent voice"
                      : "Mute agent voice"
                  }
                  className={`inline-flex items-center gap-1 border px-2 py-1.5 text-xs font-medium transition ${
                    perceptSpeakerMuted
                      ? "border-[var(--ink)] bg-[var(--ink)] text-white"
                      : "border-[var(--hairline)] text-[var(--ink)] hover:bg-[var(--canvas)]"
                  }`}
                >
                  {perceptSpeakerMuted ? (
                    <VolumeX className="h-3.5 w-3.5" strokeWidth={1.75} />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                  )}
                </button>
              </>
            ) : activeTab === "demo" ? (
              <button
                type="button"
                onClick={onToggleAutoSpeak}
                title={autoSpeak ? "Mute demo voices" : "Enable demo voices"}
                className="inline-flex items-center gap-1.5 border border-[var(--hairline)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] transition hover:bg-[var(--canvas)]"
              >
                {autoSpeak ? (
                  <>
                    <Volume2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    Voice
                  </>
                ) : (
                  <>
                    <VolumeX
                      className="h-3.5 w-3.5 text-[var(--ink-muted)]"
                      strokeWidth={1.75}
                    />
                    Muted
                  </>
                )}
              </button>
            ) : null}
          </div>
        </div>

        <AnimatePresence>
          {showGoalEditor && activeTab === "live" && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.16 }}
              className="overflow-hidden"
            >
              <div className="mt-3 grid grid-cols-1 gap-2 border border-[var(--hairline)] bg-[var(--canvas)] p-2.5">
                <input
                  type="text"
                  value={targetBusiness}
                  onChange={(e) => onChangeTargetBusiness(e.target.value)}
                  placeholder="Who are you calling? (optional)"
                  className="border border-[var(--hairline)] bg-[var(--panel)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--ink)]"
                />
                <input
                  type="text"
                  value={goal}
                  onChange={(e) => onChangeGoal(e.target.value)}
                  placeholder="Context or topic (optional)"
                  className="border border-[var(--hairline)] bg-[var(--panel)] px-2.5 py-1.5 text-xs text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--ink)]"
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {perceptError && (
          <p className="mt-2 border border-[var(--ink)] bg-[var(--ink)] px-2.5 py-1.5 text-xs text-white">
            {perceptError}
          </p>
        )}
      </div>

      {activeTab === "live" &&
        perceptStatus === "connected" &&
        perceptRoomName && (
          <CallInviteCard
            roomName={perceptRoomName}
            callerName={callerName}
            targetName={targetBusiness}
            calleeJoined={perceptCalleeJoined}
          />
        )}

      {activeTab === "demo" &&
        (demoPhase === "dialing" || demoPhase === "ringing") && (
          <div className="flex items-center gap-2.5 border-b border-[var(--ink)] bg-[var(--ink)] px-4 py-3 text-white">
            <span className="tally-live h-2.5 w-2.5 bg-[var(--tally)]" />
            <span className="text-sm font-medium">
              {demoPhase === "dialing"
                ? "Dialing demo call…"
                : "Ringing…"}
            </span>
          </div>
        )}

      <div
        className={`flex flex-wrap items-start gap-2 border-b px-4 py-2.5 text-xs ${
          guidanceTone === "question"
            ? "border-[var(--ink)]/25 bg-[var(--ink)]/8 text-[var(--ink)]"
            : guidanceTone === "confirmed"
              ? "border-[var(--ink)]/20 bg-white text-[var(--ink)]"
              : "border-[var(--hairline)] bg-[var(--canvas)] text-[var(--ink)]"
        }`}
      >
        <div className="flex min-w-0 flex-1 items-start gap-2">
          {guidanceTone === "question" ? (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : guidanceTone === "confirmed" ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          ) : (
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
          )}
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
              AI Cue
            </p>
            <p className="mt-0.5 text-sm font-semibold leading-snug">
              {lastGuidance}
            </p>
            {suggestedSigns.length > 0 && (
              <p className="mt-1 text-[11px] text-current/70">
                Suggested:{" "}
                {suggestedSigns
                  .slice(0, 3)
                  .map((s) => CLEAN_SIGN_NAMES[s])
                  .join(" · ")}
              </p>
            )}
          </div>
        </div>
      </div>

      {(agentSpeaking || liveCaption) && (
        <div
          className="border-b border-[var(--ink)] bg-[var(--ink)] px-4 py-3 text-white"
          aria-live="polite"
          aria-atomic="true"
        >
          {agentSpeaking && (
            <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[var(--tally)]">
              <span className="tally-live h-2 w-2 bg-[var(--tally)]" />
              Unmute speaking
            </span>
          )}
          {liveCaption && (
            <p className="mt-1 text-base font-medium leading-snug sm:text-lg">
              <span className="mr-2 font-mono text-[10px] font-normal uppercase tracking-wider text-white/50">
                {liveCaptionSpeaker === "receptionist"
                  ? remoteSpeakerLabel
                  : "Unmute"}
              </span>
              {liveCaption}
            </p>
          )}
        </div>
      )}

      <div className="studio-scroll flex-1 space-y-0 overflow-y-auto px-4 py-3">
        {messages.length === 0 && !isLive && demoPhase === "idle" ? (
          <div className="flex h-full min-h-[180px] flex-col justify-center py-4">
            {activeTab === "live" ? (
              <div className="border border-[var(--hairline)] bg-[var(--canvas)] p-4">
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                  Who are you calling? (optional)
                </label>
                <input
                  type="text"
                  value={targetBusiness === "Live Call" ? "" : targetBusiness}
                  onChange={(e) =>
                    onChangeTargetBusiness(e.target.value || "Live Call")
                  }
                  placeholder="Friend, doctor, colleague…"
                  className="mt-1.5 w-full border border-[var(--hairline)] bg-[var(--panel)] px-2.5 py-2 text-xs font-medium text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--ink)]"
                />
                <label className="mt-3 block text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                  Context / topic (optional)
                </label>
                <input
                  type="text"
                  value={goal}
                  onChange={(e) => onChangeGoal(e.target.value)}
                  placeholder="Quick check-in, ask a question…"
                  className="mt-1.5 w-full border border-[var(--hairline)] bg-[var(--panel)] px-2.5 py-2 text-xs text-[var(--ink)] focus:outline-none focus:ring-1 focus:ring-[var(--ink)]"
                />
                <button
                  type="button"
                  disabled={busy || perceptStatus === "connecting"}
                  onClick={onStartLiveCall}
                  className="mt-3 inline-flex w-full items-center justify-center gap-1.5 bg-[var(--ink)] px-3 py-2.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-45"
                >
                  <Phone className="h-3.5 w-3.5" strokeWidth={1.9} />
                  Start Live Call
                </button>
                <p className="mt-2.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  Opens a live Percept-1 voice room with a QR code &amp; link so someone can answer on their phone or a second tab. Toggle{" "}
                  <strong>Share Cam</strong> anytime mid-call to show Unmute objects or text.
                </p>
                <MyDetailsEditor details={myDetails} onChange={setMyDetail} />
              </div>
            ) : activeTab === "demo" ? (
              <div className="border border-[var(--hairline)] bg-[var(--canvas)] p-4">
                <p className="text-sm font-semibold text-[var(--ink)]">
                  Interactive Call Demo
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                  Hear a simulated two-voice call and steer Unmute live with your trained signs or typed messages.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onStartDemoCall}
                  className="mt-3 inline-flex w-full items-center justify-center gap-1.5 bg-[var(--ink)] px-3 py-2.5 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-45"
                >
                  <PhoneCall className="h-3.5 w-3.5" strokeWidth={1.9} />
                  Demo a Call
                </button>
              </div>
            ) : (
              <div className="border border-[var(--hairline)] bg-[var(--canvas)] p-4">
                <p className="text-sm font-semibold text-[var(--ink)]">
                  Vision Assist
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                  Show a note, card, medicine box, or screen to the camera — Unmute sees it and explains it aloud.
                </p>
              </div>
            )}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full min-h-[140px] flex-col justify-center py-6">
            <p className="text-xs text-[var(--ink-muted)]">
              {activeTab === "live" &&
              perceptStatus === "connected" &&
              !perceptCalleeJoined
                ? "Share the QR code or open the phone tab above to connect."
                : "Conversation will appear here."}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {messages.map((m) => {
              if (m.speaker === "system") {
                return (
                  <p
                    key={m.id}
                    className="font-mono text-[11px] text-[var(--ink-muted)]"
                  >
                    {m.text}
                  </p>
                );
              }

              if (m.speaker === "user_sign") {
                return (
                  <div
                    key={m.id}
                    className="border-l-2 border-[var(--tally)] py-0.5 pl-3"
                  >
                    <p className="font-mono text-[10px] text-[var(--ink-muted)]">
                      You
                    </p>
                    <p className="text-sm text-[var(--ink)]">
                      {m.gesture ? CLEAN_SIGN_NAMES[m.gesture] : m.text}
                      {m.gesture && m.text ? (
                        <span className="text-[var(--ink-muted)]">
                          {" "}
                          — {m.text}
                        </span>
                      ) : null}
                    </p>
                  </div>
                );
              }

              const isAgent = m.speaker === "agent";
              return (
                <div
                  key={m.id}
                  className={`border-l-2 py-0.5 pl-3 ${
                    isAgent
                      ? "border-[var(--ink)]"
                      : "border-[var(--hairline)]"
                  }`}
                >
                  <p className="font-mono text-[10px] text-[var(--ink-muted)]">
                    {isAgent ? "Unmute" : remoteSpeakerLabel}
                  </p>
                  <p className="text-sm leading-relaxed text-[var(--ink)]">
                    {m.text}
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {!isLive && callSummary && (
          <div className="mt-4 border border-[var(--hairline)] p-3">
            <p className="font-mono text-[10px] text-[var(--ink-muted)]">Call summary · Grok</p>
            <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-[var(--ink)]">{callSummary}</p>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {isLive && requestedDetails.length > 0 && (
        <DetailsRequestCard
          key={requestedDetails.join()}
          fields={requestedDetails}
          details={myDetails}
          busy={busy}
          onShare={onSendUserMessage}
          onDismiss={onDismissDetails}
        />
      )}

      {isLive && replyOptions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-[var(--hairline)] px-4 pt-2" aria-label="Suggested replies">
          {replyOptions.map((reply) => (
            <button
              key={reply}
              type="button"
              disabled={busy}
              onClick={() => onSendUserMessage(reply)}
              className="border border-[var(--hairline)] px-2.5 py-1 text-xs text-[var(--ink)] transition hover:border-[var(--ink)] disabled:opacity-30"
            >
              {reply}
            </button>
          ))}
        </div>
      )}

      {/* The signer's typed fallback: what a sign did not catch can be typed here and is relayed like a sign. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const clean = userInput.trim();
          if (!clean || busy) return;
          onSendUserMessage(clean);
          setUserInput("");
        }}
        className="flex items-center gap-1.5 border-t border-[var(--hairline)] px-4 py-2"
      >
        <input
          type="text"
          value={userInput}
          onChange={(e) => setUserInput(e.target.value)}
          aria-label="Type a message"
          placeholder="Type a message…"
          className="min-w-[140px] flex-1 border-0 bg-transparent px-0 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !userInput.trim()}
          aria-label="Send message"
          className="flex h-7 w-7 items-center justify-center bg-[var(--ink)] text-white transition hover:opacity-90 disabled:opacity-30"
        >
          <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      </form>

      {activeTab === "live" && perceptStatus === "connected" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const clean = receptionistInput.trim();
            if (!clean || busy) return;
            onSendReceptionistLine(clean);
            setReceptionistInput("");
          }}
          className="flex items-center gap-1.5 border-t border-[var(--hairline)] px-4 py-2"
        >
          <input
            type="text"
            value={receptionistInput}
            onChange={(e) => setReceptionistInput(e.target.value)}
            placeholder="Type incoming line…"
            className="min-w-[140px] flex-1 border-0 bg-transparent px-0 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !receptionistInput.trim()}
            aria-label="Send incoming line"
            className="flex h-7 w-7 items-center justify-center bg-[var(--ink)] text-white transition hover:opacity-90 disabled:opacity-30"
          >
            <ArrowUp className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </form>
      )}
    </section>
  );
}
