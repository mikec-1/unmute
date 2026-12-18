"use client";

import { Suspense, use, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";

function hearsRemoteVoice(identity: string) {
  return !identity.startsWith("unmute-user-");
}

function formatElapsed(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function attachTrackElement(
  audioEls: Map<string, HTMLAudioElement>,
  track: RemoteTrack,
  key: string
) {
  const prev = audioEls.get(key);
  if (prev) {
    track.detach(prev);
    prev.srcObject = null;
    prev.remove();
    audioEls.delete(key);
  }
  const el = track.attach() as HTMLAudioElement;
  el.autoplay = true;
  el.setAttribute("playsinline", "true");
  el.style.display = "none";
  document.body.appendChild(el);
  audioEls.set(key, el);
}

function detachTrackElement(
  audioEls: Map<string, HTMLAudioElement>,
  track: RemoteTrack,
  key?: string
) {
  track.detach().forEach((el) => el.remove());
  if (key) {
    const prev = audioEls.get(key);
    if (prev) {
      prev.srcObject = null;
      prev.remove();
      audioEls.delete(key);
    }
  }
}

function attachRemoteAudio(
  room: Room,
  audioEls: Map<string, HTMLAudioElement>
) {
  for (const participant of room.remoteParticipants.values()) {
    if (!hearsRemoteVoice(participant.identity)) continue;
    for (const pub of participant.audioTrackPublications.values()) {
      if (pub.track) {
        attachTrackElement(
          audioEls,
          pub.track as RemoteTrack,
          pub.trackSid || participant.identity
        );
      }
    }
  }
}

function detachAllAudio(
  room: Room | null,
  audioEls: Map<string, HTMLAudioElement>
) {
  if (room) {
    for (const participant of room.remoteParticipants.values()) {
      for (const pub of participant.audioTrackPublications.values()) {
        pub.track?.detach().forEach((el) => el.remove());
      }
    }
  }
  for (const el of audioEls.values()) {
    el.srcObject = null;
    el.remove();
  }
  audioEls.clear();
}

type RingNodes = {
  ctx: AudioContext;
  oscillators: OscillatorNode[];
  gain: GainNode;
  timer: number;
};

function stopRing(ringRef: { current: RingNodes | null }) {
  const ring = ringRef.current;
  ringRef.current = null;
  if (!ring) return;
  window.clearInterval(ring.timer);
  ring.gain.gain.cancelScheduledValues(ring.ctx.currentTime);
  ring.gain.gain.value = 0;
  for (const osc of ring.oscillators) {
    try {
      osc.stop();
    } catch {
      /* already stopped */
    }
    osc.disconnect();
  }
  ring.gain.disconnect();
  void ring.ctx.close().catch(() => undefined);
}

async function startRing(
  ringRef: { current: RingNodes | null },
  generation: { current: number }
) {
  const gen = ++generation.current;
  stopRing(ringRef);
  const ctx = new AudioContext();
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(ctx.destination);
  const oscillators = [440, 480].map((freq) => {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    osc.connect(gain);
    osc.start();
    return osc;
  });

  const pulse = () => {
    if (ctx.state !== "running") return;
    const now = ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.035, now + 0.04);
    gain.gain.setValueAtTime(0.035, now + 1.15);
    gain.gain.linearRampToValueAtTime(0, now + 1.35);
  };

  const timer = window.setInterval(pulse, 4000);
  ringRef.current = { ctx, oscillators, gain, timer };
  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
      /* autoplay block */
    }
  }
  const stillOurs = generation.current === gen && ringRef.current?.ctx === ctx;
  if (!stillOurs || ctx.state !== "running") {
    if (ringRef.current?.ctx === ctx) stopRing(ringRef);
    else void ctx.close().catch(() => undefined);
    return false;
  }
  pulse();
  return true;
}

function ReceptionistPhonePage({
  params,
}: {
  params: Promise<{ room: string }>;
}) {
  const { room: roomName } = use(params);
  const search = useSearchParams();
  const caller = search.get("caller")?.trim() || "Mike";
  const target = search.get("target")?.trim() || "";
  const roomRef = useRef<Room | null>(null);
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const ringRef = useRef<RingNodes | null>(null);
  const ringGen = useRef(0);
  const ringMutedRef = useRef(false);
  const [phase, setPhase] = useState<"incoming" | "connecting" | "live">(
    "incoming"
  );
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [ringMuted, setRingMuted] = useState(false);
  const [ringBlocked, setRingBlocked] = useState(false);

  useEffect(() => {
    if (phase !== "live") return;
    const id = window.setInterval(() => {
      setElapsed((seconds) => seconds + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase !== "incoming" || ringMutedRef.current) {
      stopRing(ringRef);
      return;
    }
    let cancelled = false;
    void startRing(ringRef, ringGen).then((ok) => {
      if (cancelled) return;
      setRingBlocked(!ok);
    });
    return () => {
      cancelled = true;
      stopRing(ringRef);
    };
  }, [phase]);

  useEffect(() => {
    return () => {
      stopRing(ringRef);
      const room = roomRef.current;
      roomRef.current = null;
      detachAllAudio(room, audioElsRef.current);
      void room?.disconnect();
    };
  }, []);

  async function toggleRing() {
    if (phase !== "incoming") return;
    if (!ringMutedRef.current && !ringBlocked && ringRef.current) {
      ringMutedRef.current = true;
      setRingMuted(true);
      setRingBlocked(false);
      stopRing(ringRef);
      return;
    }
    ringMutedRef.current = false;
    setRingMuted(false);
    const ok = await startRing(ringRef, ringGen);
    setRingBlocked(!ok);
  }

  async function answer() {
    if (phase === "connecting" || phase === "live") return;
    stopRing(ringRef);
    setError(null);
    setPhase("connecting");

    let room: Room | null = null;
    try {
      const res = await fetch("/api/livekit/receptionist-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomName }),
      });
      const data = (await res.json()) as {
        token?: string;
        serverUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.token || !data.serverUrl) {
        throw new Error(data.error || "Could not join the call");
      }

      room = new Room({
        audioCaptureDefaults: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      room.on(
        RoomEvent.TrackSubscribed,
        (
          track: RemoteTrack,
          pub: RemoteTrackPublication,
          participant: RemoteParticipant
        ) => {
          if (track.kind !== Track.Kind.Audio) return;
          if (!hearsRemoteVoice(participant.identity)) return;
          attachTrackElement(
            audioElsRef.current,
            track,
            pub.trackSid || participant.identity
          );
        }
      );

      room.on(
        RoomEvent.TrackUnsubscribed,
        (
          track: RemoteTrack,
          pub: RemoteTrackPublication,
          participant: RemoteParticipant
        ) => {
          if (track.kind !== Track.Kind.Audio) return;
          detachTrackElement(
            audioElsRef.current,
            track,
            pub.trackSid || participant.identity
          );
        }
      );

      await room.connect(data.serverUrl, data.token);
      attachRemoteAudio(room, audioElsRef.current);
      await room.localParticipant.setMicrophoneEnabled(true);
      roomRef.current = room;
      setMuted(false);
      setElapsed(0);
      setPhase("live");
    } catch (err) {
      detachAllAudio(room, audioElsRef.current);
      await room?.disconnect();
      roomRef.current = null;
      setPhase("incoming");
      setError(err instanceof Error ? err.message : "Could not join the call");
    }
  }

  async function toggleMute() {
    const room = roomRef.current;
    if (!room || phase !== "live") return;
    const next = !muted;
    await room.localParticipant.setMicrophoneEnabled(!next);
    setMuted(next);
  }

  async function hangUp() {
    stopRing(ringRef);
    const room = roomRef.current;
    roomRef.current = null;
    detachAllAudio(room, audioElsRef.current);
    await room?.disconnect();
    setElapsed(0);
    setMuted(false);
    setPhase("incoming");
  }

  const live = phase === "live";
  const ringLabel = ringMuted || ringBlocked ? "Ring" : "Silent";

  return (
    <main
      style={{
        minHeight: "100dvh",
        background: "#111110",
        color: "#ffffff",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "48px 24px 40px",
        fontFamily: "var(--font-sans), ui-sans-serif, system-ui, sans-serif",
      }}
    >
      <p
        style={{
          margin: 0,
          fontSize: 13,
          letterSpacing: "0.08em",
          textTransform: "uppercase",
          color: "rgba(255,255,255,0.62)",
        }}
      >
        {roomName}
      </p>

      <div style={{ textAlign: "center", maxWidth: 420 }}>
        <h1
          style={{
            margin: 0,
            fontSize: 28,
            fontWeight: 560,
            lineHeight: 1.25,
            letterSpacing: "-0.02em",
          }}
        >
          Incoming Call — Unmute for {caller}
        </h1>
        {target ? (
          <p
            style={{
              margin: "12px 0 0",
              fontSize: 16,
              color: "rgba(255,255,255,0.72)",
            }}
          >
            {target}
          </p>
        ) : null}
        <p
          style={{
            margin: "28px 0 0",
            fontSize: 48,
            fontWeight: 500,
            fontVariantNumeric: "tabular-nums",
            letterSpacing: "0.04em",
            color: live ? "#ffffff" : "rgba(255,255,255,0.35)",
          }}
        >
          {formatElapsed(live ? elapsed : 0)}
        </p>
        {phase === "incoming" ? (
          <button
            type="button"
            onClick={() => void toggleRing()}
            style={{
              marginTop: 16,
              height: 36,
              padding: "0 16px",
              borderRadius: 999,
              border: "1px solid rgba(255,255,255,0.28)",
              background: "transparent",
              color: "rgba(255,255,255,0.82)",
              fontSize: 14,
              fontWeight: 560,
              cursor: "pointer",
            }}
          >
            {ringLabel}
          </button>
        ) : null}
        {error ? (
          <p style={{ margin: "16px 0 0", fontSize: 14, color: "#FF3B30" }}>
            {error}
          </p>
        ) : null}
      </div>

      <div
        style={{
          display: "flex",
          gap: 12,
          width: "100%",
          maxWidth: 360,
          justifyContent: "center",
        }}
      >
        {live ? (
          <>
            <button
              type="button"
              onClick={() => void toggleMute()}
              style={{
                flex: 1,
                height: 52,
                borderRadius: 999,
                border: "1px solid rgba(255,255,255,0.28)",
                background: "transparent",
                color: "#ffffff",
                fontSize: 16,
                fontWeight: 560,
                cursor: "pointer",
              }}
            >
              {muted ? "Unmute" : "Mute"}
            </button>
            <button
              type="button"
              onClick={() => void hangUp()}
              style={{
                flex: 1,
                height: 52,
                borderRadius: 999,
                border: "none",
                background: "#FF3B30",
                color: "#ffffff",
                fontSize: 16,
                fontWeight: 560,
                cursor: "pointer",
              }}
            >
              Hang Up
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => void answer()}
            disabled={phase === "connecting"}
            style={{
              minWidth: 180,
              height: 52,
              padding: "0 28px",
              borderRadius: 999,
              border: "none",
              background: "#34C759",
              color: "#ffffff",
              fontSize: 17,
              fontWeight: 600,
              cursor: phase === "connecting" ? "wait" : "pointer",
              opacity: phase === "connecting" ? 0.7 : 1,
            }}
          >
            {phase === "connecting" ? "Connecting" : "Answer"}
          </button>
        )}
      </div>
    </main>
  );
}

export default function Page({
  params,
}: {
  params: Promise<{ room: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main style={{ minHeight: "100dvh", background: "#111110" }} />
      }
    >
      <ReceptionistPhonePage params={params} />
    </Suspense>
  );
}
