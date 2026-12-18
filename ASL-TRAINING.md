# Teaching Unmute our own signs

How to record the five phrases so the app recognises them. It takes about ten
minutes per person. Recordings stay in the browser you record in, so do this
on the laptop and in the browser you will demo with.

## Before you start

1. Start the app. In PowerShell use `pnpm.cmd`, because plain `pnpm` is blocked
   by the script policy on some Windows machines.

   ```powershell
   cd unmute
   node scripts/setup-asl.mjs
   pnpm.cmd exec next dev
   ```

   `setup-asl` is needed once per machine. It downloads the model.
2. Open http://localhost:3000 in Chrome.
3. Position yourself as described below.

## How to sit in front of the camera

The model reads your hands, shoulders, upper body and lips. It refuses to
guess when it cannot see both shoulders, and it pauses when it sees a second
person.

- **Framing:** from the top of your head to about your waist. Both shoulders
  inside the picture, with a hand's width of free space on each side.
- **Distance:** about an arm's length and a half from the laptop, roughly
  80 to 100 cm. Stretch both arms out to the sides and forward. If a hand
  leaves the picture, move back.
- **Height and angle:** camera at eye level and straight ahead. Raise the
  laptop on a box if you look down at it. Face the camera, do not turn.
- **Centre:** your nose in the middle of the picture.
- **Hands:** start and end every sign with both hands down, at your lap or
  below the picture. That is how the app knows where a sign begins and ends.
- **Light:** in front of you, from a window or lamp. No bright window or lamp
  behind you, because your hands turn into dark shapes.
- **Background:** plain, with nothing moving. Nobody else in the picture, not
  even walking past behind you.
- **Clothes:** sleeves that contrast with your hands, not skin-coloured. No
  long sleeves over the hands. Keep hair and scarves away from the mouth.
- **Stay put:** record the takes and do the demo from the same seat, at the
  same distance, signing with the same hand.

Quick check before recording: press **Camera**, hold both open hands next to
your face, then stretch them out to the sides. You should see hands, face and
both shoulders the whole time.

## Record the takes

1. Above the camera view choose **ASL words**. Choose it before you start the
   camera, so the camera does not open a Percept call.
2. Press **Camera** and allow camera access. Wait for "Sign one word or taught
   phrase, then lower your hands."
3. Open **Teach signs** under the message box.
4. Press a phrase, for example **Hi 0/3**. The text changes to "Recording".
5. Start with your hands down. Sign the phrase once at normal speed. Lower
   your hands and hold still for a moment. You see "Saved take 1".
6. Press the same phrase again and repeat until it shows **✓** (three takes).
7. Do the same for the other four phrases.
8. The second signer then adds three takes of each phrase in the same browser.
   A phrase keeps its ten newest takes.

A take is one movement from hands down to hands down. If you pause in the
middle of "How are you", the app cuts it into two signs. Sign HOW and YOU as
one flow.

## Check that it works

1. With nothing selected in **Teach signs**, sign a phrase.
2. The app shows the phrase as a suggestion and "Closest: … , NN% match".
3. Try each phrase five times and note how often the right one comes up.
4. "Unsure" means two taught phrases looked almost the same. See below.

Teach at least two phrases before you judge accuracy. With one phrase taught,
almost every movement matches it.

## If phrases get mixed up

- Pick signs that look different. Use the salute for **Hi**, because the wave
  looks like **Goodbye**. Use FINE (thumb on the chest) for **I am good**,
  because GOOD starts at the chin like **Thank you**.
- Record every take the way you will sign in the demo: same seat, same
  distance, same hand.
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

## Changing the phrase list

The phrases are the `PHRASES` list at the top of
`src/components/AslComposer.tsx`. Add a phrase there and it appears in
**Teach signs**. Any movement can be taught. It does not have to be one of
the 250 words in `ASL-SIGNS.md`.
