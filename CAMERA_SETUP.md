# Camera setup (signs & gestures)

Before Unmute reads your hands, run this short Face ID–style setup: lock your **scene** (face + light), then lock your **control** (hand + a real sign).

Source tip from Track A [`ASL.md`](https://github.com/mikec-1/unmute/blob/feat/track-a-signs/ASL.md) on `feat/track-a-signs`: include head, shoulders, and hands in a comfortable signing distance.

## Steps in the app

1. **Position** — Center your face in the oval at about an arm’s length. Camera near eye level, face the lens square-on.
2. **Light** — Soft light from the **front**. Avoid a bright window or lamp **behind** you.
3. **Hand** — Raise your signing hand into the on-screen target zone (mid-frame). Keep it large and steady.
4. **Try a sign** — Hold a thumbs-up (**Confirm**) in that zone until it locks — same hold you’ll use live.

Each step pauses so you can read the instruction, fills a ring while you hold a good pose, then shows a clear success beat (or tap **Next**).

## Why this shape

- **Face** = scene lock (distance, height, angle) so hands stay in a reliable capture range.
- **Hand** = control lock so MediaPipe can see the signing hand where gestures fire.
- **Try a sign** = one successful Confirm so you feel the product before the call starts.

## In the app

1. Press **Camera** (or start a call — the app opens the camera).
2. Complete **Live setup** (or **Skip setup**).
3. Re-run anytime via **Recalibrate**.

Setup completion is stored in `localStorage` (`unmute.cameraSetup.done.v2`).

## Demo / venue tips

- Prefer a wall behind the signer, not a glass façade or stage lights in frame.
- If the room is dim, add a desk lamp facing the signer — not a spotlight behind them.
- Keep fallback keys visible while live; do not rely on camera alone under harsh lights.
