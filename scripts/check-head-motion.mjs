// Self-check for src/lib/headMotion.ts. Needs Node 24 (runs TypeScript directly).
// Run: node scripts/check-head-motion.mjs
import { strict as assert } from 'node:assert';
import { detectHeadYesNo } from '../src/lib/headMotion.ts';

// 30 samples a second for 1.2 s; f(t) gives [yaw, pitch] for t in seconds.
const series = f => Array.from({length: 36}, (_, i) => { const [yaw, pitch] = f(i / 30); return {yaw, pitch, t: i * 33}; });
const base = {neutralYaw: 0.02, neutralPitch: 0.5};
const wobble = t => 0.01 * Math.sin(t * 40);

const still = series(t => [0.02 + wobble(t), 0.5 + wobble(t)]);
const tinyNod = series(t => [0.02, 0.5 + 0.04 * Math.sin(t * 2 * Math.PI * 2)]);       // barely moving
const nod = series(t => [0.02 + wobble(t), 0.5 + 0.12 * Math.sin(t * 2 * Math.PI * 2)]); // two clear nods
const oneDip = series(t => [0.02, 0.5 + 0.14 * Math.sin(Math.min(t, 0.5) * 2 * Math.PI)]);
const shake = series(t => [0.02 + 0.2 * Math.sin(t * 2 * Math.PI * 1.5), 0.5 + wobble(t)]);
const lookAside = series(t => [0.02 + 0.3 * Math.min(1, t * 2), 0.5]);                 // turn away and stay
const diagonal = series(t => [0.02 + 0.12 * Math.sin(t * 9), 0.5 + 0.1 * Math.sin(t * 9)]);

assert.equal(detectHeadYesNo(still, base), null, 'still head');
assert.equal(detectHeadYesNo(tinyNod, base), null, 'tiny nod');
assert.equal(detectHeadYesNo(nod, base), 'Head_Nod', 'clear nod');
assert.equal(detectHeadYesNo(oneDip, base), null, 'single dip');
assert.equal(detectHeadYesNo(shake, base), 'Head_Shake', 'clear shake');
assert.equal(detectHeadYesNo(shake), 'Head_Shake', 'shake without calibration');
assert.equal(detectHeadYesNo(lookAside, base), null, 'looking to one side');
const glance = series(t => [0.02 + 0.25 * Math.sin(Math.min(t, 0.6) / 0.6 * Math.PI), 0.5]);   // one look aside and back
assert.equal(detectHeadYesNo(glance), null, 'one glance without calibration is not a No');
assert.equal(detectHeadYesNo(glance, base), null, 'one glance with calibration is not a No');
assert.equal(detectHeadYesNo(diagonal, base), null, 'unclear diagonal move');
// A jittery calibration raises the bar, so the same nod no longer counts.
assert.equal(detectHeadYesNo(nod, {...base, pitchNoise: 0.04}), null, 'noisy setup needs a bigger nod');
console.log('PASS: head nod and shake.');
