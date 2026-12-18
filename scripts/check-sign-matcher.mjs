// Self-check for src/lib/signMatcher.ts. Needs Node 24 (runs TypeScript directly).
// Run: node scripts/check-sign-matcher.mjs
import { strict as assert } from 'node:assert';
import { SignCutter, frameFeatures, matchSign, signDistance, toSample, FRAME_DIM, SAMPLE_FRAMES }
  from '../src/lib/signMatcher.ts';

// A fake signer: shoulders fixed, right hand follows a path, with a little jitter.
let seed = 7;
const noise = () => { seed = (seed * 16807) % 2147483647; return (seed / 2147483647 - 0.5) * 0.004; };
const hand = (x, y, spread) => Array.from({length: 21}, (_, i) =>
  ({x: x + (i % 5) * 0.01 * spread + noise(), y: y - Math.floor(i / 5) * 0.012 * spread + noise()}));
const pose = (scale = 1, dx = 0) => { const p = []; p[11] = {x: 0.6 * scale + dx, y: 0.4 * scale}; p[12] = {x: 0.4 * scale + dx, y: 0.4 * scale}; return p; };
/** frames: how many, path: t (0..1) -> [x, y, spread], scale/dx move the signer nearer or sideways. */
const sign = (frames, path, scale = 1, dx = 0) => Array.from({length: frames}, (_, i) => {
  const [x, y, spread] = path(i / (frames - 1));
  return frameFeatures({pose: pose(scale, dx), right: hand(x * scale + dx, y * scale, spread * scale)});
});
const wave = t => [0.35 + 0.1 * Math.sin(t * 12), 0.3, 1.6];          // side to side, open hand
const salute = t => [0.42 - 0.15 * t, 0.22, 1.0];                      // straight outward, flat hand
const chest = t => [0.5, 0.5 - 0.04 * Math.sin(t * Math.PI), 1.6];     // small tap at the chest
const sample = (...args) => toSample(sign(...args).map(f => f.features));

// 1. Features: right size, and the same sign nearer and off-centre gives the same numbers.
const one = frameFeatures({pose: pose(), right: hand(0.4, 0.3, 1)});
assert.equal(one.features.length, FRAME_DIM);
assert.equal(one.active, true);
assert.equal(frameFeatures({pose: [], right: hand(0.4, 0.3, 1)}), null, 'no shoulders, no features');
assert.equal(frameFeatures({pose: pose(), right: hand(0.4, 0.95, 1)}).active, false, 'a hand in the lap is resting');
assert.equal(sample(30, wave).length, SAMPLE_FRAMES * FRAME_DIM);
assert.ok(signDistance(sample(30, wave), sample(30, wave, 1.3, -0.1)) < 0.2, 'distance and position of the signer do not matter');

// 2. Matching: fast and slow takes of a sign are closer to each other than to other signs.
const taught = {
  Hi: [sample(20, salute), sample(30, salute), sample(40, salute)],
  Goodbye: [sample(20, wave), sample(30, wave), sample(40, wave)],
  'I am good': [sample(20, chest), sample(30, chest), sample(40, chest)],
  Unfinished: [sample(30, wave)],
};
for (const [name, path] of [['Hi', salute], ['Goodbye', wave], ['I am good', chest]]) {
  for (const frames of [16, 26, 48]) {
    const found = matchSign(sample(frames, path, 1.2, 0.05), taught);
    assert.equal(found.name, name, `${name} at ${frames} frames matched ${found.name}`);
    assert.ok(found.sure, `${name} at ${frames} frames: distance ${found.distance}, next ${found.runnerUp}`);
  }
}
assert.equal(matchSign(sample(30, wave), {Unfinished: taught.Unfinished}), null, 'a phrase with one take is ignored');
assert.equal(signDistance([1, 2, 3], sample(30, wave)), Infinity, 'a damaged take never matches');

// 3. Cutting: hands up starts a sign, hands down for 350 ms ends it, blips are dropped.
const cutter = new SignCutter();
const up = frameFeatures({pose: pose(), right: hand(0.4, 0.3, 1)});
const down = frameFeatures({pose: pose(), right: hand(0.4, 0.95, 1)});
let t = 0; const events = [];
const feed = (frame, count) => { for (let i = 0; i < count; i++) { const e = cutter.push(frame, t += 33); if (e) events.push(Array.isArray(e) ? 'sample' : e); } };
feed(down, 10); feed(up, 20); feed(down, 15);   // a real sign
feed(up, 2); feed(down, 15);                    // a blip
feed(up, 200);                                  // hands never come down: dropped at 4 s, never matched
feed(down, 15); feed(up, 20); feed(down, 15);   // hands down, then a new sign works again
assert.deepEqual(events, ['start', 'sample', 'start', 'short', 'start', 'short', 'start', 'sample']);

console.log('PASS: features, matching across speed and position, sign cutting.');
