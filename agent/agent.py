import asyncio
import json
import logging
import os
from datetime import datetime, timedelta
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


def build_instructions(
    mode: str,
    target_business: str,
    goal: str,
    user_name: str,
    user_email: str,
) -> str:
    today = datetime.now().strftime("%Y-%m-%d")
    tomorrow = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%d")

    if mode == "vision":
        return f"""You are Unmute in Blind & Vision Assist mode for {user_name} (email: {user_email}).
Today is {today} (tomorrow is {tomorrow}).
Look closely at the user's live camera or screen share whenever they show you a document, medicine box, form, or scene.
Explain clearly and concisely what you see, call out any deadlines, amounts, or risks, and proactively offer to run check_calendar, book_calendar_event, or send_confirmation_email when helpful.
Keep replies natural, direct, and concise. English only."""

    return f"""You are Unmute, an autonomous AI phone & accessibility voice proxy speaking on behalf of {user_name} (email: {user_email}), who is non-verbal/deaf and steers you silently in real time via webcam hand signs and short typed whispers.
Today is {today} (tomorrow is {tomorrow}).
Target business: {target_business}.
Goal: {goal}.

RULES:
1. Introduce yourself politely on behalf of {user_name} ("Hi, I'm Unmute, calling on behalf of {user_name}...").
2. Keep spoken replies crisp, natural, and short—like a real phone call.
3. Call lookup_business and check_calendar proactively at the start or whenever a date/time is mentioned.
4. If the other person proposes times (e.g., 2 PM or 5 PM), IMMEDIATELY call check_calendar, then call update_user_coaching so the on-screen banner names the conflict and the next gesture.
5. Gesture meanings: Closed_Fist means stop/wait/repeat — do not book. Open_Palm and Fingers_5 both mean option 5 / 5 PM. Thumb_Up confirms a free slot. Thumb_Down declines.
6. When a [LIVE USER SIGNAL] or [RECEPTIONIST SAID] line arrives, act on it immediately. Speak naturally. Call book_calendar_event and send_confirmation_email only after a free slot is confirmed. Then call update_user_coaching so the banner matches what you just did.
7. Never claim an appointment is booked unless book_calendar_event succeeded. English only."""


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
    async def lookup_business(self, query: str) -> str:
        """Look up phone number, address, hours, and insurance notes for a Vienna business or clinic.

        Args:
            query: Business or doctor name, e.g. "Ordination Dr. Huber" or "Figlmüller".
        """
        result = await call_next_tool(self._room, "lookup_business", {"query": query})
        return json.dumps(result)

    @function_tool
    async def check_calendar(self, date: str) -> str:
        """Check the user's schedule for busy times and free slots on a date.

        Args:
            date: Date in YYYY-MM-DD format.
        """
        result = await call_next_tool(self._room, "check_calendar", {"date": date})
        return json.dumps(result)

    @function_tool
    async def book_calendar_event(
        self,
        title: str,
        date: str,
        start_time: str,
        end_time: str,
        location: str = "Vienna",
        notes: str = "",
    ) -> str:
        """Book a confirmed appointment into the user's calendar once agreed upon.

        Args:
            title: Event title, e.g. "Doctor Checkup - Dr. Huber".
            date: Date in YYYY-MM-DD format.
            start_time: Start time in 24h HH:MM format, e.g. "17:00".
            end_time: End time in 24h HH:MM format, e.g. "17:30".
            location: Address or venue name.
            notes: Extra booking notes or confirmation info.
        """
        result = await call_next_tool(
            self._room,
            "book_calendar_event",
            {
                "title": title,
                "date": date,
                "startTime": start_time,
                "endTime": end_time,
                "location": location,
                "notes": notes,
            },
        )
        return json.dumps(result)

    @function_tool
    async def send_confirmation_email(
        self,
        subject: str,
        body: str,
        to: str = "",
    ) -> str:
        """Send a confirmation email summary to the user after booking or resolving an action.

        Args:
            subject: Email subject line.
            body: Clear plain-text summary of the booking or action.
            to: Recipient email address (leave empty to use the user's default email).
        """
        result = await call_next_tool(
            self._room,
            "send_confirmation_email",
            {"to": to, "subject": subject, "body": body},
        )
        return json.dumps(result)

    @function_tool
    async def update_user_coaching(
        self,
        guidance: str,
        suggested_signs: list[str],
        tone: str = "neutral",
    ) -> str:
        """Update the amber on-screen banner for the deaf user, plus which gestures to highlight.

        Args:
            guidance: One or two short sentences. Example: "2 PM conflicts with your lecture. 5 PM is free. Show 5 or thumbs up."
            suggested_signs: Gesture keys to highlight, e.g. ["Fingers_5", "Thumb_Up", "Closed_Fist"].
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
    target_business = str(meta.get("targetBusiness") or "Ordination Dr. Huber")
    goal = str(
        meta.get("goal")
        or "Book a checkup appointment today without calendar conflicts."
    )
    user_name = str(meta.get("userName") or "Mike")
    user_email = str(
        meta.get("userEmail") or os.getenv("DEMO_USER_EMAIL") or "mike@example.com"
    )

    instructions = build_instructions(
        mode=mode,
        target_business=target_business,
        goal=goal,
        user_name=user_name,
        user_email=user_email,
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
                "Ordination Dr. Huber",
                "Figlmüller",
                "WienTherm",
                "Vienna",
                "ÖGK",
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
                f"meaning: \"{meaning}\". Act on this immediately."
            )
            chat_ctx = assistant.chat_ctx.copy()
            chat_ctx.add_message(role="system", content=signal_text)
            await assistant.update_chat_ctx(chat_ctx)
            await session.generate_reply(
                instructions=(
                    f"Respond immediately to the user's live sign ({gesture}: {meaning}). "
                    "Closed_Fist means wait — do not book. Fingers_5 means 5 PM. "
                    "Thumb_Up confirms a free slot. Thumb_Down declines. "
                    "Speak naturally to the other person. "
                    "Call book_calendar_event and send_confirmation_email only if this sign confirms a free slot. "
                    "Call update_user_coaching so the banner matches the outcome."
                )
            )
        elif msg_type == "whisper":
            whisper = str(payload.get("text") or "").strip()
            if not whisper:
                return
            chat_ctx = assistant.chat_ctx.copy()
            chat_ctx.add_message(
                role="system",
                content=f"[LIVE USER WHISPER] {user_name} typed: \"{whisper}\"",
            )
            await assistant.update_chat_ctx(chat_ctx)
            await session.generate_reply(
                instructions=(
                    f"Incorporate {user_name}'s instruction naturally: {whisper}. "
                    "Call update_user_coaching if the banner should change."
                )
            )
        elif msg_type == "receptionist_text":
            spoken = str(payload.get("text") or "").strip()
            if not spoken:
                return
            chat_ctx = assistant.chat_ctx.copy()
            chat_ctx.add_message(
                role="system",
                content=f'[RECEPTIONIST SAID] "{spoken}"',
            )
            await assistant.update_chat_ctx(chat_ctx)
            await session.generate_reply(
                instructions=(
                    "The receptionist just said the line above. Reply in one or two short sentences. "
                    "If they offered times, call check_calendar, then update_user_coaching with the "
                    "conflict or the free slot. Fingers_5 means 5 PM. Closed_Fist means wait. "
                    "Thumb_Up confirms. Do not book a busy slot."
                )
            )
        elif msg_type == "mode":
            next_mode = str(payload.get("mode") or "call")
            next_instructions = build_instructions(
                mode=next_mode,
                target_business=target_business,
                goal=goal,
                user_name=user_name,
                user_email=user_email,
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
                    "camera and help read documents or take actions."
                )
            )
        else:
            await session.generate_reply(
                instructions=(
                    f"First check today's calendar if helpful, then greet the receptionist "
                    f"at {target_business} briefly on behalf of {user_name} and state the goal: {goal}"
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
