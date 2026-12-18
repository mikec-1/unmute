# Real call options

Unmute's live path is a LiveKit room. A second browser can join that room today. Dialing a real Austrian `+43` number is the same room plus a paid SIP trunk, and carrier checks make that a post-hackathon step.

## 1. LiveKit WebRTC, two devices (works now)

No carrier. Any phone or laptop with a browser.

1. The laptop `POST /api/livekit/token` with `listenIdentity: "receptionist"` and `callKind: "live"` (plus the usual `userName`, `targetBusiness`, and `goal`). It joins as `unmute-user-*` and stays quiet. Dispatch metadata tells the worker to hear only `receptionist`.
2. Expose the Next app over HTTPS (`ngrok http 3000` or similar). `getUserMedia` needs a secure context, so a raw `http://192.168…` link will not open the mic on a phone.
3. The human opens `https://<host>/phone/<room>?caller=Mike&target=Dr.+Huber` and taps Answer. That token's identity is `receptionist`.
4. Percept-1's voice is published by the Python worker (`agent-…`), not only by a `percept-1-*` participant. The phone page plays every remote participant except `unmute-user-*`, so the laptop is inaudible on the handset and the agent is not.
5. The worker does not greet an empty room. When `receptionist` joins it publishes `{ "type": "callee_joined", "identity": "receptionist" }` on `unmute.events` (and `callee_left` when they drop), then speaks the opening line on behalf of the user.

`src/lib/useLiveKitPercept.ts` automatically sends `listenIdentity: "receptionist"` and `callKind: "live"` in Live Call mode (while isolating the callee's raw track off the laptop speakers to prevent echo). Without `listenIdentity`, the worker keeps one-laptop behavior.

## 2. LiveKit SIP outbound (same room, not same-day)

This dials a real `+43` number into the same room. The agent does not need a rewrite if the SIP participant's identity is `receptionist`.

1. Buy a number and an elastic SIP trunk on Twilio, Telnyx, or Plivo. The account has to be paid. Trial limits are below.
2. Create the LiveKit outbound trunk. `address` is the carrier, `numbers` is the caller ID you own (E.164):

   - Twilio: `<trunk>.pstn.twilio.com`
   - Telnyx: `sip.telnyx.com` (or that account's regional signaling host)
   - Plivo: `<trunk-id>.zt.plivo.com`

   ```bash
   lk sip outbound create outbound-trunk.json \
     --auth-user "$SIP_AUTH_USERNAME" \
     --auth-pass "$SIP_AUTH_PASSWORD"
   ```

3. Dispatch the agent into the room (the laptop token already does this), then create the SIP participant. Fields that matter: `sip_trunk_id`, `sip_call_to` (`+43…`), `sip_number` (your caller ID), `room_name`, `participant_identity` = `receptionist`, `wait_until_answered` = true.

   ```bash
   lk sip participant create sip-participant.json
   ```

The listen filter and the phone-page audio rule then treat the handset like the person who answered `/phone/[room]`.

Why this is not a hackathon-day feature:

- Austria local, mobile, and national numbers need a regulatory bundle before they can be purchased or used as caller ID. Twilio wants a government ID and an Austrian address (a business also needs a company-register excerpt). Telnyx wants an ID, proof of address dated within three months, and the end user physically in Austria. Review is not same-day.
- A Twilio trial cannot buy numbers that require those documents. A Telnyx trial can outbound-dial only one verified number, can order one local number in the account's own country, and cannot submit bundles.
- LiveKit SIP needs a project with the SIP admin grant, a funded trunk, and the carrier's geo and fraud permissions. A new trunk will not call arbitrary `+43` mobiles until that caller ID is verified.

## 3. Virtual audio cable (works, fragile)

Use this only to sit Percept inside a call the human already joined (Zoom, Google Meet, WhatsApp Web). It does not place a PSTN call and it does not know when someone picks up.

- macOS: BlackHole. Point the meeting speaker at BlackHole and the agent mic at BlackHole. Point Percept's playback at a second virtual device and select that as the meeting microphone. A Multi-Output device is how you still hear the meeting.
- Windows: VB-Audio Virtual Cable, same split.
- WhatsApp Web and Meet use Chrome's mic and speaker list. Zoom has its own device picker.

The usual failure is echo: Percept hears itself, AGC pumps, and there is no `callee_joined`. Fine as a backup. Not the product.

## 4. Mazed telephony

`livekit-plugins-mazed` `RealtimeModel` only publishes and subscribes room audio. The plugin sends `greet: false` and waits for `session.generate_reply()`. `participant_identity` is who it listens to. This worker has no SIP client.

Mazed's hosted agent product (their 2026 telephony notes) can provision a number, take a SIP trunk, or embed WebRTC. That canvas is a different product from the Percept-1 plugin this repo calls.

After the hackathon, put a SIP participant with identity `receptionist` in the existing room. Leave the agent as it is.

## If a judge asks

- "Can you call my phone right now?" Not as a carrier number. Yes, the browser on that phone, over HTTPS, in about a minute.
- "Why not Twilio today?" Austrian caller ID is document-gated, and a trial trunk cannot dial an arbitrary `+43`.
- "Who is Percept listening to?" In live mode, only `receptionist`. The laptop is `unmute-user-*` and is not on the phone's speaker. Percept talks as `agent-*`.
