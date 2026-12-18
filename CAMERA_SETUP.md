# Camera setup (signs & gestures)

Before Unmute reads your hands, run this short setup — same idea as Face ID: get in frame once, then signs stay reliable.

Source tip from Track A [`ASL.md`](https://github.com/mikec-1/unmute/blob/feat/track-a-signs/ASL.md) on `feat/track-a-signs`: **include your shoulders, face, and both hands.** Sign one gesture, lower your hands, and pause.

## Quick checklist

1. **Frame** — Center your **face** in the oval (head and shoulders visible). Setup tracks your face like Face ID — not your hand.
2. **Distance** — About an arm’s length from the lens (~40–70 cm). Too close and the face fills the oval; too far and detection drops.
3. **Height** — Camera near eye level. Laptop lid angled so you look roughly straight into the lens (not steeply up or down).
4. **Angle** — Face the camera square-on. Sit centered; avoid strong side profile.
5. **Light** — Soft light from the **front** (window or lamp in front of you). Avoid a bright window or lamp **behind** you — backlight kills face/hand contrast.
6. **Background** — Plain, flat wall or plane behind you. Busy shelves, moving people, and patterned curtains cause false triggers.
7. **Hand check** — Final step only: raise one hand so sign recognition can lock.

## Why this matters

Unmute’s browser path uses MediaPipe gesture recognition. It works best when hands are large enough in the frame, lit from the front, and not competing with a bright or cluttered background. Venue lighting is unpredictable — the 1-click relay keys remain the safety net, but a good setup makes live signs trustworthy.

## In the app

1. Press **Camera** (or start a call — the app opens the camera).
2. **Live setup** runs like Face ID: each step pauses so you can **read the instruction**, then tracks your face in real time. A ring fills while you hold a good pose, then a clear **success** message stays on screen before the next step (or tap **Next**).
3. You can **Skip setup** anytime; use **Back** to redo the previous step.
4. Re-run anytime via **Recalibrate** on the camera panel.

Setup completion is stored in `localStorage` (`unmute.cameraSetup.done.v1`) so returning users skip it until they recalibrate.

## Demo / venue tips

- Prefer a wall behind the signer, not a glass façade or stage lights in frame.
- If the room is dim, add a desk lamp facing the signer — not a spotlight behind them.
- Keep fallback keys visible while live; do not rely on camera alone under harsh lights.
