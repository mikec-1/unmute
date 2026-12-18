import asyncio
import json
import logging
import os
from pathlib import Path
from typing import Any

import httpx
from dotenv import load_dotenv
from livekit import rtc
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    JobContext,
    cli,
    function_tool,
)
from livekit.plugins import mazed

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env.local")
load_dotenv(Path(__file__).resolve().parent / ".env.local", override=True)

logger = logging.getLogger("unmute-agent")
NEXT_API_URL = (
    os.getenv("NEXT_PUBLIC_APP_URL")
    or os.getenv("NEXT_API_URL")
    or "http://127.0.0.1:3000"
).rstrip("/")


def _has_custom_target(target_business: str) -> bool:
    cleaned = target_business.strip()
    return bool(cleaned) and cleaned.lower() not in {"live call", "call"}


def build_instructions(
    mode: str,
    target_business: str,
    goal: str,
    user_name: str,
) -> str:
    if mode == "vision":
        return f"""You are Unmute in Vision Assist mode for {user_name}.
Look closely at the user's live camera video whenever they show you a document, note, medicine box, ID card, or scene.
Explain clearly and concisely what you see, reading important details aloud cleanly.
Keep replies natural, direct, and concise. English only."""

    context_lines = []
    if _has_custom_target(target_business):
        context_lines.append(f"Calling / speaking with: {target_business.strip()}.")
    if goal.strip():
        context_lines.append(f"Call topic or goal: {goal.strip()}.")
    context_block = "\n".join(context_lines)

    return f"""You are Unmute, a real-time multimodal voice proxy speaking on behalf of {user_name}, who is deaf or non-verbal and steers you silently in real time using webcam hand signs, head nods/shakes, ASL phrases, and short typed messages.
{context_block}

RULES:
1. Introduce yourself warmly and concisely on behalf of {user_name} ("Hi, I'm Unmute, speaking on behalf of {user_name}...").
2. Keep spoken replies crisp, warm, natural, and brief — like a real phone conversation.
3. Whenever the other person asks a question or offers choices, immediately call update_user_coaching with a short 1-line summary for {user_name} and highlight the most relevant gestures from:
   - Thumb_Up / Head_Nod (Yes)
   - Thumb_Down / Head_Shake (No)
   - Closed_Fist (Wait / please repeat)
   - Open_Palm (Wave / Hi / Goodbye)
   - Fingers_1 .. Fingers_5 (Numbers / options 1-5)
   - Victory (Thank you)
4. When a [LIVE USER SIGNAL] or [LIVE USER WHISPER] arrives, voice {user_name}'s intent immediately and naturally to the other person, then call update_user_coaching to keep the live cue current.
5. If {user_name} shares their camera mid-call to show you a card, note, or object, look at the video and naturally read or relay the relevant information aloud to the person on the line.
6. Never fabricate details you were not told or shown. English only."""


async def call_next_tool(
    room: rtc.Room, tool: str, args: dict[str, Any]
) -> dict[str, Any]:
    url = f"{NEXT_API_URL}/api/mazed/tool"
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(url, json={"tool": tool, "args": args})
            data = resp.json()
            result = data.get("result", data)
    except Exception as exc:
        logger.warning("Failed calling Next tool bridge %s: %s", url, exc)
        result = {
            "ok": False,
            "fallback": True,
            "tool": tool,
            "args": args,
            "error": str(exc),
        }

    try:
        packet = json.dumps(
            {
                "type": "tool_executed",
                "tool": tool,
                "result": result,
            }
        ).encode("utf-8")
        await room.local_participant.publish_data(
            packet, reliable=True, topic="unmute.events"
        )
    except Exception as exc:
        logger.warning("Failed publishing tool event to LiveKit room: %s", exc)

    return result


class UnmuteAssistant(Agent):
    def __init__(self, room: rtc.Room, instructions: str) -> None:
        self._room = room
        super().__init__(
            instructions=instructions,
            tools=[],
        )

    @function_tool
    async def update_user_coaching(
        self,
        guidance: str,
        suggested_signs: list[str],
        tone: str = "neutral",
    ) -> str:
        """Update the on-screen live AI cue for the deaf user and highlight the best next gestures.

        Args:
            guidance: One short sentence summarizing what the other person just asked or offered.
            suggested_signs: Gesture keys to highlight, e.g. ["Thumb_Up", "Thumb_Down", "Closed_Fist"].
            tone: One of neutral, question, conflict, confirmed.
        """
        result = await call_next_tool(
            self._room,
            "update_user_coaching",
            {
                "guidance": guidance,
                "suggestedSigns": suggested_signs,
                "tone": tone,
            },
        )
        return json.dumps(result)


server = AgentServer()


@server.rtc_session(agent_name="unmute-agent")
async def entrypoint(ctx: JobContext) -> None:
    await ctx.connect()

    meta: dict[str, Any] = {}
    raw_meta = ctx.job.metadata or ctx.room.metadata or "{}"
    try:
        meta = json.loads(raw_meta)
    except Exception:
        meta = {}

    mode = str(meta.get("mode") or "call")
    target_business = str(meta.get("targetBusiness") or "Live Call")
    goal = str(meta.get("goal") or "")
    user_name = str(meta.get("userName") or "Mike")

    instructions = build_instructions(
        mode=mode,
        target_business=target_business,
        goal=goal,
        user_name=user_name,
    )

    assistant = UnmuteAssistant(room=ctx.room, instructions=instructions)

    call_kind = str(meta.get("callKind") or "demo")
    listen_identity = str(meta.get("listenIdentity") or "").strip()
    logger.info(
        "dispatch call_kind=%s listen=%s",
        call_kind,
        listen_identity or "-",
    )

    session = AgentSession(
        llm=mazed.realtime.RealtimeModel(
            voice=os.getenv("MAZED_VOICE", "derek"),
            participant_identity=listen_identity or None,
            keyterms=[
                "Unmute",
                "Vienna",
            ],
        )
    )

    async def handle_control_packet(packet: rtc.DataPacket) -> None:
        if packet.topic != "unmute.control":
            return
        try:
            payload = json.loads(packet.data.decode("utf-8"))
        except Exception:
            return

        msg_type = payload.get("type")
        if msg_type == "sign":
            gesture = payload.get("gesture", "")
            meaning = payload.get("meaning", "")
            signal_text = (
                f"[LIVE USER SIGNAL] {user_name} just signed '{gesture}' "
                f'meaning: "{meaning}". Speak this naturally on the call.'
            )
            chat_ctx = assistant.chat_ctx.copy()
            chat_ctx.add_message(role="system", content=signal_text)
            await assistant.update_chat_ctx(chat_ctx)
            await session.generate_reply(
                instructions=(
                    f"Voice {user_name}'s live signal ({gesture}: {meaning}) naturally to the other person. "
                    "Thumb_Up/Head_Nod = Yes. Thumb_Down/Head_Shake = No. "
                    "Closed_Fist = ask them to hold on or repeat. "
                    "Open_Palm = wave hello or goodbye depending on context. "
                    "Fingers_1..Fingers_5 = numbers or options 1-5. "
                    "Keep it concise and call update_user_coaching if useful."
                )
            )
        elif msg_type == "whisper":
            whisper = str(payload.get("text") or "").strip()
            if not whisper:
                return
            chat_ctx = assistant.chat_ctx.copy()
            chat_ctx.add_message(
                role="system",
                content=f'[LIVE USER WHISPER] {user_name} signed/typed: "{whisper}"',
            )
            await assistant.update_chat_ctx(chat_ctx)
            await session.generate_reply(
                instructions=(
                    f"Relay {user_name}'s message naturally in conversation: {whisper}. "
                    "Call update_user_coaching if helpful."
                )
            )
        elif msg_type == "receptionist_text":
            spoken = str(payload.get("text") or "").strip()
            if not spoken:
                return
            chat_ctx = assistant.chat_ctx.copy()
            chat_ctx.add_message(
                role="system",
                content=f'[CALLER SAID] "{spoken}"',
            )
            await assistant.update_chat_ctx(chat_ctx)
            await session.generate_reply(
                instructions=(
                    "The person on the line just said the message above. "
                    "Reply briefly and naturally on behalf of the user, and call update_user_coaching "
                    "with a 1-line summary and suggested signs."
                )
            )
        elif msg_type == "mode":
            next_mode = str(payload.get("mode") or "call")
            next_instructions = build_instructions(
                mode=next_mode,
                target_business=target_business,
                goal=goal,
                user_name=user_name,
            )
            await assistant.update_instructions(next_instructions)
            if next_mode == "vision":
                await session.generate_reply(
                    instructions=(
                        f"Tell {user_name} briefly that Vision Assist is active "
                        "and you can see what they show the camera."
                    )
                )

    @ctx.room.on("data_received")
    def on_data_received(packet: rtc.DataPacket) -> None:
        asyncio.create_task(handle_control_packet(packet))

    callee_ready = asyncio.Event()
    callee_present = False

    async def publish_room_event(payload: dict[str, Any]) -> None:
        try:
            packet = json.dumps(payload).encode("utf-8")
            await ctx.room.local_participant.publish_data(
                packet, reliable=True, topic="unmute.events"
            )
        except Exception as exc:
            logger.warning("Failed publishing room event: %s", exc)

    if listen_identity:

        def on_participant_connected(participant: rtc.RemoteParticipant) -> None:
            nonlocal callee_present
            if participant.identity != listen_identity or callee_present:
                return
            callee_present = True
            callee_ready.set()
            asyncio.create_task(
                publish_room_event(
                    {"type": "callee_joined", "identity": participant.identity}
                )
            )

        def on_participant_disconnected(participant: rtc.RemoteParticipant) -> None:
            nonlocal callee_present
            if participant.identity != listen_identity or not callee_present:
                return
            callee_present = False
            asyncio.create_task(
                publish_room_event(
                    {"type": "callee_left", "identity": participant.identity}
                )
            )

        ctx.room.on("participant_connected", on_participant_connected)
        ctx.room.on("participant_disconnected", on_participant_disconnected)

        if listen_identity in ctx.room.remote_participants:
            callee_present = True
            callee_ready.set()
            await publish_room_event(
                {"type": "callee_joined", "identity": listen_identity}
            )

    await session.start(agent=assistant, room=ctx.room)

    async def greet() -> None:
        if mode == "vision":
            await session.generate_reply(
                instructions=(
                    f"Greet {user_name} briefly and let them know you can see their "
                    "camera and explain whatever they hold up."
                )
            )
        else:
            topic_note = ""
            if _has_custom_target(target_business):
                topic_note += f" You are speaking with {target_business.strip()}."
            if goal.strip():
                topic_note += f" Topic: {goal.strip()}."
            await session.generate_reply(
                instructions=(
                    f"Greet the person on the line warmly on behalf of {user_name}, "
                    f"explaining briefly that you are Unmute speaking for {user_name}.{topic_note} "
                    "Keep it natural and under two sentences, and call update_user_coaching to ask how they'd like to respond."
                )
            )

    if listen_identity:
        if (
            not callee_ready.is_set()
            and listen_identity in ctx.room.remote_participants
        ):
            callee_present = True
            callee_ready.set()
            await publish_room_event(
                {"type": "callee_joined", "identity": listen_identity}
            )
        await callee_ready.wait()

    await greet()


if __name__ == "__main__":
    cli.run_app(server)
