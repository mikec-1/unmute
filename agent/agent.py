import asyncio
import json
import logging
import os
import time
from pathlib import Path
from typing import Any, Awaitable, Callable

import httpx
from dotenv import load_dotenv
from livekit import rtc
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    JobContext,
    cli,
)
from livekit.plugins import mazed

ROOT_DIR = Path(__file__).resolve().parent.parent
load_dotenv(ROOT_DIR / ".env.local")
load_dotenv(Path(__file__).resolve().parent / ".env.local", override=True)

logger = logging.getLogger("unmute-agent")

# Grok writes what to say for the user's signs; Mazed is the only voice.
# Signs that arrive within this window are sent to Grok as one burst
# (e.g. "No" then "4"), so the user never has to sign fast.
SIGN_GATHER_SECONDS = float(os.getenv("SIGN_GATHER_SECONDS", "1.0"))
# Past this, Mazed phrases the signs itself rather than leave a long silence.
GROK_TIMEOUT_SECONDS = float(os.getenv("GROK_TIMEOUT_SECONDS", "4"))
TRANSCRIPT_LINES = 40
# Shared secret sent to the Next.js app so only this worker can use /api/agent.
WORKER_SECRET = os.getenv("UNMUTE_WORKER_SECRET", "").strip()
NEXT_API_URL = (
    os.getenv("NEXT_PUBLIC_APP_URL")
    or os.getenv("NEXT_API_URL")
    or "http://127.0.0.1:3000"
).rstrip("/")

SIGNING_CUE_GAP_S = 20.0  # "they're signing" at most this often
# Must match PERSONAL_DETAIL_KEYS in src/lib/callComposer.ts and DETAIL_FIELDS in MyDetails.tsx.
PERSONAL_DETAILS = {"full_name", "date_of_birth", "address", "phone", "email", "insurance_number"}


async def fetch_trained_phrases() -> list[str]:
    try:
        async with httpx.AsyncClient(timeout=4.0) as client:
            return sorted((await client.get(f"{NEXT_API_URL}/api/signs")).json().keys())
    except Exception:
        return []


def _worker_headers() -> dict[str, str]:
    return {"x-unmute-worker-secret": WORKER_SECRET} if WORKER_SECRET else {}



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
    return f"""You are Unmute, the voice of {user_name} on a live phone call. {user_name} is deaf or non-verbal. They decide everything that is said; you only speak it.
{context_block}
{user_name} signs on the webcam: Yes (Thumb_Up), No (Thumb_Down), Stop (Closed_Fist, which silences you), and these trained phrases: {phrase_list}. As a last resort they type.

RULES:
1. When the call connects, greet the other person briefly on {user_name}'s behalf ("Hi, I'm Unmute, speaking for {user_name}...").
2. You never decide or answer anything for {user_name}. When the other person speaks or asks a question, do NOT answer it yourself: stay quiet and wait, because {user_name} is signing their answer and it will be given to you.
3. If the other person asks something directly and is waiting, you may say ONE short neutral holding phrase, like "One moment, please." Never more than once per question, and never a yes, no, choice, fact or opinion.
4. When told to say a line, say exactly that line in your natural, relaxed voice, adding nothing. If instead you get a raw [LIVE USER SIGNAL], voice only what {user_name} signed, naturally.
5. If {user_name} asks you to look at their camera, read or describe what they show, as they ask.
6. Never make up details. English only."""


def describe_signals(signals: list[dict[str, str]]) -> str:
    parts: list[str] = []
    for sig in signals:
        if sig.get("gesture"):
            meaning = sig.get("meaning") or sig["gesture"]
            parts.append(f'{sig["gesture"]} ("{meaning}")')
        elif sig.get("text"):
            parts.append(f'"{sig["text"]}"')
    return ", then ".join(parts)


async def compose_with_grok(
    *,
    signals: list[dict[str, str]],
    transcript: list[str],
    mode: str,
    target_business: str,
    goal: str,
    user_name: str,
) -> dict[str, Any] | None:
    """Ask Grok (via the Next.js /api/agent route) what to say for this burst of signs.

    Returns Grok's response, or None when Grok is not configured or fails, in
    which case Mazed works out the line on its own.
    """
    gestures = [s["gesture"] for s in signals if s.get("gesture")]
    body: dict[str, Any] = {
        "mode": mode,
        "inputType": "sign" if gestures else "text",
        # Lets the app ignore an older request's result if a newer one finished first.
        "requestStamp": time.time_ns(),
        "payload": describe_signals(signals),
        "userName": user_name,
        "transcript": transcript[-TRANSCRIPT_LINES:],
    }
    if gestures:
        body["gesture"] = gestures[-1]
    if goal.strip():
        body["goal"] = goal.strip()
    if _has_custom_target(target_business):
        body["targetBusiness"] = target_business.strip()

    url = f"{NEXT_API_URL}/api/agent"
    try:
        async with httpx.AsyncClient(timeout=GROK_TIMEOUT_SECONDS) as client:
            resp = await client.post(url, json=body, headers=_worker_headers())
            resp.raise_for_status()
            response = resp.json().get("response") or {}
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logger.warning("Grok compose failed (%s): %s", url, exc)
        return None

    if response.get("usedMockFallback") or not str(response.get("spokenReply") or "").strip():
        logger.info("Grok not configured; Mazed will phrase the signs itself")
        return None
    return response


async def guidance_with_grok(
    *,
    transcript: list[str],
    target_business: str,
    goal: str,
    user_name: str,
) -> dict[str, Any] | None:
    """Ask Grok for the on-screen hint after the other person speaks. Nothing is spoken."""
    body: dict[str, Any] = {
        "mode": "call",
        "inputType": "receptionist_speech",
        "payload": "",
        "userName": user_name,
        "transcript": transcript[-TRANSCRIPT_LINES:],
        "requestStamp": time.time_ns(),
    }
    if goal.strip():
        body["goal"] = goal.strip()
    if _has_custom_target(target_business):
        body["targetBusiness"] = target_business.strip()
    try:
        async with httpx.AsyncClient(timeout=GROK_TIMEOUT_SECONDS) as client:
            resp = await client.post(
                f"{NEXT_API_URL}/api/agent", json=body, headers=_worker_headers()
            )
            resp.raise_for_status()
            return resp.json().get("response") or None
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logger.warning("Grok guidance failed: %s", exc)
        return None


class SignRelay:
    """Turns the user's signs into lines Mazed speaks, with Grok writing the words.

    Signs that arrive close together are sent as one burst. A sign that arrives
    while Grok is still writing cancels that request and restarts it with every
    sign so far, so no sign is ever dropped.
    """

    def __init__(
        self,
        *,
        user_name: str,
        compose: Callable[[list[dict[str, str]], list[str]], Awaitable[dict[str, Any] | None]],
        speak_line: Callable[[str], None],
        speak_fallback: Callable[[list[dict[str, str]]], None],
        publish: Callable[[dict[str, Any]], Awaitable[None]],
        guidance: Callable[[list[str]], Awaitable[dict[str, Any] | None]] | None = None,
        ready: asyncio.Event | None = None,
        gather_seconds: float | None = None,
        timeout_seconds: float | None = None,
    ) -> None:
        self.user_name = user_name
        self._compose = compose
        self._speak_line = speak_line
        self._speak_fallback = speak_fallback
        self._publish = publish
        self._gather_seconds = (
            SIGN_GATHER_SECONDS if gather_seconds is None else gather_seconds
        )
        self._guidance = guidance
        self._timeout_seconds = (
            GROK_TIMEOUT_SECONDS if timeout_seconds is None else timeout_seconds
        )
        # Signs wait here until the other person is on the line.
        if ready is None:
            ready = asyncio.Event()
            ready.set()
        self._ready = ready
        self.transcript: list[str] = []
        self.pending: list[dict[str, str]] = []
        self._task: asyncio.Task[None] | None = None
        self._guidance_task: asyncio.Task[None] | None = None
        self._side_tasks: set[asyncio.Task[Any]] = set()

    def remember(self, line: str) -> None:
        self.transcript.append(line)
        del self.transcript[:-TRANSCRIPT_LINES]

    def add_conversation_item(self, role: str | None, text: str | None) -> None:
        text = (text or "").strip()
        if not text or role not in ("user", "assistant"):
            return
        self.remember(f"{'CALLER' if role == 'user' else 'UNMUTE'}: {text}")
        if role == "user":
            self.refresh_guidance()

    def refresh_guidance(self) -> None:
        """After the other person speaks, ask Grok for a new on-screen hint."""
        if self._guidance is None:
            return
        if self._guidance_task is not None and not self._guidance_task.done():
            self._guidance_task.cancel()
        self._guidance_task = asyncio.create_task(self._run_guidance())

    async def _run_guidance(self) -> None:
        try:
            reply = await asyncio.wait_for(
                self._guidance(list(self.transcript)), self._timeout_seconds
            )
        except asyncio.TimeoutError:
            return
        if not reply:
            return
        replies = [
            r.strip() for r in (reply.get("suggestedReplies") or [])
            if isinstance(r, str) and r.strip()
        ][:3]
        if replies:
            self._spawn(self._publish({"type": "reply_options", "options": replies}))
        details = [
            d for d in (reply.get("requestedDetails") or [])
            if isinstance(d, str) and d in PERSONAL_DETAILS
        ]
        if details:
            self._spawn(self._publish({"type": "info_request", "fields": details}))
        if reply.get("guidanceForUser"):
            self._spawn(
                self._publish(
                    {
                        "type": "tool_executed",
                        "tool": "grok_guidance",
                        "result": {
                            "guidanceForUser": reply.get("guidanceForUser", ""),
                            "suggestedSigns": reply.get("suggestedSigns", []),
                            "tone": reply.get("tone", "neutral"),
                        },
                    }
                )
            )

    def stop(self) -> None:
        """Stop sign: drop what's waiting and abandon the request in flight."""
        self.pending.clear()
        if self._task is not None and not self._task.done():
            self._task.cancel()

    @property
    def busy(self) -> bool:
        return bool(self.pending) or (self._task is not None and not self._task.done())

    def _spawn(self, coro: Awaitable[Any]) -> None:
        # Side work (UI events) must finish even if a new sign cancels the turn.
        task = asyncio.ensure_future(coro)
        self._side_tasks.add(task)
        task.add_done_callback(self._side_tasks.discard)

    def queue(self, signal: dict[str, str]) -> None:
        self.pending.append(signal)
        if self._task is not None and not self._task.done():
            self._task.cancel()
        self._task = asyncio.create_task(self._compose_and_speak())

    async def wait_idle(self) -> None:
        """For tests: wait until the current burst and its side work are done."""
        while True:
            tasks = [t for t in (self._task, self._guidance_task) if t and not t.done()]
            tasks += [t for t in self._side_tasks if not t.done()]
            if not tasks:
                return
            await asyncio.gather(*tasks, return_exceptions=True)

    async def _compose_and_speak(self) -> None:
        # Wait briefly so a quick burst of signs becomes one turn.
        await asyncio.sleep(self._gather_seconds)
        # Signs made before the other person joined wait until they're on the line.
        await self._ready.wait()
        batch = list(self.pending)
        if not batch:
            return

        try:
            # One limit for the whole request, so the caller never waits long.
            reply = await asyncio.wait_for(
                self._compose(batch, list(self.transcript)), self._timeout_seconds
            )
        except asyncio.CancelledError:
            raise
        except asyncio.TimeoutError:
            logger.warning("Grok took longer than %.1fs; Mazed phrases it", self._timeout_seconds)
            reply = None
        except Exception as exc:
            logger.warning("Grok compose raised: %s", exc)
            reply = None
        # A new sign arriving during the awaits above cancels this task, so
        # at this point the pending list is exactly this batch.
        self.pending.clear()
        self.remember(f"{self.user_name.upper()} SIGNED: {describe_signals(batch)}")

        line = str((reply or {}).get("spokenReply") or "").strip()
        if line:
            logger.info("grok line for %s: %s", describe_signals(batch), line)
            try:
                self._speak_line(line)
            except Exception as exc:
                logger.warning("Mazed could not take Grok's line (%s); trying direct", exc)
                line = ""
        labels = [sig.get("meaning") or sig.get("gesture") or sig.get("text") or "" for sig in batch]
        if not line:
            self._speak_fallback(batch)
            self._spawn(self._publish(
                {"type": "interpreted", "signs": labels, "text": " ".join(labels), "by": "percept"}
            ))
            return

        # Tells the screen what was said for these signs (and refreshes the user's hint).
        self._spawn(self._publish(
            {"type": "interpreted", "signs": labels, "text": line, "by": "grok"}
        ))


class UnmuteAssistant(Agent):
    """Mazed is only the voice. It has no tools: a tool call can make it speak an
    extra turn on its own. Grok updates the user's on-screen hint instead."""

    def __init__(self, instructions: str) -> None:
        super().__init__(instructions=instructions, tools=[])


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

    assistant = UnmuteAssistant(instructions=instructions)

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

    current_mode = mode
    last_cue = 0.0

    def speak_line(line: str) -> None:
        # Not awaited: a new sign should not cut Mazed off mid-sentence.
        session.generate_reply(
            instructions=(
                "Say the following to the other person, word for word and nothing else, "
                "in your natural, relaxed voice, like a friendly person chatting on the phone, "
                f'not like reading a script. Do not add a greeting or any comment: "{line}"'
            )
        )

    def speak_with_mazed_alone(signals: list[dict[str, str]]) -> None:
        """Fallback when Grok is unavailable: Mazed phrases the signs itself."""
        session.generate_reply(
            instructions=(
                f"{user_name} just signed or typed: {describe_signals(signals)}. "
                "Read them together as one reply to what the other person just said, "
                "and say it as one natural sentence, not word by word. "
                "Keep exactly what they signed; do not add facts or decide anything for them. "
                "Thumb_Up/Head_Nod = Yes. Thumb_Down/Head_Shake = No. "
                "Open_Palm = hello or goodbye depending on context. "
                "Fingers_1..Fingers_5 = numbers or options 1-5."
            )
        )

    async def compose(
        signals: list[dict[str, str]], transcript: list[str]
    ) -> dict[str, Any] | None:
        return await compose_with_grok(
            signals=signals,
            transcript=transcript,
            mode=current_mode,
            target_business=target_business,
            goal=goal,
            user_name=user_name,
        )

    async def publish_event(payload: dict[str, Any]) -> None:
        try:
            await ctx.room.local_participant.publish_data(
                json.dumps(payload).encode("utf-8"),
                reliable=True,
                topic="unmute.events",
            )
        except Exception as exc:
            logger.warning("Failed publishing Grok reply event: %s", exc)

    async def guidance(transcript: list[str]) -> dict[str, Any] | None:
        if current_mode != "call":
            return None
        return await guidance_with_grok(
            transcript=transcript,
            target_business=target_business,
            goal=goal,
            user_name=user_name,
        )

    callee_ready = asyncio.Event()
    if not listen_identity:
        callee_ready.set()  # no separate callee: the other person is already in the room

    relay = SignRelay(
        user_name=user_name,
        compose=compose,
        speak_line=speak_line,
        speak_fallback=speak_with_mazed_alone,
        publish=publish_event,
        guidance=guidance,
        ready=callee_ready,
    )

    @session.on("conversation_item_added")
    def on_conversation_item(ev: Any) -> None:
        item = ev.item
        relay.add_conversation_item(
            getattr(item, "role", None), getattr(item, "text_content", None)
        )

    def ask_mazed_directly(request: str) -> None:
        """Vision: the user's request goes to Mazed as an instruction, not as a line to read."""
        audience = (
            f"Speak to {user_name}."
            if current_mode == "vision"
            else "Tell the person on the line what is relevant, on the user's behalf."
        )
        session.generate_reply(
            instructions=(
                f'{user_name} asks you: "{request}". Look at their camera now and do that. {audience}'
            )
        )

    def queue_signal(signal: dict[str, str]) -> None:
        # In Vision mode the user is talking to Unmute itself, not to a caller,
        # so nothing is phrased for a caller: Mazed answers the user directly.
        if current_mode == "vision":
            if signal.get("text"):
                ask_mazed_directly(signal["text"])
            else:
                session.generate_reply(
                    instructions=(
                        f"{user_name} signed {describe_signals([signal])} to you. "
                        f"Respond to {user_name} briefly, using what you see on their camera if relevant."
                    )
                )
            return
        relay.queue(signal)

    async def handle_control_packet(packet: rtc.DataPacket) -> None:
        nonlocal current_mode, last_cue
        if packet.topic != "unmute.control":
            return
        try:
            payload = json.loads(packet.data.decode("utf-8"))
        except Exception:
            return

        msg_type = payload.get("type")
        if msg_type == "sign" and payload.get("gesture") == "Closed_Fist":
            # Stop: drop what's waiting and cut the current speech.
            relay.stop()
            session.interrupt(force=True)
            await publish_event({"type": "stopped"})
        elif msg_type == "sign":
            gesture = str(payload.get("gesture") or "").strip()
            if not gesture:
                return
            meaning = str(payload.get("meaning") or "").strip()
            queue_signal({"gesture": gesture, "meaning": meaning})
        elif msg_type == "whisper":
            whisper = str(payload.get("text") or "").strip()
            if not whisper:
                return
            queue_signal({"text": whisper})
        elif msg_type == "signing_started":
            # Let the other person know a reply is coming, at most every 20 s.
            now = asyncio.get_running_loop().time()
            if current_mode != "call" or relay.busy or now - last_cue < SIGNING_CUE_GAP_S:
                return
            last_cue = now
            session.generate_reply(
                instructions=f'Say only this, briefly: "One moment, {user_name} is signing."'
            )
        elif msg_type == "vision_request":
            request = str(payload.get("text") or "").strip()
            if request:
                ask_mazed_directly(request)
        elif msg_type == "receptionist_text":
            # A typed test line standing in for the other person. Record it like
            # their speech; the user decides the answer, so Mazed doesn't reply.
            spoken = str(payload.get("text") or "").strip()
            if spoken:
                relay.add_conversation_item("user", spoken)
        elif msg_type == "mode":
            next_mode = str(payload.get("mode") or "call")
            current_mode = next_mode
            next_instructions = build_instructions(
                mode=next_mode,
                target_business=target_business,
                goal=goal,
                user_name=user_name,
                phrases=phrases,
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
                    "Keep it natural and under two sentences. Then wait: do not ask or answer anything else for them."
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
