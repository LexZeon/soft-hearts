// Finger ownership round 4 (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1955): the thumb rule of this round (one off-chain rule
// for every thumb lookup; a thumb whose numbering is shifted and cannot be ordered is reported, not bound by name) is for models users bring.
// None of the three bundled models has a lone thumb joint on its wrist (Gene and Mumi: 0-1-2 on both hands; One, VRM 1.0: its three joints to
// 0-1-2), so their frames must not change by a single bit. Her greeting (hello-wave) in the small window's frame loop, 30 fps, 102 frames, every
// bone's local rotation: the digests were recorded on main before this round (d205f1741) and match after it.
// 2026-12-22 (docs/claude/2026-12-22-hand-in-hem.md): recorded again; her clasped hands no longer drift apart under the idle, so her upper arms,
// elbows and wrists differ by that (no finger is written there); with src/unbound/joined-hands.ts off the digests from before still match.
// If you change the wave clip or the engine on purpose, check the thumbs by eye first, then record the new digests (FINGER4_REPORT=1 prints them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { turnHandsRun } from './helpers/turn-hands-run';

const BEFORE = {
  Gene: '358b5a15d4f2805020f789d66ce48f74772569bedd2a3cb6e062b0b4a6b9beb0',
  Mumi: '2e4f500d7985980c290fe7ffbfc1682b60f06783f8db7944329a703240a11556',
  One: 'f937f4724a013c6ae613610209b83b09526f9827413a14db5cad1042f28b753d',
} as const;

test('T-1955: her greeting on the three bundled models (thumbs 0-1-2) plays bit for bit as before the thumb rule', async () => {
  for (const model of ['Gene', 'Mumi', 'One'] as const) {
    const r = await turnHandsRun({ model, fps: 30, beat: null, waveAt: 0, gate: false, seconds: 3.4 });
    const digest = createHash('sha256').update(Buffer.from(new Float64Array(r.frames.flatMap(x => x.pose)).buffer)).digest('hex');
    if (process.env.FINGER4_REPORT === '1') console.log(`  ${model}: ${r.frames.length} frames, ${digest}`);
    assert.equal(r.frames.length, 102);
    assert.equal(digest, BEFORE[model], model);
  }
});
