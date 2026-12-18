# Teaching Unmute our own signs

How to record the five phrases so the app recognises them. It takes about ten
minutes per person. Recordings stay in the browser you record in, so do this
on the laptop and in the browser you will demo with.

## How it works

The sign recogniser was written by the Unmute team at the hackathon
(`src/lib/signMatcher.ts`, `src/lib/signEngine.ts`). It has no trained sign
model.

1. Google's MediaPipe Holistic library finds body points in each camera frame.
2. Our code reads both hands (21 points each) and both shoulders. Each hand
   becomes its shape and its position relative to the shoulders, so it does not
   matter how tall you are or how far you sit.
3. A sign starts when a hand rises and ends when both hands have been down
   for about a third of a second.
4. The sign is compared with every take you recorded, allowing for faster or
   slower signing. The closest phrase wins if it is clearly closer than the
   next one.

Nothing is uploaded. Camera frames, points and takes stay in the browser.

## Before you start

1. Start the app. In PowerShell use `pnpm.cmd`, because plain `pnpm` is blocked
   by the script policy on some Windows machines.

   ```powershell
   cd unmute
   pnpm.cmd install
   pnpm.cmd exec next dev
   ```

2. Open http://localhost:3000 in Chrome. The first camera start downloads the
   tracking model from Google, so you need internet.
3. Position yourself as described below.

## How to sit in front of the camera

The recogniser needs both hands and both shoulders. Without both shoulders it
shows "Move back until both shoulders are in view" and does not read signs.

- **Framing:** from the top of your head to about your waist. Both shoulders
  inside the picture, with a hand's width of free space on each side.
- **Distance:** roughly 80 to 100 cm from the laptop. Stretch both arms out
  to the sides and forward. If a hand leaves the picture, move back.
- **Height and angle:** camera at eye level and straight ahead. Raise the
  laptop on a box if you look down at it. Face the camera, do not turn.
- **Centre:** your nose in the middle of the picture.
- **Hands:** start and end every sign with both hands down, in your lap or
  below the picture. A hand held up at chest height counts as still signing.
- **Light:** in front of you, from a window or lamp. No bright window or lamp
  behind you, because your hands turn into dark shapes.
- **Background:** plain, with nothing moving. Nobody else in the picture.
- **Clothes:** sleeves that contrast with your hands and do not cover them.
- **Stay put:** record the takes and do the demo from the same seat, at the
  same distance, signing with the same hand.

In **ASL words** mode press **Tracking points off** at the bottom of the camera
to turn the points on. They are drawn over the video: a pink and
a blue hand skeleton, yellow dots on the shoulders, faint dots on the face. If
a hand has no skeleton, the recogniser does not see it. Fix the light or the
position before recording.

## Record the takes

1. Above the camera view choose **ASL words**. Choose it before you start the
   camera, so the camera does not open a Percept call.
2. Press **Camera** and allow camera access. The first time, the guided camera
   setup runs. Wait for "Sign a taught phrase, then lower your hands."
3. Find the phrase buttons at the bottom of the camera view.
4. Press a phrase, for example **Hi 0/3**. Recording is now on for that phrase
   and stays on.
5. Start with your hands down. Sign the phrase at normal speed. Lower your
   hands. You see "Saved take 1". Sign it again for take 2, and again for
   take 3. You do not need to touch the laptop between takes.
6. Press the phrase again to stop recording. It shows **✓** from three takes.
7. Do the same for the other four phrases.
8. A phrase keeps your ten newest takes. The **×** next to a phrase deletes
   your takes of that phrase only.
9. Each signer records on their own laptop and shares the takes through Git.
   The steps are in `data/signs/README.md`.

A take is one movement from hands down to hands down. Sign HOW and YOU as one
flow. If you drop your hands in between, it becomes two signs.

While recording is on, every movement is saved as a take, also a scratch of
the nose. Stop recording before you move around.

## Check that it works

1. With recording off, sign a phrase.
2. The app shows the phrase as a suggestion and a line such as
   "Closest: Hi, 71% match (distance 1.02, next 2.40)".
3. Try each phrase five times. Write down the phrase shown, the distance and
   the next distance. A good result has a small distance and a much larger
   next distance.
4. "Unsure" means the sign was too far from every take, or two phrases were
   about equally close.

Teach at least two phrases before you judge accuracy. With one phrase taught,
almost every movement matches it.

The limits for "sure" are first guesses (`MAX_DISTANCE` and `MIN_MARGIN` in
`src/lib/signMatcher.ts`). Set them from the distances you write down.

## If phrases get mixed up

- Pick signs that look different. Use the salute for **Hi**, because the wave
  looks like **Goodbye**. Use FINE (thumb on the chest) for **I am good**,
  because GOOD starts at the chin like **Thank you**.
- Record every take the way you will sign in the demo.
- A bad take stays until it is pushed out by newer ones. To start over press
  **Clear taught**. This removes all phrases.
- Keep the unused hand down and still.

## How to sign the five phrases

All links were checked on 18 December 2026. The first link for each phrase is
a clip of a few seconds from Dr. Bill Vicars (ASL University).

| Phrase | How | Videos |
|---|---|---|
| Hi | Flat hand at the forehead, move it outward like a small salute. | [SALUTE-hello](https://www.youtube.com/watch?v=9TBFXByAjNE) · [hello, Start ASL](https://www.youtube.com/watch?v=MbggypBmHGw) |
| Thank you | Fingertips of a flat hand on the chin, move the hand forward and a little down. | [THANK-YOU](https://www.youtube.com/watch?v=2W0BDFUjsG0) · [Learn How to Sign](https://www.youtube.com/watch?v=qlWPnATjNx0) |
| How are you | HOW: curved hands, knuckles together, roll them forward to palms up. YOU: point at the other person. | [HOW YOU?](https://www.youtube.com/watch?v=1wvGNvkRtNY) · [Learn How to Sign](https://www.youtube.com/watch?v=CBw6eipIloQ) · [ASL LOVE short](https://www.youtube.com/shorts/F8oD0_KEQas) |
| I am good | FINE: open hand, fingers spread, tap the thumb on the middle of the chest. | [FINE](https://www.youtube.com/watch?v=YSTnrscx1UY) · [Hi, how are you, I'm fine short](https://www.youtube.com/shorts/rlvPE5d4Rr8) |
| Goodbye | Open hand up, palm forward, bend the fingers down and up as a wave. | [BYE](https://www.youtube.com/watch?v=4e14uNAn2Ao) · [Learn How to Sign](https://www.youtube.com/watch?v=SwhzH7GLL1k) · [hello vs goodbye short](https://www.youtube.com/shorts/mhPhWGdtmH0) |

The sign descriptions come from the video listings and were not reviewed by a
Deaf signer. Watch the clips and copy the signer, not the text.

## Adding a new word or movement

1. In **ASL words** mode type the word in the **new word** box at the bottom
   of the camera and press **Add word** (or Enter).
2. A button for it appears and recording starts. Sign it three times, with
   your hands down between takes, then press the button to stop.
3. Export and commit your takes as in `data/signs/README.md`. Everyone who
   pulls them gets the new word too.

The text you type is what lands in the message box, so write it the way it
should be spoken. Any movement can be taught. The **×** next to a word you
added deletes your takes of it, and the word too if nobody else has takes.

The five starting phrases are the `PHRASES` list at the top of
`src/components/AslComposer.tsx`.

## Tests

```powershell
node scripts/check-sign-matcher.mjs
pnpm.cmd exec tsc --noEmit
```

The first command checks feature building, matching across signing speed and
position, and sign cutting on made-up hand paths. It does not use a camera.

## What is ours and what is not

- **Written by the team at the hackathon:** the sign recogniser, the teach
  flow and this guide.
- **Libraries we use:** MediaPipe (Google) for body tracking, alongside the
  app's other packages listed in `package.json`.
- **History:** earlier commits on this branch tried a third-party pretrained
  sign model, GestureSign. It was removed and is not used by the app.
