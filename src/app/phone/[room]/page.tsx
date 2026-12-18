"use client";

import { use, useEffect, useRef, useState } from "react";
import {
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";

function isPercept(identity: string) {
  return identity.startsWith("percept-1");
}

function formatElapsed(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function attachPerceptAudio(room: Room, el: HTMLAudioElement) {
  for (const participant of room.remoteParticipants.values()) {
    if (!isPercept(participant.identity)) continue;
    for (const pub of participant.audioTrackPublications.values()) {
      if (pub.track) pub.track.attach(el);
    }
  }
}

function detachAudio(room: Room | null, el: HTMLAudioElement | null) {
  if (room) {
    for (const participant of room.remoteParticipants.values()) {
      for (const pub of participant.audioTrackPublications.values()) {
        pub.track?.detach();
      }
    }
  }
  if (el) el.srcObject = null;
}

export default function ReceptionistPhonePage({
  params,
}: {
  params: Promise<{ room: string }>;
}) {
  const { room: roomName } = use(params);
  const roomRef = useRef<Room | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [phase, setPhase] = useState<"incoming" | "connecting" | "live">(
    "incoming"
  );
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (phase !== "live") return;
    const id = window.setInterval(() => {
      setElapsed((seconds) => seconds + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  useEffect(() => {
    return () => {
      const room = roomRef.current;
      roomRef.current = null;
      detachAudio(room, audioRef.current);
      void room?.disconnect();
    };
  }, []);

  async function answer() {
    if (phase === "connecting" || phase === "live") return;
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
          _pub: RemoteTrackPublication,
          participant: RemoteParticipant
        ) => {
          if (track.kind !== Track.Kind.Audio) return;
          if (!isPercept(participant.identity)) return;
          const el = audioRef.current;
          if (!el) return;
          track.attach(el);
        }
      );

      await room.connect(data.serverUrl, data.token);
      const el = audioRef.current;
      if (el) attachPerceptAudio(room, el);
      await room.localParticipant.setMicrophoneEnabled(true);
      roomRef.current = room;
      setMuted(false);
      setElapsed(0);
      setPhase("live");
    } catch (err) {
      detachAudio(room, audioRef.current);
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
    const room = roomRef.current;
    roomRef.current = null;
    detachAudio(room, audioRef.current);
    await room?.disconnect();
    setElapsed(0);
    setMuted(false);
    setPhase("incoming");
  }

  const live = phase === "live";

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
      <audio ref={audioRef} autoPlay playsInline />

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
          Incoming Call — Unmute calling on behalf of Mike
        </h1>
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
