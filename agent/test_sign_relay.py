"""Tests for how the worker turns the user's signs into lines Mazed speaks.

Run: cd agent && .venv/bin/python test_sign_relay.py

The key promise: every sign the user makes reaches Grok (none are lost when
signs arrive close together or while Grok is still writing), and Mazed always
speaks, even when Grok fails.
"""

import asyncio
import json
from typing import Any

import httpx

import agent
from agent import SignRelay, compose_with_grok, describe_signals

GATHER = 0.05  # short gather window keeps the tests fast

NO = {"gesture": "Thumb_Down", "meaning": "No"}
FOUR = {"gesture": "Fingers_4", "meaning": "4"}
YES = {"gesture": "Thumb_Up", "meaning": "Yes"}


class Harness:
    def __init__(
        self,
        replies: list[Any] | None = None,
        compose_delay: float = 0.0,
        ready: asyncio.Event | None = None,
        timeout: float = 5.0,
        publish_delay: float = 0.0,
        guidance_replies: list[Any] | None = None,
    ):
        self.publish_delay = publish_delay
        self.guidance_replies = list(guidance_replies or [])
        self.guidance_calls: list[list[str]] = []
        self.replies = list(replies or [])
        self.compose_delay = compose_delay
        self.compose_calls: list[tuple[list[dict[str, str]], list[str]]] = []
        self.started = 0
        self.spoken: list[str] = []
        self.fallbacks: list[list[dict[str, str]]] = []
        self.events: list[dict[str, Any]] = []
        self.relay = SignRelay(
            user_name="Mike",
            compose=self.compose,
            speak_line=self.spoken.append,
            speak_fallback=self.fallbacks.append,
            publish=self.publish,
            guidance=self.guidance,
            ready=ready,
            gather_seconds=GATHER,
            timeout_seconds=timeout,
        )

    async def guidance(self, transcript):
        self.guidance_calls.append(list(transcript))
        return self.guidance_replies.pop(0) if self.guidance_replies else None

    async def compose(self, signals, transcript):
        self.started += 1
        await asyncio.sleep(self.compose_delay)
        self.compose_calls.append((list(signals), list(transcript)))
        reply = self.replies.pop(0) if self.replies else {"spokenReply": "ok"}
        if isinstance(reply, Exception):
            raise reply
        return reply

    async def publish(self, payload):
        await asyncio.sleep(self.publish_delay)
        self.events.append(payload)


def line(text: str) -> dict[str, Any]:
    return {"spokenReply": text, "guidanceForUser": "hint", "suggestedSigns": ["Thumb_Up"], "tone": "neutral"}


async def test_single_sign_is_spoken_with_grok_line():
    h = Harness([line("Yes, please.")])
    h.relay.add_conversation_item("user", "Refund to the original card?")
    h.relay.queue(YES)
    await h.relay.wait_idle()
    assert h.compose_calls == [([YES], ["CALLER: Refund to the original card?"])]
    assert h.spoken == ["Yes, please."]
    assert h.fallbacks == []
    assert h.events == [
        {"type": "interpreted", "signs": ["Yes"], "text": "Yes, please.", "by": "grok"}
    ]


async def test_quick_burst_becomes_one_turn():
    h = Harness([line("No, 10 doesn't work. Could we do 4 instead?")])
    h.relay.queue(NO)
    await asyncio.sleep(GATHER / 3)
    h.relay.queue(FOUR)
    await h.relay.wait_idle()
    assert len(h.compose_calls) == 1, h.compose_calls
    assert h.compose_calls[0][0] == [NO, FOUR]
    assert len(h.spoken) == 1


async def test_sign_during_grok_request_restarts_with_all_signs():
    # Grok is slow; the second sign arrives while the first request is in flight.
    h = Harness([line("first"), line("No, could we do 4 instead?")], compose_delay=0.2)
    h.relay.queue(NO)
    await asyncio.sleep(GATHER + 0.05)  # first request is now in flight
    assert h.started == 1
    h.relay.queue(FOUR)
    await h.relay.wait_idle()
    # The in-flight request was cancelled before finishing; the retry has both signs.
    assert h.started == 2
    assert [c[0] for c in h.compose_calls] == [[NO, FOUR]]
    # Exactly one line is spoken, for the combined burst (the fake hands out
    # replies in order, so the retry received the first one).
    assert h.spoken == ["first"]
    assert h.relay.pending == []


async def test_grok_unavailable_falls_back_to_mazed_with_every_sign():
    h = Harness([None])
    h.relay.queue(NO)
    h.relay.queue(FOUR)
    await h.relay.wait_idle()
    assert h.spoken == []
    assert h.fallbacks == [[NO, FOUR]]
    assert h.relay.pending == []


async def test_fallback_tells_the_screen_mazed_phrased_it():
    h = Harness([None])
    h.relay.queue(NO)
    h.relay.queue({"gesture": "Fingers_4", "meaning": ""})
    h.relay.queue({"text": "Thursday"})
    await h.relay.wait_idle()
    assert h.events == [
        {
            "type": "interpreted",
            "signs": ["No", "Fingers_4", "Thursday"],
            "text": "No Fingers_4 Thursday",
            "by": "percept",
        }
    ]


async def test_stop_drops_pending_signs_and_nothing_is_spoken():
    h = Harness([line("should never be said")])
    h.relay.queue(NO)
    h.relay.queue(FOUR)
    assert h.relay.busy
    h.relay.stop()
    await h.relay.wait_idle()
    assert h.relay.pending == [] and not h.relay.busy
    assert h.started == 0
    assert h.spoken == [] and h.fallbacks == [] and h.events == []


async def test_stop_while_grok_is_writing_abandons_the_line():
    h = Harness([line("should never be said")], compose_delay=0.3)
    h.relay.queue(YES)
    await asyncio.sleep(GATHER + 0.05)  # request in flight
    assert h.started == 1 and h.relay.busy
    h.relay.stop()
    await h.relay.wait_idle()
    assert h.spoken == [] and h.fallbacks == [] and h.events == []
    # The next sign after Stop starts fresh, without the stopped ones.
    h.replies = [line("Yes, that works.")]
    h.relay.queue(YES)
    await h.relay.wait_idle()
    assert h.compose_calls[-1][0] == [YES]
    assert h.spoken == ["Yes, that works."]


async def test_busy_is_false_when_idle_and_after_speaking():
    h = Harness([line("Yes.")])
    assert not h.relay.busy
    h.relay.queue(YES)
    assert h.relay.busy
    await h.relay.wait_idle()
    assert not h.relay.busy


async def test_grok_error_falls_back_to_mazed():
    h = Harness([RuntimeError("boom")])
    h.relay.queue(YES)
    await h.relay.wait_idle()
    assert h.fallbacks == [[YES]]
    assert h.spoken == []


async def test_empty_grok_line_falls_back_to_mazed():
    h = Harness([line("   ")])
    h.relay.queue(YES)
    await h.relay.wait_idle()
    assert h.fallbacks == [[YES]]
    assert h.spoken == []


async def test_separate_turns_stay_separate_and_grok_sees_earlier_signs():
    h = Harness([line("No, sorry."), line("Yes, that works.")])
    h.relay.queue(NO)
    await h.relay.wait_idle()
    h.relay.add_conversation_item("assistant", "No, sorry.")
    h.relay.add_conversation_item("user", "How about Thursday?")
    h.relay.queue(YES)
    await h.relay.wait_idle()
    assert h.spoken == ["No, sorry.", "Yes, that works."]
    second_transcript = h.compose_calls[1][1]
    assert second_transcript == [
        'MIKE SIGNED: Thumb_Down ("No")',
        "UNMUTE: No, sorry.",
        "CALLER: How about Thursday?",
    ]


async def test_typed_message_is_passed_through_unchanged():
    h = Harness([line("I was charged twice for my last bill.")])
    typed = {"text": "i was charged twice for my last bill"}
    h.relay.queue(typed)
    await h.relay.wait_idle()
    assert h.compose_calls[0][0] == [typed]


async def test_transcript_ignores_noise_and_is_capped():
    h = Harness()
    h.relay.add_conversation_item("system", "internal")
    h.relay.add_conversation_item("user", "   ")
    h.relay.add_conversation_item("assistant", None)
    assert h.relay.transcript == []
    for i in range(agent.TRANSCRIPT_LINES + 5):
        h.relay.add_conversation_item("assistant", f"x {i}")
    for i in range(agent.TRANSCRIPT_LINES + 5):
        h.relay.add_conversation_item("user", f"line {i}")
    assert len(h.relay.transcript) == agent.TRANSCRIPT_LINES
    assert h.relay.transcript[-1] == f"CALLER: line {agent.TRANSCRIPT_LINES + 4}"


async def test_signs_wait_until_the_other_person_joins():
    ready = asyncio.Event()
    h = Harness([line("Hi, how are you?")], ready=ready)
    h.relay.queue({"text": "Hi"})
    await asyncio.sleep(GATHER * 4)
    assert h.started == 0 and h.spoken == []  # nobody on the line yet
    h.relay.queue({"text": "How are you"})
    ready.set()
    await h.relay.wait_idle()
    assert h.compose_calls[0][0] == [{"text": "Hi"}, {"text": "How are you"}]
    assert h.spoken == ["Hi, how are you?"]


async def test_slow_grok_hits_one_total_limit_then_mazed_speaks():
    h = Harness([line("too late")], compose_delay=0.5, timeout=0.1)
    h.relay.queue(YES)
    await h.relay.wait_idle()
    assert h.spoken == []
    assert h.fallbacks == [[YES]]


async def test_ui_event_still_sent_if_a_new_sign_arrives_during_publish():
    h = Harness([line("No, sorry."), line("Yes.")], publish_delay=0.2)
    h.relay.queue(NO)
    await asyncio.sleep(GATHER + 0.05)  # line spoken, event still publishing
    h.relay.queue(YES)
    await h.relay.wait_idle()
    assert h.spoken == ["No, sorry.", "Yes."]
    assert [e["text"] for e in h.events] == ["No, sorry.", "Yes."]
    assert all(e["type"] == "interpreted" and e["by"] == "grok" for e in h.events)


async def test_if_mazed_rejects_the_line_the_signs_still_get_spoken():
    h = Harness([line("Yes, please.")])

    def broken(_line):
        raise RuntimeError("session closed")

    h.relay._speak_line = broken
    h.relay.queue(YES)
    await h.relay.wait_idle()
    assert h.fallbacks == [[YES]]


async def test_caller_speech_updates_the_hint_and_nothing_is_spoken():
    h = Harness(guidance_replies=[{"guidanceForUser": "They asked for your name.", "suggestedSigns": []}])
    h.relay.add_conversation_item("user", "Can I take your name?")
    await h.relay.wait_idle()
    assert h.guidance_calls == [["CALLER: Can I take your name?"]]
    assert h.spoken == [] and h.fallbacks == [] and h.compose_calls == []
    assert h.events[0]["tool"] == "grok_guidance"
    assert h.events[0]["result"]["guidanceForUser"] == "They asked for your name."


async def test_hint_publishes_reply_options_and_detail_requests():
    h = Harness(
        guidance_replies=[
            {
                "guidanceForUser": "They need your name and date of birth.",
                "suggestedReplies": ["Sure, one moment.", " ", 7, "Could you repeat that?", "Yes.", "Extra."],
                "requestedDetails": ["full_name", "date_of_birth", "password", ["email"], "bank_pin"],
            }
        ]
    )
    h.relay.add_conversation_item("user", "Can I get your full name and date of birth?")
    await h.relay.wait_idle()
    assert h.spoken == [] and h.fallbacks == [] and h.compose_calls == []
    by_type = {e["type"]: e for e in h.events}
    assert by_type["reply_options"]["options"] == ["Sure, one moment.", "Could you repeat that?", "Yes."]
    assert by_type["info_request"]["fields"] == ["full_name", "date_of_birth"]
    assert by_type["tool_executed"]["result"]["guidanceForUser"].startswith("They need")


async def test_hint_without_options_or_details_publishes_only_the_hint():
    h = Harness(
        guidance_replies=[
            {"guidanceForUser": "They're checking.", "suggestedReplies": [], "requestedDetails": ["password"]}
        ]
    )
    h.relay.add_conversation_item("user", "Let me just check that for you.")
    await h.relay.wait_idle()
    assert [e["type"] for e in h.events] == ["tool_executed"]


async def test_unmute_lines_do_not_ask_for_a_hint():
    h = Harness()
    h.relay.add_conversation_item("assistant", "Hi, I'm Unmute.")
    await h.relay.wait_idle()
    assert h.guidance_calls == []


async def test_only_the_newest_hint_request_runs():
    h = Harness(guidance_replies=[{"guidanceForUser": "latest"}])
    h.relay.add_conversation_item("user", "first")
    h.relay.add_conversation_item("user", "second")  # cancels the first request
    await h.relay.wait_idle()
    assert [e["result"]["guidanceForUser"] for e in h.events] == ["latest"]


def test_describe_signals():
    assert describe_signals([NO, FOUR]) == 'Thumb_Down ("No"), then Fingers_4 ("4")'
    assert describe_signals([{"text": "hi"}]) == '"hi"'
    assert describe_signals([{"gesture": "Victory", "meaning": ""}]) == 'Victory ("Victory")'


# ---- compose_with_grok: the request the worker sends to the Next.js app ----

def patch_http(handler):
    real = httpx.AsyncClient

    def factory(*args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(handler)
        return real(*args, **kwargs)

    agent.httpx.AsyncClient = factory
    return lambda: setattr(agent.httpx, "AsyncClient", real)


async def call_compose(signals, target="Live Call", goal=""):
    return await compose_with_grok(
        signals=signals,
        transcript=[f"CALLER: line {i}" for i in range(50)],
        mode="call",
        target_business=target,
        goal=goal,
        user_name="Mike",
    )


async def test_compose_request_shape():
    seen: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["body"] = json.loads(request.content)
        seen["secret"] = request.headers.get("x-unmute-worker-secret")
        return httpx.Response(200, json={"response": line("No, could we do 4?")})

    restore = patch_http(handler)
    agent.WORKER_SECRET = "s3cret"
    try:
        reply = await call_compose([NO, FOUR])
    finally:
        agent.WORKER_SECRET = ""
        restore()
    assert seen["secret"] == "s3cret"
    assert isinstance(seen["body"]["requestStamp"], int)
    body = seen["body"]
    assert seen["url"].endswith("/api/agent")
    assert reply["spokenReply"] == "No, could we do 4?"
    assert body["inputType"] == "sign"
    assert body["gesture"] == "Fingers_4"
    assert body["payload"] == 'Thumb_Down ("No"), then Fingers_4 ("4")'
    assert len(body["transcript"]) == agent.TRANSCRIPT_LINES
    assert body["transcript"][-1] == "CALLER: line 49"
    assert "targetBusiness" not in body  # the placeholder "Live Call" is not a real business
    assert "goal" not in body


async def test_compose_typed_and_context():
    seen: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"response": line("ok")})

    restore = patch_http(handler)
    try:
        await call_compose([{"text": "hello"}], target="Dr. Huber", goal="move my appointment")
    finally:
        restore()
    body = seen["body"]
    assert body["inputType"] == "text"
    assert "gesture" not in body
    assert body["targetBusiness"] == "Dr. Huber"
    assert body["goal"] == "move my appointment"


async def test_compose_returns_none_when_grok_unusable():
    cases = [
        lambda r: httpx.Response(500, json={"error": "x"}),
        lambda r: httpx.Response(200, json={"response": {**line(""), "usedMockFallback": True}}),
        lambda r: httpx.Response(200, json={"response": line("  ")}),
        lambda r: httpx.Response(200, text="not json"),
    ]
    for handler in cases:
        restore = patch_http(handler)
        try:
            assert await call_compose([YES]) is None
        finally:
            restore()

    def timeout(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout("slow", request=request)

    restore = patch_http(timeout)
    try:
        assert await call_compose([YES]) is None
    finally:
        restore()


async def main() -> None:
    tests = [(n, f) for n, f in globals().items() if n.startswith("test_")]
    failed = 0
    for name, fn in tests:
        try:
            result = fn()
            if asyncio.iscoroutine(result):
                await result
            print(f"PASS  {name}")
        except Exception as exc:  # noqa: BLE001
            failed += 1
            print(f"FAIL  {name}: {exc!r}")
    print(f"\n{len(tests) - failed}/{len(tests)} passed")
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    asyncio.run(main())
