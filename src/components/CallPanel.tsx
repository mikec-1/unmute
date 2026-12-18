"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Radio,
  Send,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from "lucide-react";
import { DEMO_PRESETS } from "@/lib/presets";
import { GESTURE_META } from "@/lib/gestureUtils";
import type { PerceptStatus } from "@/lib/useLiveKitPercept";
import type { CallMessage, GestureKey } from "@/lib/types";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface CallPanelProps {
  callActive: boolean;
  targetBusiness: string;
  goal: string;
  messages: CallMessage[];
  lastGuidance: string;
  suggestedSigns: GestureKey[];
  busy: boolean;
  autoSpeak: boolean;
  onToggleAutoSpeak: () => void;
  onSelectPreset: (presetId: string) => void;
  onChangeTargetBusiness: (val: string) => void;
  onChangeGoal: (val: string) => void;
  onStartCall: () => void;
  onEndCall: () => void;
  onSendReceptionistLine: (text: string) => void;
  onSendUserText: (text: string) => void;
  perceptConfigured: boolean;
  perceptStatus: PerceptStatus;
  perceptError: string | null;
  perceptMicEnabled: boolean;
  perceptCameraShared: boolean;
  onConnectPercept: () => void;
  onDisconnectPercept: () => void;
  onTogglePerceptMic: () => void;
  onTogglePerceptCamera: () => void;
}

export function CallPanel({
  callActive,
  targetBusiness,
  goal,
  messages,
  lastGuidance,
  suggestedSigns,
  busy,
  autoSpeak,
  onToggleAutoSpeak,
  onSelectPreset,
  onChangeTargetBusiness,
  onChangeGoal,
  onStartCall,
  onEndCall,
  onSendReceptionistLine,
  onSendUserText,
  perceptConfigured,
  perceptStatus,
  perceptError,
  perceptMicEnabled,
  perceptCameraShared,
  onConnectPercept,
  onDisconnectPercept,
  onTogglePerceptMic,
  onTogglePerceptCamera,
}: CallPanelProps) {
  const [micListening, setMicListening] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [receptionistInput, setReceptionistInput] = useState("");
  const [userWhisperInput, setUserWhisperInput] = useState("");
  const [micError, setMicError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const mazedEmbedUrl = process.env.NEXT_PUBLIC_MAZED_EMBED_URL?.trim();

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const stopMic = useCallback(() => {
    recognitionRef.current?.stop();
    recognitionRef.current = null;
    setMicListening(false);
    setInterimText("");
  }, []);

  const toggleMic = () => {
    if (micListening) {
      stopMic();
      return;
    }
    setMicError(null);
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      setMicError(
        "Browser SpeechRecognition unavailable here — use the typed Receptionist box below."
      );
      return;
    }

    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const res = ev.results[i];
        const text = res[0]?.transcript || "";
        if (res.isFinal) {
          const clean = text.trim();
          if (clean) onSendReceptionistLine(clean);
          setInterimText("");
        } else {
          interim += text;
        }
      }
      if (interim) setInterimText(interim);
    };
    rec.onerror = (ev) => {
      setMicError(`Mic error: ${ev.error}`);
      setMicListening(false);
    };
    rec.onend = () => {
      setMicListening(false);
    };
    rec.start();
    recognitionRef.current = rec;
    setMicListening(true);
  };

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const activePreset = DEMO_PRESETS.find(
    (p) => p.targetBusiness === targetBusiness
  );

  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
      {/* Presets & Call Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {DEMO_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectPreset(p.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                p.targetBusiness === targetBusiness
                  ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-400/50"
                  : "bg-zinc-950 text-zinc-400 hover:text-zinc-200"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleAutoSpeak}
            title="Toggle browser TTS voice for agent replies"
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
              autoSpeak
                ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                : "border-zinc-700 bg-zinc-950 text-zinc-400"
            }`}
          >
            {autoSpeak ? (
              <>
                <Volume2 className="h-3.5 w-3.5" /> TTS On
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5" /> TTS Muted
              </>
            )}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={callActive ? onEndCall : onStartCall}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
              callActive
                ? "bg-rose-500 text-white hover:bg-rose-400"
                : "bg-emerald-500 text-zinc-950 hover:bg-emerald-400"
            }`}
          >
            {callActive ? (
              <>
                <PhoneOff className="h-3.5 w-3.5" /> End Call
              </>
            ) : (
              <>
                <Phone className="h-3.5 w-3.5" /> Start Call
              </>
            )}
          </button>
        </div>
      </div>

      {/* Target & Goal Inputs */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input
          type="text"
          value={targetBusiness}
          onChange={(e) => onChangeTargetBusiness(e.target.value)}
          placeholder="Target business / doctor..."
          className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
        />
        <input
          type="text"
          value={goal}
          onChange={(e) => onChangeGoal(e.target.value)}
          placeholder="Goal for this call..."
          className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none sm:col-span-2"
        />
      </div>

      {/* Mazed Percept-1 LiveKit Bridge or Local Browser Speech Fallback */}
      <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <Radio
              className={`h-4 w-4 ${
                perceptStatus === "connected"
                  ? "animate-pulse text-emerald-400"
                  : perceptStatus === "connecting"
                    ? "animate-spin text-amber-300"
                    : "text-violet-400"
              }`}
            />
            <div>
              <p className="font-semibold text-zinc-100">
                Mazed Percept-1{" "}
                <span className="text-[11px] font-normal text-zinc-400">
                  (
                  {perceptStatus === "connected"
                    ? "Live Full-Duplex Audio + Vision"
                    : perceptStatus === "connecting"
                      ? "Connecting to LiveKit Room..."
                      : perceptConfigured
                        ? "Ready to Connect"
                        : "Add LIVEKIT_* vars in .env.local"}
                  )
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {perceptStatus === "connected" ? (
              <>
                <button
                  type="button"
                  onClick={onTogglePerceptMic}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    perceptMicEnabled
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-zinc-800 text-zinc-400"
                  }`}
                >
                  {perceptMicEnabled ? (
                    <>
                      <Mic className="h-3.5 w-3.5" /> Mic Live
                    </>
                  ) : (
                    <>
                      <MicOff className="h-3.5 w-3.5" /> Mic Off
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onTogglePerceptCamera}
                  className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                    perceptCameraShared
                      ? "bg-amber-400/20 text-amber-200"
                      : "bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                  }`}
                >
                  {perceptCameraShared ? (
                    <>
                      <Video className="h-3.5 w-3.5" /> Vision Cam Shared
                    </>
                  ) : (
                    <>
                      <VideoOff className="h-3.5 w-3.5" /> Share Vision Cam
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={onDisconnectPercept}
                  className="rounded-lg bg-rose-500/20 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/30"
                >
                  Disconnect
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={perceptStatus === "connecting"}
                onClick={onConnectPercept}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-violet-400 disabled:opacity-50"
              >
                <Radio className="h-3.5 w-3.5" />
                {perceptStatus === "connecting"
                  ? "Connecting..."
                  : "Connect Percept-1"}
              </button>
            )}
          </div>
        </div>

        {perceptError && (
          <p className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
            {perceptError}
          </p>
        )}
      </div>

      {/* Mazed Legacy Embed OR Local Browser Speech Fallback */}
      {mazedEmbedUrl ? (
        <div className="overflow-hidden rounded-xl border border-violet-500/40 bg-zinc-950">
          <div className="flex items-center justify-between bg-violet-500/10 px-3 py-1 text-[11px] font-semibold text-violet-300">
            <span>Mazed Live Voice/Video Call Bridge</span>
            <span>Connected</span>
          </div>
          <iframe
            src={mazedEmbedUrl}
            allow="microphone; camera"
            className="h-36 w-full border-0"
            title="Mazed Voice Agent"
          />
        </div>
      ) : perceptStatus !== "connected" ? (
        <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2 text-[11px] text-zinc-400">
          <span>
            Fallback Bridge:{" "}
            <strong className="text-zinc-200">
              Browser Mic + TTS Active
            </strong>
          </span>
          <button
            type="button"
            onClick={toggleMic}
            className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-semibold transition ${
              micListening
                ? "bg-rose-500/20 text-rose-300"
                : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
            }`}
          >
            {micListening ? (
              <>
                <MicOff className="h-3 w-3" /> Listening...
              </>
            ) : (
              <>
                <Mic className="h-3 w-3" /> Listen (Judge Mic)
              </>
            )}
          </button>
        </div>
      ) : null}

      {micError && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
          {micError}
        </p>
      )}

      {/* High-Contrast Grok Guidance Banner */}
      <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
          <div className="flex-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-300">
              Grok Live Steering Prompt
            </p>
            <p className="mt-0.5 text-sm font-semibold text-zinc-100">
              {lastGuidance}
            </p>
            {suggestedSigns.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {suggestedSigns.map((s) => (
                  <span
                    key={s}
                    className="rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200"
                  >
                    Suggested: {GESTURE_META[s].emoji}{" "}
                    {GESTURE_META[s].shortLabel}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Live Captions Transcript */}
      <div className="flex h-64 flex-col gap-2 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center text-xs text-zinc-500">
            <p>No call events yet.</p>
            <p className="mt-1">
              Click <strong className="text-emerald-400">Start Call</strong> to
              let Grok check your calendar and open the conversation.
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isAgent = m.speaker === "agent";
            const isSign = m.speaker === "user_sign";
            const isReceptionist = m.speaker === "receptionist";
            return (
              <div
                key={m.id}
                className={`rounded-xl px-3 py-2 text-sm ${
                  isAgent
                    ? "border border-sky-500/30 bg-sky-500/10 text-sky-100"
                    : isSign
                      ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-100"
                      : isReceptionist
                        ? "border border-zinc-700 bg-zinc-900 text-zinc-100"
                        : "bg-zinc-900/50 text-xs text-zinc-400"
                }`}
              >
                <div className="mb-0.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider opacity-75">
                  <span>
                    {isAgent
                      ? "Grok Voice Agent"
                      : isSign
                        ? "Your Sign / Whisper"
                        : isReceptionist
                          ? "Receptionist (Live Captions)"
                          : "System"}
                  </span>
                  {m.tone === "confirmed" && (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" /> Confirmed
                    </span>
                  )}
                </div>
                <p className="leading-snug">{m.text}</p>
              </div>
            );
          })
        )}
        {interimText && (
          <div className="rounded-xl border border-dashed border-zinc-700 px-3 py-2 text-xs italic text-zinc-400">
            Hearing: &ldquo;{interimText}&rdquo;
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Dual Quick Inputs: Simulate Receptionist Speech OR User Text Whisper */}
      <div className="space-y-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!receptionistInput.trim() || busy) return;
            onSendReceptionistLine(receptionistInput.trim());
            setReceptionistInput("");
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={receptionistInput}
            onChange={(e) => setReceptionistInput(e.target.value)}
            placeholder="Receptionist says (e.g. 'We have 2 PM or 5 PM today')..."
            className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500 focus:outline-none"
          />
          {activePreset && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                onSendReceptionistLine(activePreset.sampleReceptionistLine)
              }
              title="Send realistic sample receptionist offer"
              className="rounded-xl border border-zinc-700 bg-zinc-900 px-2.5 py-2 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
            >
              Sample Line
            </button>
          )}
          <button
            type="submit"
            disabled={busy || !receptionistInput.trim()}
            className="inline-flex items-center gap-1 rounded-xl bg-sky-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" /> Incoming
          </button>
        </form>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!userWhisperInput.trim() || busy) return;
            onSendUserText(userWhisperInput.trim());
            setUserWhisperInput("");
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={userWhisperInput}
            onChange={(e) => setUserWhisperInput(e.target.value)}
            placeholder="Optional typed whisper (exact name, ÖGK number, custom instruction)..."
            className="flex-1 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-emerald-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !userWhisperInput.trim()}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40"
          >
            <Send className="h-3.5 w-3.5" /> Speak for Me
          </button>
        </form>
      </div>
    </section>
  );
}
