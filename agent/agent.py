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


XAI_API_KEY = os.getenv("XAI_API_KEY", "").strip()
XAI_BASE_URL = (os.getenv("XAI_BASE_URL") or "https://api.x.ai/v1").rstrip("/")
XAI_MODEL = os.getenv("XAI_MODEL") or "grok-4.7"
SIGN_PAUSE_S = 1.0  # a pause this long ends a signed sentence
SIGNING_CUE_GAP_S = 20.0  # "they're signing" at most this often

INTERPRETER_PROMPT = """You are the sign-language interpreter for {user}, who is deaf and on a phone call.
You get the signs {user} just made, in order, as short labels (for example "My name is", "David", or "Yes, that sounds good"),
and the last lines of the call. Turn the signs into ONE short sentence that {user} says, in the first person,
which fits the conversation: a "Yes" after "Does 3 pm work?" becomes "Yes, 3 pm works for me."
Add no facts that the signs and the call do not give. Reply with the sentence only."""


async def ask_grok(messages: list[dict[str, str]], max_tokens: int = 600) -> str | None:
    """One Grok chat completion, or None without a key or on any error (the caller falls back)."""
    if not XAI_API_KEY:
        return None
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            resp = await client.post(
                f"{XAI_BASE_URL}/chat/completions",
                headers={"Authorization": f"Bearer {XAI_API_KEY}"},
                json={"model": XAI_MODEL, "messages": messages, "max_tokens": max_tokens, "temperature": 0.3},
            )
            resp.raise_for_status()
            text = resp.json()["choices"][0]["message"]["content"] or ""
            return text.strip().strip('"').strip() or None
    except Exception as exc:
        logger.warning("Grok call failed: %s", exc)
        return None


async def fetch_trained_phrases() -> list[str]:
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            return sorted((await client.get(f"{NEXT_API_URL}/api/signs")).json().keys())
    except Exception:
        return []


def _has_custom_target(target_business: str) -> bool:
    cleaned = target_business.strip()
    return bool(cleaned) and cleaned.lower() not in {"live call", "call"}


def build_instructions(
    mode: str,
    target_business: str,
    goal: str,
    user_name: str,
    phrases: list[str] | None = None,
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

    phrase_list = ", ".join(f'"{p}"' for p in (phrases or [])) or "none yet"
    return f"""You are Unmute, a real-time multimodal voice proxy speaking on behalf of {user_name}, who is deaf or non-verbal and steers you silently in real time with signs on the webcam and, as a last resort, short typed messages.
{context_block}
{user_name} can sign: Yes (Thumb_Up), No (Thumb_Down), Stop (Closed_Fist, which silences you), and these trained phrases: {phrase_list}.

RULES:
1. Introduce yourself warmly and concisely on behalf of {user_name} ("Hi, I'm Unmute, speaking on behalf of {user_name}...").
2. Keep spoken replies crisp, warm, natural, and brief — like a real phone conversation.
3. Whenever the other person asks a question or offers choices, immediately call update_user_coaching with a 1-line summary for {user_name}, the gestures that fit (Thumb_Up, Thumb_Down), and 2-3 short first-person replies {user_name} could give (for example "Yes, that works", "No, can we do later?", "Could you repeat that?"). If they ask for {user_name}'s personal details, also pass requested_details (full_name, date_of_birth, address, phone, email, insurance_number) so {user_name} can choose to share them; you do not know these details yourself.
4. When you are told what {user_name} signed, say exactly that to the other person and nothing more. Never answer for {user_name} on your own.
5. If {user_name} shares their camera mid-call to show you a card, note, or object, look at the video and naturally read or relay the relevant information aloud to the person on the line.
6. Never fabricate details you were not told or shown. English only."""


PERSONAL_DETAILS = {"full_name", "date_of_birth", "address", "phone", "email", "insurance_number"}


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
        suggested_replies: list[str] | None = None,
        requested_details: list[str] | None = None,
        tone: str = "neutral",
    ) -> str:
        """Update the on-screen live AI cue for the deaf user, highlight the best next gestures and offer replies.

        Args:
            guidance: One short sentence summarizing what the other person just asked or offered.
            suggested_signs: Gesture keys to highlight, e.g. ["Thumb_Up", "Thumb_Down"].
            suggested_replies: 2-3 short first-person replies the user can pick, e.g. ["Yes, that works", "Could you repeat that?"].
            requested_details: Personal details the other person asked for, from full_name, date_of_birth, address, phone, email, insurance_number.
            tone: One of neutral, question, conflict, confirmed.
        """
        details = [d for d in (requested_details or []) if d in PERSONAL_DETAILS]
        if details:
            try:
                await self._room.local_participant.publish_data(
                    json.dumps({"type": "info_request", "fields": details}).encode("utf-8"),
                    reliable=True,
                    topic="unmute.events",
                )
            except Exception as exc:
                logger.warning("Failed publishing info request: %s", exc)
        replies = [r.strip() for r in (suggested_replies or []) if r and r.strip()][:3]
        if replies:
            try:
                await self._room.local_participant.publish_data(
                    json.dumps({"type": "reply_options", "options": replies}).encode("utf-8"),
                    reliable=True,
                    topic="unmute.events",
                )
            except Exception as exc:
                logger.warning("Failed publishing reply options: %s", exc)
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

    phrases = await fetch_trained_phrases()
    instructions = build_instructions(
        mode=mode,
        target_business=target_business,
        goal=goal,
        user_name=user_name,
        phrases=phrases,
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

    # Our own replies run one at a time, so two signs close together never talk over each other.
    speak_lock = asyncio.Lock()
    transcript: list[str] = []  # last lines of the call, for the interpreter
    pending_signs: list[str] = []
    sign_seq = 0
    last_cue = 0.0

    async def speak(instructions: str) -> None:
        async with speak_lock:
            await session.generate_reply(instructions=instructions)

    @session.on("conversation_item_added")
    def on_item_added(ev: Any) -> None:
        text = (getattr(ev.item, "text_content", None) or "").strip()
        role = getattr(ev.item, "role", "")
        if text and role in ("user", "assistant"):
            transcript.append(f"{'Caller' if role == 'user' else user_name}: {text}")
            del transcript[:-12]

    async def interpret_after_pause(seq: int) -> None:
        await asyncio.sleep(SIGN_PAUSE_S)
        if seq != sign_seq or not pending_signs:
            return  # more signs came, or Stop cleared them
        signs = pending_signs.copy()
        pending_signs.clear()
        sentence = await ask_grok([
            {"role": "system", "content": INTERPRETER_PROMPT.format(user=user_name)},
            {"role": "user", "content": "Call so far:\n" + ("\n".join(transcript) or "(just started)")
                + "\n\nSigns: " + " | ".join(signs)},
        ])
        if seq != sign_seq:
            return  # Stop came while Grok was thinking
        await publish_room_event({
            "type": "interpreted",
            "signs": signs,
            "text": sentence or " ".join(signs),
            "by": "grok" if sentence else "percept",
        })
        if sentence:
            await speak(f'Say exactly this to the other person, word for word, and nothing else: "{sentence}"')
        else:
            await speak(
                f"{user_name} just signed, in order: {' | '.join(signs)}. Say it to the other person as one short, "
                "natural first-person sentence that fits the conversation. Add no facts."
            )

    def queue_sign(label: str) -> None:
        nonlocal sign_seq
        sign_seq += 1
        pending_signs.append(label)
        asyncio.create_task(interpret_after_pause(sign_seq))

    async def handle_control_packet(packet: rtc.DataPacket) -> None:
        nonlocal sign_seq, last_cue
        if packet.topic != "unmute.control":
            return
        try:
            payload = json.loads(packet.data.decode("utf-8"))
        except Exception:
            return

        msg_type = payload.get("type")
        if msg_type == "sign" and payload.get("gesture") == "Closed_Fist":
            # Stop: drop what is waiting and cut the current speech. Not behind the lock.
            sign_seq += 1
            pending_signs.clear()
            session.interrupt(force=True)
            await publish_room_event({"type": "stopped"})
        elif msg_type == "sign":
            meaning = str(payload.get("meaning") or payload.get("gesture") or "").strip()
            if meaning:
                queue_sign(meaning)
        elif msg_type == "whisper":
            text = str(payload.get("text") or "").strip()
            if text:
                queue_sign(text)
        elif msg_type == "signing_started":
            now = asyncio.get_running_loop().time()
            if speak_lock.locked() or pending_signs or now - last_cue < SIGNING_CUE_GAP_S:
                return
            last_cue = now
            await speak(f"Say only this, briefly: \"One moment, {user_name} is signing.\"")
        elif msg_type == "receptionist_text":
            spoken = str(payload.get("text") or "").strip()
            if not spoken:
                return
            transcript.append(f"Caller: {spoken}")
            chat_ctx = assistant.chat_ctx.copy()
            chat_ctx.add_message(role="system", content=f'[CALLER SAID] "{spoken}"')
            await assistant.update_chat_ctx(chat_ctx)
            await speak(
                "The person on the line just said the message above. Do not answer for the user: "
                "call update_user_coaching with a 1-line summary, suggested signs and 2-3 suggested replies."
            )
        elif msg_type == "mode":
            next_mode = str(payload.get("mode") or "call")
            await assistant.update_instructions(build_instructions(
                mode=next_mode,
                target_business=target_business,
                goal=goal,
                user_name=user_name,
                phrases=phrases,
            ))
            if next_mode == "vision":
                await speak(
                    f"Tell {user_name} briefly that Vision Assist is active "
                    "and you can see what they show the camera."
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
