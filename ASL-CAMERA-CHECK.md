# Camera position check for ASL signing

A spec for a guided position check, like the "fit your face in the frame" step
of an ID verification app. The signer sees themselves with an outline and a
short checklist. Each line turns green when it is met. When all lines hold for
one second, signing unlocks.

Nothing here is built yet. The rules come from how the sign model judges
framing. The number thresholds are starting values and need tuning at a real
camera.

## Why

The sign model reads both hands, the shoulders, the upper body and the lips.
It refuses to guess when a shoulder is out of view, and it pauses when it sees
a second person. Most bad results come from sitting too close, too low or
off-centre. Today the page shows none of this. It only says "Unsure".

## What the signer must do

| # | Rule | Hint to show when it fails |
|---|---|---|
| 1 | One person in the picture | "Only one person in view" |
| 2 | Face and both shoulders visible | "Move back until both shoulders show" |
| 3 | Centred left to right | "Move left" / "Move right" |
| 4 | Right distance, about 80 to 100 cm | "Move back" / "Come closer" |
| 5 | Head near the top, waist near the bottom | "Raise the camera" / "Lower the camera" |
| 6 | Both hands can be seen when raised | "Hold both hands up next to your face" |
| 7 | Enough light from the front | "Face the light. No window behind you" |
| 8 | Hands down and still | "Lower your hands to start" |

Rule 8 comes last. The app finds the start and end of a sign by the hands
going up and coming down, so every sign must start from hands down.

## Flow

1. **Start.** The signer presses Camera in ASL words mode. The check opens
   over the video before any sign is read.
2. **Outline.** Draw a head-and-shoulders outline in the middle of the video.
   It is grey while rules fail and green when rules 1 to 5 pass.
3. **Checklist.** Show the rules as a list beside or under the video. Show
   only the first failing rule's hint in large text, so there is one thing to
   fix at a time.
4. **Hands test.** When rules 1 to 5 pass, ask for both hands up (rule 6),
   then hands down (rule 8).
5. **Hold.** When every rule passes, fill a ring for one second. Any failure
   resets the ring.
6. **Ready.** Close the check and start reading signs. Keep a small status dot
   on the video.
7. **Later failures.** If rule 1 or 2 fails for more than two seconds while
   signing, show its hint as a banner over the video. Do not reopen the full
   check, and do not discard the draft message.
8. **Skip.** Give a "Skip check" button. A demo must never be blocked by it.

## Design rules

- The users are Deaf or hard of hearing. Use no sound cues.
- Never show state by colour alone. Each line has a tick or a cross and text.
- The video is mirrored. "Move left" must mean the signer's own left as they
  see it on screen. Test this with a person, not by reasoning.
- Hints are short commands, one line, readable from one metre.
- Respect `prefers-reduced-motion`: no pulsing outline, the ring fills in
  steps.

## Where the data comes from

The sign engine already tracks everything needed. It is built from
`scripts/asl-engine.mjs` into `public/asl/engine.mjs` by
`node scripts/setup-asl.mjs`.

**Ready-made status.** For every frame the engine's recogniser computes one of
these, but `asl-engine.mjs` currently ignores the event:

| Status | Meaning | Covers rule |
|---|---|---|
| `crowded` | More than one person found | 1 |
| `nothing` | No person and no hands | 2 |
| `no-hands` | Person found, hands not in view | 6, 8 |
| `partial` | Hands seen, a shoulder is out of view | 2 |
| `ok` | Hands and both shoulders in view | 2, 6 |

To use it, handle `event.type === 'status'` (field `event.status`) in the
recogniser callback in `scripts/asl-engine.mjs` and pass it to the page.

**Raw landmarks.** Rules 3, 4 and 5 need positions. The tracker callback in
`asl-engine.mjs` (`tracker.start(video, frame => ...)`) receives `frame.frame`,
a `Float32Array` of 543 points with 3 numbers each (x, y, z) and `frame.poses`,
the number of people. A missing point is `NaN`. Point `i` is at
`frame.frame[3 * i]` (x) and `frame.frame[3 * i + 1]` (y).

| Points | Index |
|---|---|
| Face, 468 points | 0 to 467 |
| Left hand, 21 points | 468 to 488 |
| Body pose, 33 points | 489 to 521 |
| Right hand, 21 points | 522 to 542 |
| Nose | 489 |
| Left shoulder, right shoulder | 500, 501 |
| Left wrist, right wrist | 504, 505 |
| Left hip, right hip | 512, 513 |

x and y should be fractions of the picture, 0 to 1, with y growing downward.
Log a few frames to confirm before relying on it. "Left" is the signer's own
left, which appears on the right of an unmirrored picture.

## Starting thresholds

Shoulder width `w` is the x distance between points 500 and 501. Shoulder
centre `c` is their mean x.

| Rule | Passes when | Hint otherwise |
|---|---|---|
| 3 Centred | `c` between 0.40 and 0.60 | Below: move one way. Above: the other. |
| 4 Distance | `w` between 0.22 and 0.38 | Above: move back. Below: come closer. |
| 5 Height | Nose y between 0.15 and 0.35, shoulder y below 0.60 | Raise or lower the camera. |
| 6 Hands up | Both hand blocks have numbers, not `NaN` | Hold both hands up. |
| 8 Hands down | Both hand blocks are `NaN` for 0.5 s | Lower your hands. |

Rule 7 (light) is not in the landmarks. Draw the video to a small canvas a few
times per second and take the mean brightness. Start with "too dark" below 60
of 255. Skip this rule if time is short. Poor light already shows up as hands
not being found.

## Files

- `scripts/asl-engine.mjs`: pass status and landmarks out of the engine.
- `src/components/AslComposer.tsx`: receives engine reports today.
- `src/components/SignCamera.tsx`: holds the video element. The outline and
  checklist overlay belong over it. This file is Mike's design, so keep the
  change small.

After changing `asl-engine.mjs`, run `node scripts/setup-asl.mjs`, then
`pnpm.cmd exec tsc --noEmit` and `node scripts/check-asl.mjs`. The smoke test
runs on a blank synthetic video, so it must still pass with the check skipped
or the check must not block when no person is found in the test.

## Done when

- A new signer reaches "Ready" in under 20 seconds without help.
- Sitting too close, off-centre, or with a second person behind each shows
  the right hint.
- Skip works, and a failed check never loses the draft message.
- Checked by a person at a real camera, with the mirror directions confirmed.
