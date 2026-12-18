# Unmute — Autonomous Accessibility Call & Action Agent

Built for **Grok Build Hackathon Vienna** (Open Track + Mazed Percept-1 Challenge).

Unmute lets non-verbal, mute, or deaf users steer live voice/phone conversations in real time using webcam hand gestures (`1–5`, `👍`, `👎`, `✋`, `✌️`) and custom sign macros—backed by **Mazed Percept-1** (full-duplex audio + vision over LiveKit) and autonomous tool calling (`lookup_business`, `check_calendar`, `book_calendar_event`, `send_confirmation_email`). It also includes **Blind Vision (Beta)** where Percept-1 or Grok Vision reads live camera input and acts on deadlines or documents.

## Quick Start (2 Terminals)

1. **Configure `.env.local`**
   ```bash
   cp .env.example .env.local
   ```
   Fill in:
   - `MAZED_API_KEY` (from the hackathon announcement)
   - `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (from your free project at [cloud.livekit.io](https://cloud.livekit.io))
   - Optional: `RESEND_API_KEY` + `DEMO_USER_EMAIL` for real email delivery, and `XAI_API_KEY` (or Gemini OpenAI-compatible key) for the local non-LiveKit fallback.

2. **Terminal 1 — Next.js Frontend & Tool Bridge**
   ```bash
   pnpm install
   pnpm dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

3. **Terminal 2 — Mazed Percept-1 LiveKit Python Worker**
   ```bash
   cd agent
   uv sync --python 3.12
   uv run --python 3.12 agent.py dev
   ```

4. **Connect Live:** Click **Connect Percept-1** in the center Call Panel. Talk into the mic (judge acts as receptionist), flash webcam gestures or 1-click sign triggers to steer live, and watch real calendar bookings + emails appear on the right.

## Submission Reminder (Before 18:00)

Make sure you flip `mikec-1/unmute` to **Public** in GitHub Settings before submitting on `cursoraustria.com/submit` (never commit `.env.local`).

## Architecture Overview

- **Webcam & Gesture Layer (`src/components/SignCamera.tsx`)**: Client-side `@mediapipe/tasks-vision` (`GestureRecognizer` + 1–5 finger counter + 700ms hold ring + custom sign macros + 1-click fallback buttons).
- **Percept-1 LiveKit Worker (`agent/agent.py`)**: Full-duplex `mazed.realtime.RealtimeModel` over LiveKit Cloud (`derek`/`sophie`), receiving live webcam signs on data topic `unmute.control`, updating context mid-call (`update_chat_ctx` + `generate_reply`), and executing real tools via `/api/mazed/tool`.
- **Voice & Call Bridge (`src/components/CallPanel.tsx`, `src/lib/useLiveKitPercept.ts`)**: LiveKit WebRTC audio/video/transcripts (`lk.transcription`) + automatic fallback to browser SpeechRecognition/TTS + `/api/agent`.
- **Live Agent Trace & Artifacts (`src/components/AgentTracePanel.tsx`)**: Real-time tool-call trace, live calendar conflict detection + `.ics` download, and email confirmation cards.

See [TEAM_TASKS.md](./TEAM_TASKS.md) for the 4-person split and Git merge rhythm.
