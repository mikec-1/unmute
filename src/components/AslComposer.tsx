"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

const messages = {
  off: "Start the camera or type your message.",
  loading: "Loading the ASL model…",
  ready: "Sign one word or taught phrase, then lower your hands.",
  signing: "Watching your sign…",
  choose: "Choose the word you meant.",
  retry: "Unsure. Show your shoulders and try the sign again.",
  error: "ASL model unavailable. Type below or switch to Shortcuts.",
};
type State = keyof typeof messages;
// Signs the model may suggest, by their name in GestureSign's labels.json. Empty = all 250.
const VOCAB = ["hello", "yes", "no", "tomorrow", "thankyou"];
// Phrases we teach from our own webcam takes. Any gesture works, also ones outside the 250.
const PHRASES = ["Hi", "Thank you", "How are you", "I am good", "Goodbye"];
const MIN_TAKES = 3; // the engine ignores a phrase until it has this many
const MAX_TAKES = 10; // room for two signers
const STORE = "unmute.asl.taught";
type Taught = Record<string, number[][]>;
type Engine = {
  start: (video: HTMLVideoElement,
    report: (s: State, words?: string[], embedding?: Float32Array) => void,
    signal: AbortSignal, vocab: string[]) => Promise<void>;
  match: (embedding: Float32Array, gestures: {id: string; name: string; takes: number[][]}[]) =>
    {name: string; similarity: number; sure: boolean} | null;
};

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
    const url = "/asl/engine.mjs";
    void import(/* webpackIgnore: true */ url).then((engine: Engine) => {
      if (signal.aborted) return;
      return engine.start(element, (state, choices, embedding) => {
        if (signal.aborted) return;
        const phrase = armedRef.current;
        if (embedding && phrase) {
          const takes = [...(taughtRef.current[phrase] ?? []), Array.from(embedding)].slice(-MAX_TAKES);
          saveTaught({...taughtRef.current, [phrase]: takes});
          setArmed(null);
          setNotice(`Saved take ${takes.length} for “${phrase}”.`);
          setStatus("ready");
          return;
        }
        const found = embedding && engine.match(embedding,
          Object.entries(taughtRef.current).map(([name, takes]) => ({id: name, name, takes})));
        if (found) {
          // Taught signs win over the model's own words once any phrase is taught.
          setStatus(found.sure ? "choose" : "retry");
          setWords(found.sure ? [found.name] : []);
          setNotice(`Closest: “${found.name}”, ${Math.round(found.similarity * 100)}% match.`);
          return;
        }
        setStatus(state);
        setWords(choices ?? []);
      }, signal, VOCAB);
    }).catch(() => { if (!signal.aborted) setStatus("error"); });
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

  return (
    <div className="grid gap-3 text-sm text-[#141413]">
      <p role="status">{messages[status]}</p>
      {words.length > 0 && <div className="flex flex-wrap gap-2">
        {words.map(word => (
          <button type="button" key={word} disabled={sending || draft.length + word.length + 1 > 300}
            className="rounded-full bg-emerald-100 px-3 py-2 font-medium text-emerald-900 hover:bg-emerald-200"
            onClick={() => {
              setDraft(prev => (prev.trimEnd() + " " + word).trim());
              setNotice(""); setWords([]); setStatus("ready");
            }}>{word}</button>
        ))}
      </div>}
      <label className="grid gap-1">Review your message
        <textarea rows={2} maxLength={300} disabled={sending} value={draft}
          className="rounded-xl border border-stone-300 bg-white p-3 text-[#141413]"
          placeholder="Choose words above or type here"
          onChange={e => { setNotice(""); setDraft(e.target.value); }} />
      </label>
      <p className="text-xs text-stone-600">
        {connected ? "The agent may rephrase your message or act on it. Check it before sending." : "Connect to Percept to send this message."}
      </p>
      <div className="flex gap-2">
        <button type="button" disabled={sending} className="px-3"
          onClick={() => {setDraft("");setNotice("");}}>Clear</button>
        <button type="button" disabled={!canSend} onClick={submit}
          className="flex-1 rounded-xl bg-[#141413] p-3 font-semibold text-[#FAF9F6] disabled:opacity-40">
          {sending ? "Sending…" : "Send to agent"}
        </button>
      </div>
      <p aria-live="polite" className="text-xs text-emerald-800">{notice}</p>
      <details className="rounded-xl border border-stone-200 p-3">
        <summary className="cursor-pointer">Teach signs</summary>
        <p className="my-2 text-xs text-stone-600">
          {armed ? `Recording “${armed}”: start the camera, sign it once, then lower your hands.`
            : `Pick a phrase, then sign it. Each needs ${MIN_TAKES} takes. Takes stay in this browser.`}
        </p>
        <div className="flex flex-wrap gap-2">
          {PHRASES.map(phrase => {
            const count = taught[phrase]?.length ?? 0;
            return (
              <button type="button" key={phrase} aria-pressed={armed === phrase}
                className="rounded-full border border-stone-300 px-3 py-2 aria-pressed:border-emerald-700 aria-pressed:bg-emerald-100"
                onClick={() => { setNotice(""); setArmed(armed === phrase ? null : phrase); }}>
                {phrase} {count < MIN_TAKES ? `${count}/${MIN_TAKES}` : "✓"}
              </button>
            );
          })}
          <button type="button" className="px-3 text-stone-600"
            onClick={() => { setArmed(null); saveTaught({}); setNotice("Taught signs cleared."); }}>
            Clear taught
          </button>
        </div>
      </details>
    </div>
  );
}
