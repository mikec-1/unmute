// Self-test for POST /api/signs against a running dev server (pnpm exec next dev).
// Uses share: false, so nothing is committed or pushed. Run: node scripts/check-signs-api.mjs
import { strict as assert } from "node:assert";
import { readFile, rm } from "node:fs/promises";

const url = "http://localhost:3000/api/signs";
const post = (body) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const take = (v) => Array(24 * 90).fill(v);
const dir = new URL("../data/signs/zz-check/", import.meta.url);
try {
  assert.equal((await post({ name: "../evil", share: false, takes: { A: [take(0)] } })).status, 400, "path-like name is refused");
  assert.equal((await post({ name: "zz-check", share: false, takes: { A: [[1, 2]] } })).status, 400, "no valid takes is refused");
  assert.equal((await post({ name: "zz-check", share: false, takes: { "Zz one": [take(1), take(2), take(3)] } })).status, 200);
  // Training the same phrase again adds takes, and only the 10 newest are kept.
  const more = Array.from({ length: 9 }, (_, i) => take(10 + i));
  assert.equal((await post({ name: "zz-check", share: false, takes: { "Zz one": more, "Zz two": [take(5)], Bad: [[1]] } })).status, 200);
  const file = JSON.parse(await readFile(new URL("zz-check.json", dir), "utf8"));
  assert.deepEqual(Object.keys(file).sort(), ["Zz one", "Zz two"], "damaged take dropped");
  assert.equal(file["Zz one"].length, 10, "takes were added, capped at 10");
  assert.equal(file["Zz one"][0][0], 3, "the oldest takes fall out first");
  const all = await (await fetch(url)).json();
  assert.equal(all["Zz one"].length, 10);
  assert.ok(all.Hi.length >= 3, "the other signers still load");
  console.log("PASS: save adds takes, caps at 10, keeps other phrases, refuses bad names and bad takes.");
} finally {
  await rm(dir, { recursive: true, force: true });
}
