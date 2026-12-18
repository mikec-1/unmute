"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  RemoteParticipant,
  RemoteTrack,
  RemoteTrackPublication,
  Room,
  RoomEvent,
  Track,
} from "livekit-client";
import type { AppMode, GestureKey } from "@/lib/types";

export type PerceptStatus =
  | "disconnected"
  | "connecting"
  | "connected"
  | "error";

export interface PerceptTranscript {
  id: string;
  speaker: "receptionist" | "agent";
  text: string;
  isFinal: boolean;
}

export interface PerceptEventPayload {
  type:
    | "tool_executed"
    | "status"
    | "error"
    | "callee_joined"
    | "callee_left"
    | "reply_options"
    | "interpreted"
    | "stopped"
    | "info_request";
  tool?: string;
  /** reply_options: replies the user can pick. */
  options?: string[];
  fields?: string[];
  /** interpreted: the signs and the sentence spoken for them, and who wrote it (grok or percept). */
  signs?: string[];
  text?: string;
  by?: string;
  result?: Record<string, unknown>;
  message?: string;
  identity?: string;
}

interface UseLiveKitPerceptOptions {
  onTranscript?: (entry: PerceptTranscript) => void;
  onAgentEvent?: (event: PerceptEventPayload) => void;
}

export function useLiveKitPercept({
  onTranscript,
  onAgentEvent,
}: UseLiveKitPerceptOptions) {
  const [configured, setConfigured] = useState(false);
  const [mazedConfigured, setMazedConfigured] = useState(false);
  const [status, setStatus] = useState<PerceptStatus>("disconnected");
  const [error, setError] = useState<string | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [cameraShared, setCameraShared] = useState(false);
  const [agentJoined, setAgentJoined] = useState(false);
  const [calleeJoined, setCalleeJoined] = useState(false);
  const [roomName, setRoomName] = useState<string | null>(null);

  const roomRef = useRef<Room | null>(null);
  const audioElementsRef = useRef<HTMLAudioElement[]>([]);
  const speakerMutedRef = useRef(false);
  const listenIdentityRef = useRef<string | null>(null);
  const seenTranscriptIdsRef = useRef<Set<string>>(new Set());
  const recentTranscriptsRef = useRef<Map<string, number>>(new Map());

  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const onAgentEventRef = useRef(onAgentEvent);
  onAgentEventRef.current = onAgentEvent;

  useEffect(() => {
    fetch("/api/livekit/token")
      .then((r) => r.json())
      .then(
        (data: {
          configured?: boolean;
          mazedConfigured?: boolean;
        }) => {
          setConfigured(Boolean(data.configured));
          setMazedConfigured(Boolean(data.mazedConfigured));
        }
      )
      .catch(() => {});
  }, []);

  const cleanupAudio = useCallback(() => {
    for (const el of audioElementsRef.current) {
      el.srcObject = null;
      el.remove();
    }
    audioElementsRef.current = [];
  }, []);

  const syncRemoteParticipants = useCallback((room: Room) => {
    const listenId = listenIdentityRef.current;
    if (listenId) {
      const participants = Array.from(room.remoteParticipants.values());
      const hasCallee = participants.some((p) => p.identity === listenId);
      const hasAgent = participants.some(
        (p) => p.identity !== listenId && !p.identity.startsWith("unmute-user-")
      );
      setCalleeJoined(hasCallee);
      setAgentJoined(hasAgent);
    } else {
      setAgentJoined(room.remoteParticipants.size > 0);
      setCalleeJoined(false);
    }
  }, []);

  const disconnect = useCallback(async () => {
    const room = roomRef.current;
    roomRef.current = null;
    if (room) {
      await room.disconnect();
    }
    cleanupAudio();
    listenIdentityRef.current = null;
    seenTranscriptIdsRef.current.clear();
    recentTranscriptsRef.current.clear();
    setStatus("disconnected");
    setCameraShared(false);
    setAgentJoined(false);
    setCalleeJoined(false);
    setRoomName(null);
  }, [cleanupAudio]);

  useEffect(() => {
    return () => {
      void disconnect();
    };
  }, [disconnect]);

  const emitUniqueTranscript = useCallback(
    (id: string, speaker: "receptionist" | "agent", text: string, isFinal: boolean) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      if (isFinal) {
        if (seenTranscriptIdsRef.current.has(id)) return;
        seenTranscriptIdsRef.current.add(id);
        if (seenTranscriptIdsRef.current.size > 300) {
          seenTranscriptIdsRef.current.clear();
        }

        const dedupeKey = `${speaker}:${trimmed.toLowerCase()}`;
        const now = Date.now();
        const prevAt = recentTranscriptsRef.current.get(dedupeKey);
        if (prevAt && now - prevAt < 8000) return;
        recentTranscriptsRef.current.set(dedupeKey, now);
        if (recentTranscriptsRef.current.size > 100) {
          recentTranscriptsRef.current.clear();
        }
      }
      onTranscriptRef.current?.({ id, speaker, text: trimmed, isFinal });
    },
    []
  );

  const connect = useCallback(
    async (params: {
      mode: AppMode;
      targetBusiness: string;
      goal: string;
      userName: string;
      userEmail: string;
      publishCamera?: boolean;
      listenIdentity?: string;
      callKind?: "live" | "demo";
      startMicMuted?: boolean;
    }) => {
      setError(null);
      setStatus("connecting");

      try {
        await disconnect();
        setStatus("connecting");
        listenIdentityRef.current = params.listenIdentity?.trim() || null;

        const res = await fetch("/api/livekit/token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: params.mode,
            targetBusiness: params.targetBusiness,
            goal: params.goal,
            userName: params.userName,
            userEmail: params.userEmail,
            listenIdentity: params.listenIdentity,
            callKind: params.callKind,
          }),
        });
        const data = (await res.json()) as {
          token?: string;
          serverUrl?: string;
          roomName?: string;
          error?: string;
        };

        if (!res.ok || !data.token || !data.serverUrl) {
          throw new Error(data.error || "Failed to fetch LiveKit join token");
        }

        const room = new Room({
          adaptiveStream: true,
          dynacast: true,
        });

        room.on(
          RoomEvent.TrackSubscribed,
          (
            track: RemoteTrack,
            _pub: RemoteTrackPublication,
            participant: RemoteParticipant
          ) => {
            if (track.kind === Track.Kind.Audio) {
              if (
                listenIdentityRef.current &&
                participant.identity === listenIdentityRef.current
              ) {
                // Keep callee's raw audio off the silent user's laptop to avoid echo;
                // their speech arrives via live captions.
                return;
              }
              const el = track.attach() as HTMLAudioElement;
              el.autoplay = true;
              el.muted = speakerMutedRef.current;
              el.style.display = "none";
              document.body.appendChild(el);
              audioElementsRef.current.push(el);
            }
          }
        );

        room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
          track.detach().forEach((el) => el.remove());
        });

        room.on(
          RoomEvent.DataReceived,
          (
            payload: Uint8Array,
            _participant?: RemoteParticipant,
            _kind?: unknown,
            topic?: string
          ) => {
            if (topic !== "unmute.events") return;
            try {
              const decoded = new TextDecoder().decode(payload);
              const parsed = JSON.parse(decoded) as PerceptEventPayload;
              if (parsed.type === "callee_joined") {
                setCalleeJoined(true);
              } else if (parsed.type === "callee_left") {
                setCalleeJoined(false);
              }
              onAgentEventRef.current?.(parsed);
            } catch {
              // ignore malformed packets
            }
          }
        );

        try {
          room.registerTextStreamHandler(
            "lk.transcription",
            async (reader, participantInfo) => {
              const isAgent =
                participantInfo.identity.includes("agent") ||
                participantInfo.identity.toLowerCase().includes("percept");
              const speaker = isAgent ? "agent" : "receptionist";
              const id = reader.info.id || `${Date.now()}`;
              let accumulated = "";
              try {
                for await (const chunk of reader) {
                  accumulated += chunk;
                  emitUniqueTranscript(id, speaker, accumulated, false);
                }
              } catch {
                // stream aborted — still emit whatever we have
              }
              if (accumulated.trim()) {
                emitUniqueTranscript(id, speaker, accumulated, true);
              }
            }
          );
        } catch {
          // Text stream handler already registered or unavailable
        }

        room.on(
          RoomEvent.TranscriptionReceived,
          (segments, participant) => {
            const identity = participant?.identity?.toLowerCase() ?? "";
            const isAgent =
              identity.includes("agent") || identity.includes("percept");
            const speaker = isAgent ? "agent" : "receptionist";
            for (const seg of segments) {
              if (!seg.text?.trim()) continue;
              emitUniqueTranscript(
                seg.id || `${Date.now()}`,
                speaker,
                seg.text,
                Boolean(seg.final)
              );
            }
          }
        );

        room.on(RoomEvent.ParticipantConnected, () => {
          syncRemoteParticipants(room);
        });

        room.on(RoomEvent.ParticipantDisconnected, () => {
          syncRemoteParticipants(room);
        });

        room.on(RoomEvent.Disconnected, () => {
          cleanupAudio();
          listenIdentityRef.current = null;
          setStatus("disconnected");
          setCameraShared(false);
          setAgentJoined(false);
          setCalleeJoined(false);
        });

        await room.connect(data.serverUrl, data.token);
        syncRemoteParticipants(room);

        if (params.startMicMuted) {
          await room.localParticipant.setMicrophoneEnabled(false);
          setMicEnabled(false);
        } else {
          await room.localParticipant.setMicrophoneEnabled(true);
          setMicEnabled(true);
        }

        if (params.publishCamera) {
          await room.localParticipant.setCameraEnabled(true);
          setCameraShared(true);
        } else {
          setCameraShared(false);
        }

        roomRef.current = room;
        setRoomName(data.roomName || null);
        setStatus("connected");
      } catch (err) {
        await disconnect();
        setStatus("error");
        setError(
          err instanceof Error ? err.message : "Could not connect to LiveKit"
        );
      }
    },
    [cleanupAudio, disconnect, emitUniqueTranscript, syncRemoteParticipants]
  );

  const publishControl = useCallback(
    async (payload: Record<string, unknown>) => {
      const room = roomRef.current;
      if (!room || status !== "connected") return false;
      const bytes = new TextEncoder().encode(JSON.stringify(payload));
      await room.localParticipant.publishData(bytes, {
        reliable: true,
        topic: "unmute.control",
      });
      return true;
    },
    [status]
  );

  const sendSign = useCallback(
    async (gesture: GestureKey, meaning: string) => {
      return publishControl({ type: "sign", gesture, meaning });
    },
    [publishControl]
  );

  const sendWhisper = useCallback(
    async (text: string) => {
      return publishControl({ type: "whisper", text });
    },
    [publishControl]
  );

  const sendReceptionistText = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      return publishControl({ type: "receptionist_text", text: trimmed });
    },
    [publishControl]
  );

  // The camera button: an instruction for Mazed to look and describe, never a line to read out.
  const sendVisionRequest = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return false;
      return publishControl({ type: "vision_request", text: trimmed });
    },
    [publishControl]
  );

  const sendMode = useCallback(
    async (mode: AppMode) => {
      return publishControl({ type: "mode", mode });
    },
    [publishControl]
  );

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room || status !== "connected") return;
    const next = !micEnabled;
    await room.localParticipant.setMicrophoneEnabled(next);
    setMicEnabled(next);
  }, [micEnabled, status]);

  const toggleSpeakerMute = useCallback(() => {
    const next = !speakerMutedRef.current;
    speakerMutedRef.current = next;
    setSpeakerMuted(next);
    for (const el of audioElementsRef.current) {
      el.muted = next;
    }
  }, []);

  const setCameraSharing = useCallback(
    async (enabled: boolean) => {
      const room = roomRef.current;
      if (!room || status !== "connected") {
        setCameraShared(false);
        return;
      }
      await room.localParticipant.setCameraEnabled(enabled);
      setCameraShared(enabled);
    },
    [status]
  );

  return {
    configured,
    mazedConfigured,
    status,
    error,
    micEnabled,
    speakerMuted,
    cameraShared,
    agentJoined,
    calleeJoined,
    roomName,
    connect,
    disconnect,
    sendSign,
    sendWhisper,
    sendControl: publishControl,
    sendReceptionistText,
    sendVisionRequest,
    sendMode,
    toggleMic,
    toggleSpeakerMute,
    setCameraSharing,
  };
}
