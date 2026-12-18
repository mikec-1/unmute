"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { startSignEngine } from "@/lib/signEngine";
import { MIN_TAKES, matchPercent, matchSign } from "@/lib/signMatcher";

// Copyright (c) 2026 Unmute team. Written at Grok Build Hackathon Vienna on 18 December 2026.

const messages = {
  off: "", // camera off: the row stays empty apart from the button
  loading: "Loading hand and body tracking…",
  ready: "Sign a trained phrase, then lower your hands.",
  signing: "Watching your sign…",
  retry: "Unsure. Sign it again, or press the phrase if it is right.",
  framing: "Move back until both shoulders are in view.",
  error: "Sign tracking unavailable. Type your message instead.",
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

/**
 * Recognises trained signs next to the shortcut gestures. A recognised phrase is handed to
 * `onWord`, which puts it in the message box. Nothing is sent from here.
 */
export function AslComposer({video, active, onWord, children}: {
  /** The message box: it shares one row with the Teach a sign button. */
  children: ReactNode;
  video: RefObject<HTMLVideoElement | null>;
  active: boolean;
  onWord: (word: string) => void;
}) {
  const [status, setStatus] = useState<State>("off");
  const [words, setWords] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const onWordRef = useRef(onWord);
  onWordRef.current = onWord;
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
    setNotice("");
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
        setStatus("ready");
        return;
      }
      const found = matchSign(sample, everyTake(taughtRef.current));
      // No phrase has enough takes yet: stay quiet, the shortcut gestures still work.
      if (!found) { setStatus("ready"); return; }
      // A sure match goes straight into the message box, so signs build a sentence hands-free. Nothing is sent.
      if (found.sure) onWordRef.current(found.name);
      setStatus(found.sure ? "ready" : "retry");
      setWords(found.sure ? [] : [found.name]);
      setNotice(`${found.sure ? "Added" : "Unsure, closest"}: “${found.name}”, ${matchPercent(found.distance)}% match`
        + ` (distance ${found.distance.toFixed(2)}, next ${Number.isFinite(found.runnerUp) ? found.runnerUp.toFixed(2) : "none"}).`);
    }, signal, () => pointsRef.current).catch(() => { if (!signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [active, video]);

  const glass = "border border-white/20 bg-black/30";
  const open = showTrainer || armed !== null;
  const armedTakes = armed === null ? 0 : taught[armed]?.length ?? 0;
  const trained = allPhrases(shared, taught).filter(p => (taught[p]?.length ?? 0) + (shared[p]?.length ?? 0) >= MIN_TAKES);
  // Tracking problems must stay visible, so an old notice only shows while the engine is idle.
  const line = status === "ready" || status === "retry" || status === "off"
    ? notice || (status === "ready" && trained.length ? `Trained signs: ${trained.join(", ")}. Sign one, then lower your hands.` : messages[status])
    : messages[status];
  return (
    <div className="relative grid gap-1 text-xs text-white">
      <div className="flex items-stretch gap-1.5">
        {children}
        <button type="button" aria-expanded={open}
          className={`${glass} shrink-0 px-3 aria-expanded:border-white aria-expanded:bg-white/20`}
          onClick={() => { setArmed(null); setShowTrainer(!open); }}>
          {open ? "Close" : "Teach a sign"}
        </button>
      </div>
      {/* Only takes room while there is something to say: what was recognised, or why not. */}
      {(armed || line || words.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          <p role="status" className="min-w-0 flex-1 text-white/80">
            {armed
              ? `Recording “${armed}”: take ${armedTakes} saved. Sign it, lower your hands, repeat. Press Done to finish.`
              : line}
          </p>
          {words.map(word => (
            <button type="button" key={word} className={`${glass} border-white px-2 py-1 font-semibold hover:bg-white/10`}
              onClick={() => { onWord(word); setNotice(""); setWords([]); setStatus("ready"); }}>{word}</button>
          ))}
        </div>
      )}
      {open && (
        // Opens upwards over the camera picture: below the button there is no room on the screen.
        <div className="absolute inset-x-0 bottom-full z-30 mb-2 grid gap-1.5 border border-white/30 bg-black/90 p-2">
          <div className="flex gap-1.5">
            <input aria-label="New word or phrase to teach" placeholder="Type a new word or phrase, then press Record"
              value={armed ?? newWord} maxLength={40} disabled={armed !== null}
              className={`${glass} min-w-0 flex-1 px-2 py-1.5 text-white placeholder:text-white/50`}
              onChange={e => setNewWord(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addWord(); }} />
            {armed === null
              ? <button type="button" className={`${glass} px-3 font-semibold hover:bg-white/10`} onClick={addWord}>Record</button>
              : <button type="button" className="border border-white bg-red-600/80 px-3 font-semibold"
                  onClick={() => {
                    setNotice(armedTakes + (shared[armed]?.length ?? 0) < MIN_TAKES
                      ? `“${armed}” has ${armedTakes} of ${MIN_TAKES} takes. Record more before it can be recognised.`
                      : `“${armed}” is in the phrase list.`);
                    setArmed(null);
                  }}>Done</button>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Teach signs">
            {allPhrases(shared, taught).map(phrase => {
              const count = (taught[phrase]?.length ?? 0) + (shared[phrase]?.length ?? 0);
              return (
                <span key={phrase} className="flex">
                  <button type="button" aria-pressed={armed === phrase} title={`Record more takes of “${phrase}”`}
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
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" aria-pressed={points} className={`${glass} px-2 py-1 aria-pressed:border-white aria-pressed:bg-white/20`}
              onClick={() => setPoints(!points)}>
              Tracking points {points ? "on" : "off"}
            </button>
            <input aria-label="Your name for the export file" placeholder="your name" value={signer} maxLength={30}
              className={`${glass} w-28 px-2 py-1 text-white placeholder:text-white/50`}
              onChange={e => setSigner(e.target.value)} />
            <button type="button" className={`${glass} px-2 py-1`} onClick={exportTakes}>Export my takes</button>
          </div>
        </div>
      )}
    </div>
  );
}
