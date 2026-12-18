# SignRelay — Autonomous Accessibility Call & Action Agent

Built for **Grok Build Hackathon Vienna** (Open Track + Mazed Challenge).

SignRelay lets non-verbal, mute, or deaf users steer live phone/voice calls in real time using webcam gestures (`1–5`, `👍`, `👎`, `✋`, `✌️`, head nods) and custom sign macros—backed by an autonomous **Grok** agent that checks their calendar, flags time conflicts, negotiates, books appointments, and sends real confirmation emails. It also includes an extensible **Blind / Vision Assist** mode using Grok Vision on live camera snapshots.

## Quick Start

1. **Install dependencies & set environment variables**
   ```bash
   cp .env.example .env.local
   # Paste your XAI_API_KEY (and optional RESEND_API_KEY / MAZED_* vars) into .env.local
   pnpm install
   ```

2. **Run the dev server**
   ```bash
   pnpm dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

3. **Expose local webhooks/tools to Mazed**
   ```bash
   ngrok http 3000
   ```
   Point Mazed webhooks to `https://<your-ngrok-url>/api/mazed/webhook` and custom tool calls to `https://<your-ngrok-url>/api/mazed/tool`.

## Push to GitHub for Your Team

```bash
gh repo create signrelay --private --source=. --remote=origin --push
```

## Architecture Overview

- **Webcam & Gesture Layer (`src/components/SignCamera.tsx`)**: Client-side `@mediapipe/tasks-vision` (`GestureRecognizer` + 1–5 finger counter + 700ms hold ring + custom sign macros + 1-click fallback buttons + Vision snapshot button).
- **Voice & Call Bridge (`src/components/CallPanel.tsx`)**: Live browser SpeechRecognition + SpeechSynthesis loop out of the box, plus optional `NEXT_PUBLIC_MAZED_EMBED_URL` iframe and Mazed webhook/tool endpoints.
- **Autonomous Grok Agent (`src/lib/grokAgent.ts`, `src/lib/tools.ts`)**: Multi-step OpenAI-SDK tool-calling loop against `https://api.x.ai/v1` (`lookup_business`, `check_calendar`, `book_calendar_event`, `send_confirmation_email`) + Grok Vision frame analysis.
- **Live Agent Trace & Artifacts (`src/components/AgentTracePanel.tsx`)**: Streams tool calls, highlights calendar conflicts & booked slots (with `.ics` download), and displays email confirmations.

See [TEAM_TASKS.md](./TEAM_TASKS.md) for the 4-person split and Git merge rhythm.
