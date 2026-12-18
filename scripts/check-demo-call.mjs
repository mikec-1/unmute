#!/usr/bin/env node
// Walks the scripted demo call end to end through /api/demo-call (needs `pnpm dev`).
const BASE = process.env.BASE_URL || "http://127.0.0.1:3000";
let failed = 0;

async function call(body) {
  const res = await fetch(`${BASE}/api/demo-call`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

function expect(label, data, stage, said) {
  const last = data.turns.at(-1)?.text ?? "";
  const ok = data.stage === stage && (!said || last.includes(said));
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label} → ${data.stage}: ${last}`);
}

const say = (text, gesture) => call({ action: "user_signal", text, gesture });

expect("dial", await call({ action: "dial", userName: "Mike" }), "confirm_name", "Am I speaking with Mike");
expect("trained Hi", await say("Hi"), "how_are_you", "How are you");
expect("stop sign", await say("Stop talking", "Closed_Fist"), "how_are_you", "Go ahead");
const nod = await say("Yes", "Head_Nod");
expect("nod to 'how are you'", nod, "offer_tuesday", "Tuesday at 3 pm");
const meant = nod.turns.find((t) => t.speaker === "agent")?.text ?? "";
if (process.env.XAI_API_KEY ? meant === "Yes" : meant !== "I'm good, thanks!") (failed++, console.log(`FAIL  nod spoken as "${meant}"`));
else console.log(`PASS  nod spoken as "${meant}"`);
expect("unclear answer", await say("Hmm"), "offer_tuesday", "yes or a no");
expect("thumbs down", await say("No, that doesn't work for me", "Thumb_Down"), "offer_thursday", "Thursday");
expect("repeat chip", await say("Could you repeat that?"), "offer_thursday", "Thursday");
const yes = await say("Yes, that sounds good", "Thumb_Up");
expect("thumbs up", yes, "details", "full name and date of birth");
if (!yes.requestedDetails?.includes("full_name")) (failed++, console.log("FAIL  details card fields missing"));
expect("name only", await say("My full name is Test Person."), "details", "date of birth");
expect("birth date", await say("My date of birth is 1 2 2000."), "anything_else", "anything else");
expect("that's all", await say("No, that's all. Thank you!"), "ended", "Thursday at 10 am");

process.exit(failed ? 1 : 0);
