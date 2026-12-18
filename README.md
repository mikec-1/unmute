# Unmute — Silent Remote & Autonomous Proxy for Live Voice Calls

Built for **Grok Build Hackathon Vienna** (Open Track + Mazed Percept-1 Challenge).

Unmute gives non-verbal, mute, or deaf users a **silent real-time remote** for live voice/phone calls. The user answers with a few simple signs (trained ASL words, a head nod or shake) or a short typed phrase, and Unmute turns them into natural, flowing sentences that **Mazed Percept-1** speaks on the call. It also includes a **Vision** mode where Percept-1 sees the live camera feed and describes documents or objects.

### How a live call works

- **Mazed is the only voice.** Nothing in the app speaks with the browser's voices; Demo Call is captions only.
- **Grok only reasons.** When the user signs, the Mazed worker (`agent/agent.py`) sends the signs plus the call so far to `POST /api/agent`. Grok (`src/lib/callComposer.ts`, fast `XAI_COMPOSE_MODEL`) writes one natural line, and Mazed says it word for word. Signs made within ~1 s are sent together (`SIGN_GATHER_SECONDS`).
- **The user stays in control.** Grok keeps exactly what they signed (same answer, choice, number), adds only conversational wording, and never answers for them. Mazed doesn't answer the other person on its own; at most it says "One moment, please."
- **When the other person speaks,** Grok updates the hint on the user's screen; nothing is spoken.
- **If Grok is slow or unavailable** (over `GROK_TIMEOUT_SECONDS`), Mazed phrases the signs itself, so the user is never stuck.
- Set the same `UNMUTE_WORKER_SECRET` for the app and the worker so only the worker can call `/api/agent`.
- Tests: `cd agent && .venv/bin/python test_sign_relay.py` (worker logic) and `node scripts/test-sign-compose.mjs` (Grok's wording against a running `pnpm dev`).

---

## Quick Start (2 Terminals)

1. **Pull latest `main` & install dependencies**
   ```bash
   git pull origin main
   pnpm install
   cp .env.example .env.local
   # Paste shared .env.local keys from team chat (NEVER commit .env.local!)
   ```

2. **Terminal 1 — Next.js Frontend & Tool Bridge**
   ```bash
   pnpm dev
   ```
   Open [http://localhost:3000](http://localhost:3000).
   > **Note:** Do **not** run `pnpm build` in another terminal while `pnpm dev` is running—they share `.next/` and will conflict. Use `npx tsc --noEmit` to typecheck while developing.

3. **Terminal 2 — Mazed Percept-1 LiveKit Python Worker**
   ```bash
   cd agent
   uv sync --python 3.12
   uv run --python 3.12 agent.py dev
   ```

4. **Submission Checklist (Before 18:00)**
   - Flip `mikec-1/unmute` to **Public** in GitHub Settings at **17:30** (double-check `.env.local` is never committed).
   - Submit by **17:50** on `cursoraustria.com/submit`.

---

## 4-Person Team Split (3 Interdependent Tracks: `A → B ↔ C`)

Every track depends on the others and owns separate files so all 4 people can ship in parallel without merge conflicts.

```text
[Track A (2 people): 4-Sign PoC & Camera] ──(live signs)──▶ [Track B (1 person): Percept-1 Voice & Vision]
                                                                       │
                                                       (tool calls & coaching updates)
                                                                       ▼
                                                            [Track C (1 person): Agent Tools, Coaching UI & Demo]
```

> **Shared file rule:** Coordinate verbally before touching `src/lib/types.ts` or `src/lib/store.ts`.

---

### Track A (2 people) — Sign Recognition 4-Sign PoC & Camera UI
- **Branch:** `feat/track-a-signs`
- **Owned Files:** `src/components/SignCamera.tsx`, `src/lib/gestureUtils.ts` (plus optional `sign-model/` directory if your 4-sign PoC runs in Python)
- **Depends on / Feeds:** Feeds clean, zero-misfire sign events into Track B (`Percept-1`) and Track C (`UI + Tools`).
- **Tasks:**
  1. **Trim the 250-sign library down to 4 reliable PoC signs** for the live Dr. Huber demo:
     - **Confirm / Yes** (`Thumb_Up`)
     - **Decline / No** (`Thumb_Down`)
     - **Wait / Hold on** (`Open_Palm`)
     - **Book 5 PM / Ask Insurance** (`Fingers_5` or `Victory`)
  2. **Connect the 4-sign detector into Unmute** *(keep existing MediaPipe + 1-click fallback buttons intact so the demo never fails under venue lighting)*:
     - **If browser/JS:** emit a `SignEvent` via `onSignTrigger` in `src/components/SignCamera.tsx` with the 700ms hold ring and cooldown.
     - **If Python:** POST detected signs to `POST http://127.0.0.1:3000/api/mazed/tool` using `{ "tool": "submit_user_sign", "args": { "gesture": "Thumb_Up", "meaning": "Yes, confirm and book that slot" } }`.
  3. **Fix the `Open_Palm` vs `Fingers_5` collision** in `src/lib/gestureUtils.ts` so holding up an open palm for "Wait / Hold on" never accidentally maps to `Fingers_5` ("5 PM").
  4. **Polish live readability:** Persist Custom Sign Macros in `localStorage` and make the active detected sign badge large and readable from 2 meters away.
- **Verification:** `npx tsc --noEmit` exits `0`; test all 4 signs + 1-click fallbacks on `http://localhost:3000`.
- **Copy-Paste Prompt for Your AI (Grok Build / Cursor):**
  > Read `README.md` (Track A section + Cross-Track Contracts) and `src/components/SignCamera.tsx`, `src/lib/gestureUtils.ts`, `src/lib/types.ts`. I am on branch `feat/track-a-signs` (Track A). Help me: (1) fix the `Open_Palm` vs `Fingers_5` collision in `gestureUtils.ts` so "Wait" never triggers "5 PM", (2) integrate our 4-sign PoC detector cleanly while keeping the existing MediaPipe + 1-click fallback buttons working, and (3) persist Custom Sign Macros in `localStorage` and make the live sign badge large and readable. Only edit Track A files and run `npx tsc --noEmit` when done.

---

### Track B (1 person) — Mazed Percept-1 LiveKit Voice, Vision & Coaching Bridge
- **Branch:** `feat/track-b-percept`
- **Owned Files:** `agent/agent.py`, `src/lib/useLiveKitPercept.ts`, `src/app/api/livekit/token/route.ts`
- **Depends on / Feeds:** Receives Track A's signs over LiveKit `unmute.control`, drives **Mazed Percept-1** full-duplex audio + vision, and invokes Track C's `/api/mazed/tool` bridge.
- **Tasks:**
  1. **Add live coaching tool (`update_user_coaching`):** Add `@function_tool async def update_user_coaching(self, guidance: str, suggested_signs: list[str], tone: str = "neutral")` to `UnmuteAssistant` in `agent/agent.py`. Call `call_next_tool(self._room, "update_user_coaching", { "guidance": guidance, "suggestedSigns": suggested_signs, "tone": tone })` and update `agent/agent.py` instructions so Percept-1 pushes conflict warnings & next-sign suggestions whenever times are offered.
  2. **Handle typed receptionist test lines on `unmute.control`:** In `handle_control_packet` inside `agent/agent.py`, handle `type == "receptionist_text"` by injecting `[RECEPTIONIST SAID] "<text>"` into `assistant.chat_ctx` and calling `session.generate_reply(...)`. Add `sendReceptionistText(text)` in `src/lib/useLiveKitPercept.ts`.
  3. **Tune live Percept-1 call flow & Blind Vision:** Run `cd agent && uv run --python 3.12 agent.py dev`, verify clean `lk.transcription` captions without duplicates, test multi-turn calendar curveballs (2 PM conflict today, 10 AM conflict tomorrow), and verify `Blind Vision (Beta)` camera sharing works end-to-end.
- **Verification:** `cd agent && .venv/bin/python -c "import agent; print('OK')"` and `npx tsc --noEmit` both exit `0`.
- **Copy-Paste Prompt for Your AI (Grok Build / Cursor):**
  > Read `README.md` (Track B section + Cross-Track Contracts) and `agent/agent.py`, `src/lib/useLiveKitPercept.ts`, `src/app/api/livekit/token/route.ts`. I am on branch `feat/track-b-percept` (Track B). Help me: (1) add `@function_tool update_user_coaching` in `agent/agent.py` calling `/api/mazed/tool` so the deaf user sees live conflict warnings and suggested signs during Percept-1 calls, (2) handle `type == "receptionist_text"` in `unmute.control` + add `sendReceptionistText` in `useLiveKitPercept.ts`, and (3) ensure clean, non-duplicated live captions and Blind Vision camera streaming. Only edit Track B files and verify with `.venv/bin/python -c "import agent; print('OK')"` and `npx tsc --noEmit`.

---

### Track C (1 person) — Autonomous Tools, Conflict Coaching, UI Polish & Demo
- **Branch:** `feat/track-c-agent-ui`
- **Owned Files:** `src/lib/tools.ts`, `src/app/api/mazed/tool/route.ts`, `src/components/AgentTracePanel.tsx`, `src/components/CallPanel.tsx`, `src/app/page.tsx`, `src/lib/presets.ts`
- **Depends on / Feeds:** Powers Track B's real tool execution, surfaces Track A + Track B state in Mission Control UI, and coordinates the final live demo.
- **Tasks:**
  1. **Live coaching + Python sign bridge in `src/app/api/mazed/tool/route.ts`:**
     - Support `tool: "update_user_coaching"` (calling `updateGuidance(...)` in `src/lib/store.ts`).
     - Auto-update `lastGuidance` and `suggestedSigns` whenever `check_calendar` or `book_calendar_event` runs so the coaching banner updates even if Percept-1 forgets to call `update_user_coaching`.
     - Support `tool: "submit_user_sign"` (so a Python Track A detector can push signs into the session store and UI).
  2. **Prevent dual-agent collision in `CallPanel.tsx` and `page.tsx`:** When `percept.status === "connected"`, hide/disable the duplicate local `Start Call` button and route the typed Receptionist test input through `percept.sendReceptionistText(text)` instead of `/api/agent`.
  3. **Real Resend email & visual polish:** Configure `RESEND_API_KEY` + optional fallback LLM key in `.env.local`; highlight calendar conflicts (amber/red), newly booked events (emerald green), and real sent-email status badges in `AgentTracePanel.tsx`; refine the 3 Vienna presets in `presets.ts`.
  4. **Demo & submission:** Run 3 full rehearsals of the Dr. Huber 90-second script, record a 90s backup video at **16:45**, flip `mikec-1/unmute` to **Public** at **17:30**, and submit on `cursoraustria.com/submit` by **17:50**.
- **Verification:** `npx tsc --noEmit` exits `0` + full Dr. Huber loop verified on `http://localhost:3000`.
- **Copy-Paste Prompt for Your AI (Grok Build / Cursor):**
  > Read `README.md` (Track C section + Cross-Track Contracts) and `src/app/api/mazed/tool/route.ts`, `src/lib/tools.ts`, `src/components/CallPanel.tsx`, `src/components/AgentTracePanel.tsx`, `src/app/page.tsx`. I am on branch `feat/track-c-agent-ui` (Track C). Help me: (1) support `update_user_coaching` and `submit_user_sign` in `/api/mazed/tool` and auto-update `lastGuidance` + `suggestedSigns` on calendar checks/bookings, (2) prevent dual-agent collisions in `CallPanel.tsx` and `page.tsx` when `percept.status === "connected"`, and (3) polish conflict/booking/email visuals in `AgentTracePanel.tsx`. Only edit Track C files and run `npx tsc --noEmit` when done.

---

## Locked Cross-Track Contracts

Do not change these schemas without syncing across all 3 tracks:

1. **LiveKit Data Topic `unmute.control` (Frontend → Python Worker):**
   - `{ "type": "sign", "gesture": "GestureKey", "meaning": "string" }`
   - `{ "type": "whisper", "text": "string" }`
   - `{ "type": "receptionist_text", "text": "string" }`
   - `{ "type": "mode", "mode": "call" | "vision" }`
2. **LiveKit Data Topic `unmute.events` (Python Worker → Frontend):**
   - `{ "type": "tool_executed", "tool": "string", "result": { ... } }`
3. **Tool Bridge `POST /api/mazed/tool`:**
   - Supported `tool` values:
     - `"lookup_business"` (`{ query }`)
     - `"check_calendar"` (`{ date }`)
     - `"book_calendar_event"` (`{ title, date, startTime, endTime, location, notes }`)
     - `"send_confirmation_email"` (`{ to, subject, body }`)
     - `"update_user_coaching"` (`{ guidance, suggestedSigns, tone }`)
     - `"submit_user_sign"` (`{ gesture, meaning }`)
     - `"get_latest_user_sign"` (`{}`)

---

## Merge Checkpoints & Git Rhythm

- **13:25:** Cut branches (`git checkout -b feat/track-...`) and start building.
- **Merge syncs to `main`:** **14:30** · **15:45** · **16:45** (run `npx tsc --noEmit` before merging).
- **17:00:** Hard feature freeze — 3 full rehearsals of the Dr. Huber live demo.
- **17:30:** Flip repo to **Public** and submit by **17:50**.

```bash
# Quick merge rhythm
git add . && git commit -m "feat(track-X): ..."
git checkout main && git pull origin main
git merge feat/track-...
npx tsc --noEmit
git push origin main
git checkout feat/track-... && git merge main
```
