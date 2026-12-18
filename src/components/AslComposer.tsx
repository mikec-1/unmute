"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { startSignEngine } from "@/lib/signEngine";
import { MIN_TAKES, matchPercent, matchSign } from "@/lib/signMatcher";

// Copyright (c) 2026 Unmute team. Written at Grok Build Hackathon Vienna on 18 December 2026.

const messages = {
  off: "Start the camera or type your message.",
  loading: "Loading hand and body tracking…",
  ready: "Sign a taught phrase, then lower your hands.",
  signing: "Watching your sign…",
  choose: "Choose the phrase you meant.",
  retry: "Unsure. Lower your hands and sign it again.",
  framing: "Move back until both shoulders are in view.",
  error: "Tracking unavailable. Type below or switch to Shortcuts.",
};
type State = keyof typeof messages;
// Phrases the signer teaches from their own takes. Any movement can be taught.
const PHRASES = ["Hi", "Thank you", "How are you", "I am good", "Goodbye"];
const MAX_TAKES = 10; // room for two signers
const STORE = "unmute.signs.v1";
type Taught = Record<string, number[][]>;

export function AslComposer({video, active, connected, busy, send}: {
  video: RefObject<HTMLVideoElement | null>;
  active: boolean;
  connected: boolean;
  busy: boolean;
  send: (text: string) => Promise<boolean>;
}) {
  const [status, setStatus] = useState<State>("off");
  const [words, setWords] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  const [taught, setTaught] = useState<Taught>({});
  const [armed, setArmed] = useState<string | null>(null);
  const taughtRef = useRef(taught);
  const armedRef = useRef(armed);
  armedRef.current = armed;
  function saveTaught(next: Taught) {
    taughtRef.current = next;
    setTaught(next);
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch { /* takes last for this visit only */ }
  }
  useEffect(() => {
    try {
      const saved: Taught = JSON.parse(localStorage.getItem(STORE) ?? "{}");
      taughtRef.current = saved;
      setTaught(saved);
    } catch { /* unreadable takes: start empty */ }
  }, []);
  useEffect(() => {
    const element = video.current;
    setWords([]);
    if (!active || !element) {setStatus("off"); return;}
    const controller = new AbortController();
    const {signal} = controller;
    setStatus("loading");
    startSignEngine(element, (event, sample) => {
      if (signal.aborted) return;
      if (!sample) { setStatus(event); if (event !== "ready") setWords([]); return; }
      const phrase = armedRef.current;
      if (phrase) {
        // Recording stays on, so the signer can do all takes without touching the laptop.
        const takes = [...(taughtRef.current[phrase] ?? []), sample].slice(-MAX_TAKES);
        saveTaught({...taughtRef.current, [phrase]: takes});
        setNotice(`Saved take ${takes.length} for “${phrase}”.`);
        setStatus("ready");
        return;
      }
      const found = matchSign(sample, taughtRef.current);
      if (!found) {
        setStatus("retry");
        setNotice(`Teach a phrase first: open Teach signs and record ${MIN_TAKES} takes.`);
        return;
      }
      setStatus(found.sure ? "choose" : "retry");
      setWords(found.sure ? [found.name] : []);
      setNotice(`Closest: “${found.name}”, ${matchPercent(found.distance)}% match`
        + ` (distance ${found.distance.toFixed(2)}, next ${Number.isFinite(found.runnerUp) ? found.runnerUp.toFixed(2) : "none"}).`);
    }, signal).catch(() => { if (!signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [active, video]);

  const canSend = connected && !busy && !sending && draft.trim().length > 0;
  async function submit() {
    if (lock.current || !canSend) return;
    lock.current = true;
    setSending(true);
    try {
      if (await send(draft.trim())) {
        setDraft("");
        setWords([]);
        setNotice("Sent to the agent.");
      } else setNotice("Reconnect and send again.");
    } catch { setNotice("Send failed. Your message is still here."); }
    finally { lock.current = false; setSending(false); }
  }

  // pb-10 keeps the last row clear of Next's dev badge in the bottom-left corner.
  return (
    <div className="grid max-h-[45vh] gap-2 overflow-y-auto pb-10 text-sm">
      <p role="status">{messages[status]}</p>
      {words.length > 0 && <div className="flex flex-wrap gap-2">
        {words.map(word => (
          <button type="button" key={word} disabled={sending || draft.length + word.length + 1 > 300}
            className="border border-current bg-current/10 px-3 py-2 font-semibold hover:bg-current/20"
            onClick={() => {
              setDraft(prev => (prev.trimEnd() + " " + word).trim());
              setNotice(""); setWords([]); setStatus("ready");
            }}>{word}</button>
        ))}
      </div>}
      <label className="grid gap-1">Review your message
        <textarea rows={2} maxLength={300} disabled={sending} value={draft}
          className="border border-current/30 bg-transparent p-2 text-inherit"
          placeholder="Choose words above or type here"
          onChange={e => { setNotice(""); setDraft(e.target.value); }} />
      </label>
      <p className="text-xs opacity-70">
        {connected ? "The agent may rephrase your message or act on it. Check it before sending." : "Connect to Percept to send this message."}
      </p>
      <div className="flex gap-2">
        <button type="button" disabled={sending} className="px-3"
          onClick={() => {setDraft("");setNotice("");}}>Clear</button>
        <button type="button" disabled={!canSend} onClick={submit}
          className="flex-1 border border-current bg-current/10 p-2 font-semibold hover:bg-current/20 disabled:opacity-40">
          {sending ? "Sending…" : "Send to agent"}
        </button>
      </div>
      <p aria-live="polite" className="text-xs font-medium">{notice}</p>
      <details className="border border-current/20 p-2">
        <summary className="cursor-pointer">Teach signs</summary>
        <p className="my-2 text-xs opacity-70">
          {armed ? `Recording “${armed}”: sign it, lower your hands, repeat. Press it again to stop.`
            : `Pick a phrase, then sign it. Each needs ${MIN_TAKES} takes. Takes stay in this browser.`}
        </p>
        <div className="flex flex-wrap gap-2">
          {PHRASES.map(phrase => {
            const count = taught[phrase]?.length ?? 0;
            return (
              <button type="button" key={phrase} aria-pressed={armed === phrase}
                className="border border-current/30 px-3 py-1.5 aria-pressed:border-current aria-pressed:bg-current/20"
                onClick={() => { setNotice(""); setArmed(armed === phrase ? null : phrase); }}>
                {phrase} {count < MIN_TAKES ? `${count}/${MIN_TAKES}` : "✓"}
              </button>
            );
          })}
          <button type="button" className="px-3 opacity-70"
            onClick={() => { setArmed(null); saveTaught({}); setNotice("Taught signs cleared."); }}>
            Clear taught
          </button>
        </div>
      </details>
    </div>
  );
}
