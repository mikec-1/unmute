"use client";

import { useEffect, useRef, useState, type MutableRefObject, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { startSignEngine } from "@/lib/signEngine";
import { MIN_TAKES, matchPercent, matchSign } from "@/lib/signMatcher";

// Copyright (c) 2026 Unmute team. Written at Grok Build Hackathon Vienna on 18 December 2026.

const messages = {
  off: "Start the camera to record or recognise signs.",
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
export function AslComposer({video, active, connected, recordingRef, onWord, onSeen, onLive}: {
  /** Set to true while takes are being recorded, so the camera sends nothing meanwhile. */
  recordingRef?: MutableRefObject<boolean>;
  video: RefObject<HTMLVideoElement | null>;
  active: boolean;
  /** A call is running, so a recognised sign really reaches someone. */
  connected: boolean;
  onWord: (word: string) => void;
  /** Every recognised or recorded sign, for the overlay on the camera picture. */
  onSeen: (phrase: string, detail: string, percent: number) => void;
  /** Closest taught phrase while the hands are still up. Null when the sign ends. */
  onLive?: (phrase: string | null, percent: number) => void;
}) {
  const [status, setStatus] = useState<State>("off");
  const [notice, setNotice] = useState("");
  const connectedRef = useRef(connected);
  connectedRef.current = connected;
  const onSeenRef = useRef(onSeen);
  onSeenRef.current = onSeen;
  const onWordRef = useRef(onWord);
  onWordRef.current = onWord;
  const onLiveRef = useRef(onLive);
  onLiveRef.current = onLive;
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
  const loadShared = () => fetch("/api/signs").then(r => r.json())
    .then((all: Taught) => { sharedRef.current = all; setShared(all); })
    .catch(() => { /* no shared takes: nothing is recognised until they load */ });
  useEffect(() => {
    setSigner(localStorage.getItem(STORE + ".name") ?? "");
    void loadShared();
  }, []);
  /** The takes recorded since recording was switched on. Done adds exactly these to the signer's file. */
  const sessionRef = useRef<number[][]>([]);
  const post = (body: object) => fetch("/api/signs", {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body),
  }).then(r => r.ok ? r.json() as Promise<{git?: string}> : null).catch(() => null);
  function record(phrase: string) {
    sessionRef.current = [];
    setArmed(phrase);
    setNotice("");
  }
  /** Stops recording. The new takes go into data/signs/<name> and from there to everyone through git. */
  async function finish() {
    const phrase = armedRef.current;
    if (!phrase) return;
    const fresh = sessionRef.current;
    if (!fresh.length) { setArmed(null); return setNotice(`No takes recorded for “${phrase}”.`); }
    const name = signer.trim().toLowerCase();
    // Recording stays on, so the takes are not lost while the name is typed.
    if (!/^[a-z0-9-]{1,30}$/.test(name)) {
      nameRef.current?.focus();
      setNeedName(true);
      return setNotice("Type your name in the box below (letters only), then press Done again.");
    }
    setNeedName(false);
    localStorage.setItem(STORE + ".name", name);
    setArmed(null);
    sessionRef.current = [];
    setNotice(`Saving ${fresh.length} take${fresh.length > 1 ? "s" : ""} of “${phrase}”…`);
    const saved = await post({name, takes: {[phrase]: fresh}});
    if (!saved) return setNotice("Could not save into data/signs. Use Export my takes and commit the file.");
    await loadShared();
    setNotice(`“${phrase}”: ${fresh.length} new take${fresh.length > 1 ? "s" : ""} saved, ${saved.git ?? "not shared"}.`);
  }
  async function getLatest() {
    setNotice("Getting everyone's signs…");
    const done = await post({sync: true});
    await loadShared();
    setNotice(done ? `Signs ${done.git}.` : "Could not reach git from here.");
  }
  const [newWord, setNewWord] = useState("");
  // Done needs the signer's name (it picks the file); an empty name is pointed out, not silently ignored.
  const nameRef = useRef<HTMLInputElement>(null);
  const [needName, setNeedName] = useState(false);
  /** A new word gets a button at once and recording starts for it. */
  function addWord() {
    const word = newWord.trim().replace(/\s+/g, " ");
    if (!word) return setNotice("Type the new word or phrase first.");
    const known = allPhrases(shared, taught).find(p => p.toLowerCase() === word.toLowerCase());
    if (!known) saveTaught({...taughtRef.current, [word]: []});
    setNewWord("");
    record(known ?? word);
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
  if (recordingRef) recordingRef.current = armed !== null;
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
    if (!active || !element) {setStatus("off"); return;}
    const controller = new AbortController();
    const {signal} = controller;
    setStatus("loading");
    startSignEngine(element, (event, sample) => {
      if (signal.aborted) return;
      if (!sample) { setStatus(event); return; }
      const phrase = armedRef.current;
      if (phrase) {
        // Recording stays on, so the signer can do all takes without touching the laptop.
        const takes = [...(taughtRef.current[phrase] ?? []), sample].slice(-MAX_TAKES);
        sessionRef.current.push(sample);
        saveTaught({...taughtRef.current, [phrase]: takes});
        onSeenRef.current(phrase, `Saved take ${takes.length}`, -1);
        setStatus("ready");
        return;
      }
      // Only the takes in data/signs count. Takes that exist only in this browser are not used.
      const found = matchSign(sample, sharedRef.current);
      // No phrase has enough takes yet: stay quiet, the shortcut gestures still work.
      if (!found) { setStatus("ready"); return; }
      const percent = matchPercent(found.distance);
      // A sure match is handed over at once and the camera relays it. An unsure one is only shown.
      if (found.sure) onWordRef.current(found.name);
      onSeenRef.current(found.name, found.sure
        ? `${connectedRef.current ? "Sent" : "Recognised · start a call to send"} · trained sign · ${percent}% match`
        : `Unsure · ${percent}% match · sign it again`, percent);
      setStatus(found.sure ? "ready" : "retry");
      setNotice(`${found.sure ? "Added" : "Unsure, closest"}: “${found.name}”, ${percent}% match`
        + ` (distance ${found.distance.toFixed(2)}, next ${Number.isFinite(found.runnerUp) ? found.runnerUp.toFixed(2) : "none"}).`);
    }, signal, () => pointsRef.current, (partial) => {
      // Recording a take is not recognition, so the live percent stays off.
      if (signal.aborted || armedRef.current || !partial) {
        onLiveRef.current?.(null, 0);
        return;
      }
      const found = matchSign(partial, sharedRef.current);
      onLiveRef.current?.(found ? found.name : null, found ? matchPercent(found.distance) : 0);
    }).catch(() => { if (!signal.aborted) setStatus("error"); });
    return () => { controller.abort(); onLiveRef.current?.(null, 0); };
  }, [active, video]);

  const glass = "border border-white/20 bg-black/30";
  const open = showTrainer || armed !== null;
  const armedTakes = armed === null ? 0 : sessionRef.current.length;
  const trained = Object.keys(shared).filter(p => shared[p].length >= MIN_TAKES);
  // Tracking problems must stay visible, so an old notice only shows while the engine is idle.
  const line = status === "ready" || status === "retry" || status === "off"
    ? notice || (status === "ready" && trained.length ? `Trained signs: ${trained.join(", ")}. Sign one, then lower your hands.` : messages[status])
    : messages[status];
  return (
    <div className="relative text-xs text-white">
      <button type="button" aria-expanded={open}
        className="inline-flex min-w-[6.5rem] items-center justify-center border border-white/20 px-2 py-1 font-medium text-white/70 transition hover:text-white aria-expanded:border-white aria-expanded:bg-white aria-expanded:text-[var(--booth)]"
        onClick={() => { if (armed) void finish(); setShowTrainer(armed ? false : !open); }}>
        {open ? "Close" : "Teach a sign"}
      </button>
      <AnimatePresence>
      {open && (
        // Drops down from the header button, over the top of the camera picture.
        <motion.div
          initial={{ opacity: 0, y: -6, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.98 }}
          transition={{ duration: 0.2, ease: [0.32, 0.72, 0, 1] }}
          style={{ transformOrigin: "top right" }}
          className="apple-glass-bar absolute right-0 top-full z-30 mt-2 grid w-[min(34rem,80vw)] gap-1.5 p-3">
          <p role="status" className="text-white/80">
            {armed && notice
              ? notice
              : armed
              ? `Recording “${armed}”: take ${armedTakes} saved. Sign it, lower your hands, repeat. Press Done to finish.`
              : line}
          </p>
          <div className="flex gap-1.5">
            <input aria-label="New word or phrase to teach" placeholder="Type a new word or phrase, then press Record"
              value={armed ?? newWord} maxLength={40} disabled={armed !== null}
              className={`${glass} min-w-0 flex-1 px-2 py-1.5 text-white placeholder:text-white/50`}
              onChange={e => setNewWord(e.target.value)} onKeyDown={e => { if (e.key === "Enter") addWord(); }} />
            {armed === null
              ? <button type="button" className={`${glass} px-3 font-semibold hover:bg-white/10`} onClick={addWord}>Record</button>
              : <button type="button" className="border border-white bg-red-600/80 px-3 font-semibold"
                  onClick={() => void finish()}>Done</button>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Teach signs">
            {allPhrases(shared, taught).map(phrase => {
              const count = shared[phrase]?.length ?? 0; // takes in data/signs, the only ones used
              return (
                <span key={phrase} className="flex gap-1">
                  <button type="button" aria-pressed={armed === phrase} title={`Record more takes of “${phrase}”`}
                    className={`${glass} px-2 py-1 aria-pressed:border-white aria-pressed:bg-red-600/70`}
                    onClick={() => {
                      if (armed === phrase) void finish();
                      else if (armed) setNotice(`Press Done for “${armed}” first.`);
                      else record(phrase);
                    }}>
                    {phrase} {count < MIN_TAKES ? `${count}/${MIN_TAKES}` : "✓"}
                  </button>
                  {(taught[phrase] || count > 0) && (
                    <button type="button" aria-label={`Reset ${phrase}`} title={`Delete your own takes of “${phrase}”, also from your file in data/signs`}
                      className={`${glass} px-2 py-1 hover:bg-red-600/70`}
                      onClick={async () => {
                        const next = {...taughtRef.current};
                        delete next[phrase];
                        saveTaught(next);
                        if (armed === phrase) { sessionRef.current = []; setArmed(null); }
                        // A bad take must leave the file too, or it keeps causing wrong matches.
                        const name = signer.trim().toLowerCase();
                        if (!/^[a-z0-9-]{1,30}$/.test(name)) return setNotice("Type your name below first, then press × again.");
                        const gone = await post({name, remove: phrase});
                        await loadShared();
                        setNotice(gone ? `Your takes for “${phrase}” are deleted, ${gone.git}.` : `Could not delete “${phrase}” from data/signs.`);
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
            <input ref={nameRef} aria-label="Your name for the export file" aria-invalid={needName} placeholder="your name" value={signer} maxLength={30}
              className={`${glass} w-28 px-2 py-1 text-white placeholder:text-white/50 ${needName ? "ring-2 ring-red-500" : ""}`}
              onChange={e => { setSigner(e.target.value); setNeedName(false); }} />
            <button type="button" className={`${glass} px-2 py-1`} onClick={() => void getLatest()}>Get latest signs</button>
            <button type="button" className={`${glass} px-2 py-1`} onClick={exportTakes}>Export my takes</button>
          </div>
        </motion.div>
      )}
      </AnimatePresence>
    </div>
  );
}
