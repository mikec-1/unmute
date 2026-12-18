# Unmute

**Real-time sign-to-speech & live-caption phone calls for deaf and non-verbal users.**

Built at **Grok Build Hackathon Vienna** (Open Track + Mazed Percept-1 Challenge).

---

## Why Unmute?

Sign language (ASL / ÖGS) is a deaf person's **native language**—written English or German is a second language. Forcing someone to slowly type on a mobile keyboard during a live phone call creates awkward silence, cognitive strain, and dropped calls at phone-only institutions (doctors, delivery drivers, banks, service counters).

**Unmute** lets deaf and non-verbal users communicate in **real time using their own signs, head motions, and 1-tap replies**, while **Mazed Percept-1** speaks naturally on the line and turns incoming speech into live captions.

---

## What It Does

### 1. Live Two-Way Call Relay (`Mazed Percept-1` + `LiveKit`)
* **Instant Phone Join via QR Code / Link:** Open a live call room and let anyone answer from a phone or second browser at `/phone/[room]`—no app install required.
* **Full-Duplex Voice Bridge:** **Mazed Percept-1** (`livekit-plugins-mazed`) listens to the remote caller, streams live captions to the screen, and speaks the user's signed phrases, head motions, and replies naturally on the line.
* **Interactive Demo Call & Vision Assist:** Includes a built-in **Demo Call** mode for zero-setup testing and a **Vision Assist** mode where Percept-1 sees the live camera feed and describes notes, medicine boxes, bills, or scenes aloud.

### 2. Custom In-Browser ASL Recognizer & Live Trainer
Instead of relying on a brittle pretrained sign classifier, we built a custom sign engine from scratch (`src/lib/signEngine.ts`, `src/lib/signMatcher.ts`):
* **Body- & Speed-Invariant Matching:** Uses **MediaPipe Holistic** (21 points per hand + shoulder framing) normalized relative to the signer's shoulders, matched across signing speeds so distance, height, and pace don't break recognition.
* **Face ID–Style Camera Setup & Attention Gate:** Guided framing/lighting calibration (`CAMERA_SETUP.md`) plus an **Attention Gate** so signs only trigger when you're facing the camera.
* **Live Match Confidence Ring & Natural Controls:** Displays real-time match confidence directly over the video, alongside **head nod (`Yes`) / head shake (`No`)**, a **Stop** gesture, contextual **1-tap Reply Options**, and a typed chat fallback.
* **Teach Any Phrase in 3 Takes:** Record new phrases directly in the browser, save them to `data/signs/<signer>/<signer>.json`, and merge multi-signer datasets automatically via `/api/signs` (pre-loaded with multi-signer takes for `Hi`, `Thank you`, `How are you`, `I am good`, `Goodbye`, `My name is`, `I love you`, and `Where are you going?`).

### Grok turns a few signs into natural sentences (Mazed is the only voice)

* **Context, not word-by-word:** the worker (`agent/agent.py`) gathers the signs made within ~1 s and sends them with the call so far to `POST /api/agent`; Grok (`src/lib/callComposer.ts`, fast `XAI_COMPOSE_MODEL`) writes one short, natural first-person line, and Mazed says it. "No" + "4" after "Can you come at 10?" becomes "Ah, 10 doesn't work for me. Could we do 4 instead?"
* **The user stays in control:** Grok keeps exactly what was signed and adds only conversational wording; Mazed never answers for the user. If Grok takes longer than `GROK_TIMEOUT_SECONDS` (4 s) or fails, Mazed phrases the signs itself.
* **When the caller speaks,** Grok updates the user's on-screen hint and reply options; nothing is spoken. No browser voices anywhere: Demo Call is captions only.
* Set the same `UNMUTE_WORKER_SECRET` for the app and the worker so only the worker can call `/api/agent`. Tests: `cd agent && .venv/bin/python test_sign_relay.py`, `node scripts/test-sign-compose.mjs` (needs `pnpm dev`), `pnpm test:mobile`.

### 3. Privacy-First Personal Details & Grok Call Summary
* **My Details (Local Only):** Store full name, date of birth, address, phone, email, or social security number strictly in browser `localStorage`. Nothing is sent until the caller asks and you explicitly tap **Say it** (`src/components/MyDetails.tsx`).
* **Post-Call Summary (`xAI Grok`):** At the end of a call, **Grok (`grok-4.7`)** summarizes the transcript into three crisp, scannable lines—who you spoke to, what was agreed, and any next steps (`src/app/api/summary/route.ts`).

---

## Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                        Browser (Next.js 15 + React 19)                  │
│  Webcam ─▶ MediaPipe Holistic ─▶ Custom DTW Sign Matcher + Head Motion  │
│  Live Captions ◀─ LiveKit WebRTC ─▶ Signs / Replies / My Details        │
│  Post-Call Recap ◀────────── POST /api/summary (xAI Grok)               │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ LiveKit Room (audio + data topics)
                                    ▼
┌─────────────────────────────────────────────────────────────────────────┐
│             Python Worker (`agent/agent.py` · LiveKit Agents)           │
│         Mazed Percept-1 (`livekit-plugins-mazed` · Full-Duplex)         │
└───────────────────────────────────┬─────────────────────────────────────┘
                                    │ WebRTC Audio
                                    ▼
                    Remote Caller (`/phone/[room]` via QR)
```

---

## Quick Start

### Prerequisites
* **Node.js 22.12+** & **pnpm** (or `npm`)
* **Python 3.10–3.13** & **uv** (for the Mazed Percept-1 LiveKit worker)
* Credentials in `.env.local` (see `.env.example` — **not needed** if you only want to run ASL training or Demo Call)

### 1. Install & Configure
```bash
git clone https://github.com/mikec-1/unmute.git
cd unmute
pnpm install
cp .env.example .env.local
# Fill in MAZED_API_KEY, LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET, and XAI_API_KEY
```

### 2. Terminal 1 — Next.js Frontend & API Routes
```bash
pnpm dev
```
Open [http://localhost:3000](http://localhost:3000) in Chrome.

### 3. Terminal 2 — Mazed Percept-1 LiveKit Worker
```bash
cd agent
uv sync --python 3.12
uv run --python 3.12 agent.py dev
```

*(To join a live call from a mobile phone, expose port `3000` over HTTPS with `ngrok http 3000` so mobile browsers allow microphone access—see [REAL_CALL_OPTIONS.md](./REAL_CALL_OPTIONS.md).)*

---

## Project Structure

| Path | Description |
| :--- | :--- |
| `src/components/SignCamera.tsx` | Unified camera view, Face ID setup, Attention Gate, live confidence ring, head nod/shake |
| `src/components/AslComposer.tsx` | Trained ASL matcher UI, in-app 3-take trainer, and multi-signer sync |
| `src/lib/signEngine.ts`, `src/lib/signMatcher.ts` | Team-built MediaPipe Holistic feature extractor and speed-invariant sign matcher |
| `src/lib/headMotion.ts`, `src/lib/cameraSetup.ts` | Calibrated head nod/shake detection and guided camera setup |
| `src/components/CallPanel.tsx`, `src/components/CallInviteCard.tsx` | Live transcript, reply options, QR phone invite, and Grok call summary UI |
| `src/components/MyDetails.tsx` | Local-only personal details vault with 1-tap speak confirmation |
| `src/app/phone/[room]/page.tsx` | Zero-install remote caller handset page for phones and secondary browsers |
| `src/app/api/signs/route.ts` | Loads and merges multi-signer takes from `data/signs/<signer>/*.json` |
| `src/app/api/summary/route.ts` | Post-call 3-line summary powered by **xAI Grok (`grok-4.7`)** |
| `src/app/api/livekit/token/route.ts` | Mints scoped LiveKit room tokens & dispatches `unmute-agent` |
| `agent/agent.py` | Python LiveKit worker running **Mazed Percept-1** (`livekit-plugins-mazed`) |
| `data/signs/` | Shared multi-signer ASL recordings (`alex/`, `david/`) |

---

## Verification & Docs

```bash
node scripts/check-sign-matcher.mjs   # Unit tests for sign feature extraction & speed-invariant matching
npx tsc --noEmit                      # TypeScript check
```

* **[ASL-TRAINING.md](./ASL-TRAINING.md)** — How the custom sign recognizer works and how to record clean takes
* **[data/signs/README.md](./data/signs/README.md)** — Sharing multi-signer recordings through Git
* **[CAMERA_SETUP.md](./CAMERA_SETUP.md)** — Guided Face ID–style camera calibration & venue lighting tips
* **[REAL_CALL_OPTIONS.md](./REAL_CALL_OPTIONS.md)** — Two-device WebRTC phone join now & LiveKit SIP PSTN roadmap

---

## Built With

* **Mazed Percept-1** (`livekit-plugins-mazed`) — Full-duplex real-time audio & vision model
* **LiveKit** — Low-latency WebRTC rooms & Python Agents framework
* **xAI Grok (`grok-4.7`)** & **Grok Build** — Turning signs into natural sentences in context, post-call summaries, and rapid parallel development
* **MediaPipe Tasks Vision** — Real-time in-browser hand, pose, and face landmarks
* **Next.js 15, React 19, TypeScript, Tailwind CSS 4, Motion**
