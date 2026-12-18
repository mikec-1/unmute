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
/** The five starting phrases plus every word added on this laptop or found in the shared takes. */
const allPhrases = (shared: Taught, own: Taught) =>
  [...new Set([...PHRASES, ...Object.keys(shared), ...Object.keys(own)])];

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
  const [showTrainer, setShowTrainer] = useState(false);
  const [points, setPoints] = useState(false);
  const pointsRef = useRef(points);
  pointsRef.current = points;
  // Takes committed to the repo under data/signs, from every signer. Read-only here.
  const [shared, setShared] = useState<Taught>({});
  const sharedRef = useRef(shared);
  const [signer, setSigner] = useState("");
  useEffect(() => {
    setSigner(localStorage.getItem(STORE + ".name") ?? "");
    fetch("/api/signs").then(r => r.json()).then((all: Taught) => { sharedRef.current = all; setShared(all); })
      .catch(() => { /* no shared takes: own takes still work */ });
  }, []);
  /** Own takes plus the shared ones, per phrase. */
  const everyTake = (own: Taught): Taught => Object.fromEntries(allPhrases(sharedRef.current, own).map(p =>
    [p, [...(sharedRef.current[p] ?? []), ...(own[p] ?? [])]]));
  const [newWord, setNewWord] = useState("");
  /** A new word gets a button at once and recording starts for it. */
  function addWord() {
    const word = newWord.trim().replace(/\s+/g, " ");
    if (!word) return setNotice("Type the new word or phrase first.");
    const known = allPhrases(shared, taught).find(p => p.toLowerCase() === word.toLowerCase());
    if (!known) saveTaught({...taughtRef.current, [word]: []});
    setNewWord("");
    setArmed(known ?? word);
    setNotice(known ? `“${known}” is already there. Recording it now.` : `Added “${word}”. Sign it ${MIN_TAKES} times.`);
  }
  function exportTakes() {
    const name = signer.trim().toLowerCase();
    if (!/^[a-z0-9-]{1,30}$/.test(name)) return setNotice("Type your name first: letters, digits or dashes.");
    if (!Object.values(taught).some(takes => takes.length)) return setNotice("Nothing to export: record takes first.");
    localStorage.setItem(STORE + ".name", name);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(taught)], {type: "application/json"}));
    link.download = name + ".json";
    link.click();
    URL.revokeObjectURL(link.href);
    setNotice(`Saved ${name}.json to Downloads. Move it into data/signs/${name} and commit it.`);
  }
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
      const found = matchSign(sample, everyTake(taughtRef.current));
      if (!found) {
        setStatus("retry");
        setNotice(`Teach a phrase first: press a phrase below and record ${MIN_TAKES} takes.`);
        return;
      }
      setStatus(found.sure ? "choose" : "retry");
      setWords(found.sure ? [found.name] : []);
      setNotice(`Closest: “${found.name}”, ${matchPercent(found.distance)}% match`
        + ` (distance ${found.distance.toFixed(2)}, next ${Number.isFinite(found.runnerUp) ? found.runnerUp.toFixed(2) : "none"}).`);
    }, signal, () => pointsRef.current).catch(() => { if (!signal.aborted) setStatus("error"); });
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

  // Floats over the camera picture, so every control is see-through and the text carries a shadow.
  const glass = "border border-white/40 bg-black/30 backdrop-blur-sm";
  return (
    <div className="grid gap-1.5 text-sm text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.9)]">
      <p role="status" className="font-medium">
        {armed ? `Recording “${armed}”: sign it, lower your hands, repeat. Press it again to stop.` : messages[status]}
      </p>
      <p aria-live="polite" className="text-xs">{notice}</p>
      {words.length > 0 && <div className="flex flex-wrap gap-2">
        {words.map(word => (
          <button type="button" key={word} disabled={sending || draft.length + word.length + 1 > 300}
            className={`${glass} border-white px-3 py-2 font-semibold hover:bg-black/50`}
            onClick={() => {
              setDraft(prev => (prev.trimEnd() + " " + word).trim());
              setNotice(""); setWords([]); setStatus("ready");
            }}>{word}</button>
        ))}
      </div>}
      <div className="flex gap-2">
        <textarea rows={1} maxLength={300} disabled={sending} value={draft}
          aria-label="Review your message"
          className={`${glass} min-w-0 flex-1 resize-none px-2 py-1.5 text-white placeholder:text-white/70`}
          placeholder="Choose a phrase above or type here"
          onChange={e => { setNotice(""); setDraft(e.target.value); }} />
        <button type="button" disabled={sending} className={`${glass} px-3`}
          onClick={() => {setDraft("");setNotice("");}}>Clear</button>
        <button type="button" disabled={!canSend} onClick={submit}
          title="The agent may rephrase your message or act on it. Check it before sending."
          className={`${glass} px-4 font-semibold hover:bg-black/50 disabled:opacity-50`}>
          {sending ? "Sending…" : connected ? "Send to agent" : "Connect to send"}
        </button>
      </div>
      {/* pl-12 keeps the first button clear of Next's dev badge in the bottom-left corner. */}
      <div className="flex flex-wrap items-center gap-1.5 pl-12 text-xs">
        <button type="button" aria-pressed={points} className={`${glass} px-2 py-1 aria-pressed:border-white aria-pressed:bg-white/30`}
          onClick={() => setPoints(!points)}>
          Tracking points {points ? "on" : "off"}
        </button>
        <button type="button" aria-pressed={showTrainer || armed !== null}
          className={`${glass} px-2 py-1 aria-pressed:border-white aria-pressed:bg-white/30`}
          onClick={() => setShowTrainer(v => !v)}>
          {showTrainer || armed !== null ? "Hide trainer" : "Train signs"}
        </button>
      </div>
      {(showTrainer || armed !== null) && (
        <>
          <div className="flex flex-wrap items-center gap-1.5 pl-12 text-xs" role="group" aria-label="Teach signs">
            <span>Teach ({MIN_TAKES} takes each):</span>
            {allPhrases(shared, taught).map(phrase => {
              const own = taught[phrase]?.length ?? 0;
              const count = own + (shared[phrase]?.length ?? 0);
              return (
                <span key={phrase} className="flex">
                  <button type="button" aria-pressed={armed === phrase}
                    className={`${glass} px-2 py-1 aria-pressed:border-white aria-pressed:bg-red-600/70`}
                    onClick={() => { setNotice(""); setArmed(armed === phrase ? null : phrase); }}>
                    {phrase} {count < MIN_TAKES ? `${count}/${MIN_TAKES}` : "✓"}
                  </button>
                  {taught[phrase] && (
                    <button type="button" aria-label={`Reset ${phrase}`} title={`Delete your takes of “${phrase}”`}
                      className={`${glass} border-l-0 px-2 py-1 hover:bg-red-600/70`}
                      onClick={() => {
                        const next = {...taughtRef.current};
                        delete next[phrase];
                        saveTaught(next);
                        if (armed === phrase) setArmed(null);
                        setNotice(`Your takes for “${phrase}” are deleted.`);
                      }}>×</button>
                  )}
                </span>
              );
            })}
            <button type="button" className="px-2 py-1 underline"
              onClick={() => { setArmed(null); saveTaught({}); setNotice("Taught signs cleared."); }}>
              Clear taught
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pl-12 text-xs">
            <input aria-label="New word or phrase to teach" placeholder="new word" value={newWord} maxLength={40}
              className={`${glass} w-32 px-2 py-1 text-white placeholder:text-white/70`}
              onChange={e => setNewWord(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addWord(); }} />
            <button type="button" className={`${glass} px-2 py-1`} onClick={addWord}>Add word</button>
            <input aria-label="Your name for the export file" placeholder="your name" value={signer} maxLength={30}
              className={`${glass} w-28 px-2 py-1 text-white placeholder:text-white/70`}
              onChange={e => setSigner(e.target.value)} />
            <button type="button" className={`${glass} px-2 py-1`} onClick={exportTakes}>Export my takes</button>
          </div>
        </>
      )}
    </div>
  );
}
