"use client";

import { useEffect, useRef, useState, type RefObject } from "react";

const messages = {
  off: "Start the camera or type your message.",
  loading: "Loading the ASL model…",
  ready: "Sign one word, then lower your hands. Try “hello” or “tomorrow”.", // keep in step with VOCAB
  signing: "Watching your sign…",
  choose: "Choose the word you meant.",
  retry: "Unsure. Show your shoulders and try the sign again.",
  error: "ASL model unavailable. Type below or switch to Shortcuts.",
};
type State = keyof typeof messages;
// Signs the model may suggest, by their name in GestureSign's labels.json. Empty = all 250.
const VOCAB = ["hello", "yes", "no", "tomorrow", "thankyou"];
type Engine = {
  start: (video: HTMLVideoElement, report: (s: State, words?: string[]) => void,
    signal: AbortSignal, vocab: string[]) => Promise<void>;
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
      return engine.start(element, (state, choices) => {
        if (signal.aborted) return;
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
    <div className="grid gap-3 text-sm text-zinc-200">
      <p role="status">{messages[status]}</p>
      {words.length > 0 && <div className="flex flex-wrap gap-2">
        {words.map(word => (
          <button type="button" key={word} disabled={sending || draft.length + word.length + 1 > 300}
            className="rounded-full bg-emerald-500/15 px-3 py-2 text-emerald-200 hover:bg-emerald-500/25"
            onClick={() => {
              setDraft(prev => (prev.trimEnd() + " " + word).trim());
              setNotice(""); setWords([]); setStatus("ready");
            }}>{word}</button>
        ))}
      </div>}
      <label className="grid gap-1">Review your message
        <textarea rows={2} maxLength={300} disabled={sending} value={draft}
          className="rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-white"
          placeholder="Choose words above or type here"
          onChange={e => { setNotice(""); setDraft(e.target.value); }} />
      </label>
      <p className="text-xs text-zinc-400">
        {connected ? "The agent may rephrase your message or act on it. Check it before sending." : "Connect to Percept to send this message."}
      </p>
      <div className="flex gap-2">
        <button type="button" disabled={sending} className="px-3"
          onClick={() => {setDraft("");setNotice("");}}>Clear</button>
        <button type="button" disabled={!canSend} onClick={submit}
          className="flex-1 rounded-xl bg-emerald-400 p-3 font-semibold text-zinc-950 disabled:opacity-40">
          {sending ? "Sending…" : "Send to agent"}
        </button>
      </div>
      <p aria-live="polite" className="text-xs text-emerald-300">{notice}</p>
    </div>
  );
}
