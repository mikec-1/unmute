# SignRelay — 4-Person Task Split & Git Workflow

## Golden Rule for a 5-Hour Hackathon
**No slow PR review queues.** Split ownership cleanly by file so you don't overwrite each other, work on short-lived feature branches, and **merge into `main` every 45 minutes** (fast sanity check: `pnpm build` passes, then merge).

Lock `src/lib/types.ts` early—only change shared types after a 30-second verbal check across the table.

---

## File Ownership & Branches

| Role | Branch | Owned Files | Focus |
| :--- | :--- | :--- | :--- |
| **CS #1 — Webcam & Signs** | `feat/signs` | `src/components/SignCamera.tsx`, `src/lib/gestureUtils.ts` | Tune MediaPipe gesture stability, 1–5 finger counter accuracy, optional FaceLandmarker head nod/shake, custom sign macro editor UI, and Vision snapshot button. |
| **CS #2 — Grok Agent & Tools** | `feat/agent` | `src/lib/grokAgent.ts`, `src/lib/tools.ts`, `src/app/api/agent/route.ts`, `src/components/AgentTracePanel.tsx` | Tune Grok prompts & multi-step tool calling, wire real Resend email & `.ics` / Google Calendar, polish Grok Vision analysis for Blind mode. |
| **CS #3 — Voice & Mazed Bridge** | `feat/voice-mazed` | `src/components/CallPanel.tsx`, `src/app/api/mazed/webhook/route.ts`, `src/app/api/mazed/tool/route.ts` | Wire Mazed embed / outbound call / webhook transcript ingestion + MCP tool bridge, ensure smooth mic + TTS fallback in noisy room. |
| **Econ Founder — Product, Presets & Demo** | `feat/demo-presets` | `src/lib/presets.ts`, `src/app/page.tsx` (copy/polish), demo props & pitch | Talk to Mazed & xAI mentors, refine realistic Vienna business directory & conflict scenarios in `presets.ts`, prep physical props (bill/medicine box for Blind mode bonus), rehearse 90s live demo. |

*(Shared contract files: `src/lib/types.ts`, `src/lib/store.ts`, `src/app/api/state/route.ts` — coordinate before editing.)*

---

## 5-Hour Milestone Timeline

- **12:45 – 13:15 | Kickoff & Keys**
  - Push repo to GitHub, teammates `git clone` and `cp .env.example .env.local`.
  - Econ teammate gets xAI credits, Mazed API/webhook details, and Resend free API key.
- **13:15 – 14:30 | End-to-End Core Loop**
  - First `main` merge at **14:00**.
  - Goal by 14:30: Start a preset call → speak/type receptionist line ("2 PM or 5 PM?") → Grok spots 2 PM conflict → hold up `5` or `👍` → Grok books 5 PM + sends confirmation email.
- **14:30 – 16:00 | Mazed Live Call + Custom Signs**
  - Merge at **15:00** and **15:45**.
  - Connect Mazed voice call via `ngrok` webhooks/tools, test custom sign macros live.
- **16:00 – 17:00 | Blind / Vision Assist Bonus + Polish**
  - Merge at **16:30**.
  - If core call loop is solid, test `Blind Vision (Beta)` mode: hold up an Austrian bill/medicine box → Grok Vision reads it, speaks guidance, and books/emails.
- **17:00 – 18:00 | Feature Freeze & Rehearsal**
  - Merge final polish by **17:15**. No risky refactors after 17:15!
  - Test noisy-room fallbacks (1-click sign buttons + typed receptionist quick input).
  - Run the exact 90-second live demo 3 times end-to-end.

---

## Fast Git Rhythm (Every 45 Minutes)

```bash
# Start your branch
git checkout -b feat/signs

# Before merging to main
git add .
git commit -m "feat(signs): tune finger counting and hold timer"
git checkout main
git pull origin main
git merge feat/signs
pnpm build   # Verify clean build before pushing!
git push origin main
git checkout feat/signs
git merge main
```
