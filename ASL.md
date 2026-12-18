# ASL words for Unmute

This optional camera mode suggests isolated ASL words. The signer chooses a
word, edits the English draft and presses **Send to agent**. No model guess
is submitted automatically. Use the existing **Shortcuts** mode for macros.

## Local setup

Use Node 22.12+ (tested with Node 24), Git, npm and pnpm. Run from the
Unmute checkout after applying the patch.

```sh
pnpm install --frozen-lockfile
node scripts/setup-asl.mjs
pnpm dev
```

Open localhost:3000 in Chrome. In call mode choose **ASL words** before
starting the camera. Include your shoulders, face and both hands. Sign one
word, lower your hands and pause. Select a suggestion and check the draft.
The model suggests only the signs listed in `VOCAB` in
`src/components/AslComposer.tsx` (now hello, yes, no, tomorrow, thank you).
Add names from GestureSign's `labels.json` to grow it. An empty list allows
all 250. Type times, names and any missing words. The supplied vocabulary has no numeral labels.
When the model is unsure, try the sign again or type. Switching to Shortcuts
discards the ASL draft and re-enables the existing automatic gesture macros.

Suggestions work without an active call. To send, connect to the repository's
Python worker in agent/agent.py (dispatch name unmute-agent). A separate
mazed-demo worker will not handle these packets. Follow the main README for
agent setup. The patch does not change credentials, dial a phone, or add
speech recognition. Keep real environment files out of version control.

## What goes over the network

The ASL workers process camera frames locally. LiveKit camera sharing is a
separate control. **Send to agent** publishes the reviewed text using the
existing LiveKit whisper path on unmute.control. The existing channel sends
data to room participants. A successful send means the SDK published it, not
that a human heard it. The Python agent may rephrase the message or take an
action. Use a test room with mock tools. For a literal interpreter, use a
dedicated relay with no action tools and a separate explicit booking flow.

## Test and deployment

Run the setup script before building on each machine or CI runner. It checks
out a pinned GestureSign revision under node_modules/.cache, uses its npm lock
and verified media assets, and builds same-origin workers under public/asl.
That directory is generated and Git-ignored. Serve the app at the origin root
on localhost or HTTPS. Use regular Next.js Webpack mode as in this repo.

```sh
pnpm build
node scripts/check-asl.mjs
```

The smoke test requires Google Chrome. It initializes both real workers on
synthetic video, then substitutes recorded landmarks at the tracker boundary
to test segmentation, ONNX inference, candidate selection, editing and the
disconnected send guard. It does not evaluate real signing or place a call.
Test with an ASL signer before the demo. This model cannot translate a
continuous ASL conversation into grammatical English.

## Credits

- [GestureSign by Shashank Yadav](https://github.com/shashank11yadav/GestureSign/tree/1491e0f974f99c00c9d0ccb6310de87f4ac14caf)
  supplies the MIT-licensed pipeline, ONNX model and label metadata. Its
  license is copied alongside the generated files.
- Training and replay landmarks come from [Google Isolated Sign Language Recognition](https://www.kaggle.com/competitions/asl-signs),
  credited by GestureSign under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  The smoke test replays the upstream hello landmark sequence.
- [MediaPipe](https://github.com/google-ai-edge/mediapipe) provides landmarks.
  [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) runs inference.
