# Unmute — Quick Team Sync & Merge Checklist

All detailed track specs, owned files, cross-track JSON contracts, and copy-paste AI prompts live in [README.md](./README.md).

## Branches (4 People Across 3 Tracks)

- **Track A (2 people):** `feat/track-a-signs` — 4-sign PoC + camera (`src/components/SignCamera.tsx`, `src/lib/gestureUtils.ts`)
- **Track B (1 person):** `feat/track-b-percept` — Mazed Percept-1 LiveKit worker & bridge (`agent/agent.py`, `src/lib/useLiveKitPercept.ts`, `src/app/api/livekit/token/route.ts`)
- **Track C (1 person):** `feat/track-c-agent-ui` — Tools, coaching banner, UI & demo (`src/lib/tools.ts`, `src/app/api/mazed/tool/route.ts`, `src/components/AgentTracePanel.tsx`, `src/components/CallPanel.tsx`, `src/app/page.tsx`, `src/lib/presets.ts`)

## Today's Checkpoints

- **13:25** — Pull `main`, copy `.env.local` from team chat, cut your branch, paste your track prompt from `README.md` into Grok Build / Cursor.
- **14:30** — First merge to `main` (Track B coaching tool + Track C coaching handler + Track A open-palm fix).
- **15:45** — Second merge to `main` (4-sign PoC connected + full Percept-1 Dr. Huber test).
- **16:45** — Final merge to `main` + record 90-second backup video.
- **17:00** — Hard feature freeze; rehearse live Dr. Huber demo 3 times.
- **17:30** — Verify `.env.local` is not tracked, flip `mikec-1/unmute` to **Public**.
- **17:50** — Submit on `cursoraustria.com/submit`.
