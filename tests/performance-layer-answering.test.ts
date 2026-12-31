/**
 * 表演层 (I-290) while she answers (Codex X-1133/X-1136, docs/claude/2026-12-14-performance-layer-step1.md「回答时的分工」): the graded listening's
 * `answering` phase keeps her hands still (idle clock rate 0) and a small lean, and the performance layer used to yield for the whole sentence
 * (weight 0 on 999/999 speaking frames: no sentence rhythm, no chest lift at the onset). One rule: the layer yields the channels listening
 * holds (her hips' own shift) and keeps its speech parts. Real listening (the user talking), a pull and a picked motion still yield everything.
 * At 60 and 30 fps on the real Gene frame loop (tests/helpers/window-listen-run.ts). LISTEN_REPORT=1 prints the numbers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { listenRun, type ListenRunFrame, type ListenScript } from './helpers/window-listen-run';
import { setPerformanceOn } from '../shared/behaviors/performance';
import { WindowPerformance } from '../src/unbound/window-mode/window-performance';
import type { WindowFaceFrame } from '../src/unbound/window-mode/window-face';

const REPORT = process.env.LISTEN_REPORT === '1', DEG = 180 / Math.PI;
const report = (line: string) => { if (REPORT) console.log(line); };
const run = async (fps: number, layer: boolean, script: Partial<ListenScript>) => {
  setPerformanceOn(layer);
  try { return await listenRun(fps, 6, { listening: true, ...script }); } finally { setPerformanceOn(null); }
};
const within = (frames: readonly ListenRunFrame[], a: number, b: number) => frames.filter(f => f.t >= a && f.t < b);
const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

// She is told (voice-turn), her reply opens at 1.8 and her voice sounds to 4.4; a wave of hers is held through it.
const answer: Partial<ListenScript> = { action: { at: 0.3, id: 'goodbye-wave' }, cues: [{ at: 1, cue: 'voice-turn' }, { at: 1.8, cue: 'reply-start' }, { at: 4.4, cue: 'reply-done' }],
  answering: [[1.8, 4.4]], voice: 'steady' };

for (const fps of [60, 30]) {
  test(`${fps} fps: while she answers the layer is on (sentence rhythm, chest lift) and listening keeps her hands still and her lean`, { timeout: 300_000 }, async () => {
    const on = await run(fps, true, answer), off = await run(fps, false, answer);
    const speaking = within(on, 2.4, 4.3), offSpeaking = within(off, 2.4, 4.3);
    assert.ok(speaking.every(f => f.listen.phase === 'answering'), 'she is in the answering phase through the sentence');
    // Listening's own: the hands stop, the lean stays.
    assert.ok(speaking.every(f => f.listen.rate === 0), 'her hands are held (idle clock rate 0)');
    assert.ok(speaking.slice(1).every(f => f.listen.body > 0.99), 'the lean is kept');
    const held = within(on, 2.4, 4.3), drift = Math.max(...held.map(f => f.wrist.distanceTo(held[0].wrist)));
    const offHeld = within(off, 2.4, 4.3), offDrift = Math.max(...offHeld.map(f => f.wrist.distanceTo(offHeld[0].wrist)));
    assert.ok(drift <= offDrift + 1.5, `her hands stay as still as without the layer (${drift.toFixed(2)} mm vs ${offDrift.toFixed(2)} mm)`);
    // The layer's: on through the sentence, with its chest lift at the onset.
    const weight = mean(speaking.map(f => f.layer)), lift = Math.max(...speaking.map((f, i) => Math.abs(f.torsoPitch - offSpeaking[i].torsoPitch))) * DEG;
    report(`${fps} fps answer: layer weight while speaking ${weight.toFixed(3)} (min ${Math.min(...speaking.map(f => f.layer)).toFixed(3)}), onset chest lift ${lift.toFixed(2)}°, wrist drift ${drift.toFixed(2)} mm (layer off ${offDrift.toFixed(2)} mm)`);
    assert.ok(Math.min(...speaking.slice(Math.round(0.5 * fps)).map(f => f.layer)) > 0.9, `the layer is on while she speaks (${weight.toFixed(3)})`);
    assert.ok(lift > 0.5, `the onset chest lift happens (${lift.toFixed(2)}°)`);
    assert.ok(on.every(f => Number.isFinite(f.torsoPitch)));
  });

  test(`${fps} fps: while the user is talking (no answer yet), a pull or a game the layer still yields everything`, { timeout: 300_000 }, async () => {
    const hear = await run(fps, true, { cues: [{ at: 1, cue: 'voice-turn' }] });
    const listened = within(hear, 2.0, 5.5);
    report(`${fps} fps listening: layer weight ${Math.max(...listened.map(f => f.layer)).toFixed(3)}`);
    assert.ok(listened.every(f => f.listen.phase !== 'answering'));
    assert.ok(Math.max(...listened.map(f => f.layer)) < 0.01, 'the user talking: the layer is off');
    const pulled = await run(fps, true, { ...answer, blockedFrom: 2.4, pullReachesLayer: true });
    assert.ok(within(pulled, 3.2, 4.3).every(f => f.layer < 0.01), 'a pull: the layer is off even while she speaks');
    const game = await run(fps, true, { ...answer, games: { at: 2.4, kind: 'hold' } });
    assert.ok(within(game, 3.2, 4.3).every(f => f.layer < 0.01), 'her reach to hold your hand (a game): the layer is off even while she speaks');
  });
}

test('while listening holds her hands (answering) the layer starts no weight shift of her hips; without that hold it does', () => {
  const lateral = (listenHold: boolean) => {
    const wp = new WindowPerformance(), face = { head: { pitch: 0, yaw: 0, roll: 0 }, torso: { pitch: 0, yaw: 0, roll: 0 }, pelvis: { lateral: 0, forward: 0, vertical: 0 } } as unknown as WindowFaceFrame;
    let top = 0;
    for (let i = 0; i < 60 * 12; i++) top = Math.max(top, Math.abs(wp.frame(1 / 60, face, { view: null, speaking: true, owned: false, ownLife: null, heightM: 1.6, clip: false, dancing: false, listenHold }).face.pelvis?.lateral ?? 0));
    return top;
  };
  assert.ok(lateral(false) > 0.001, 'her hips do shift in twelve seconds of speech');
  assert.equal(lateral(true), 0, 'held: no shift');
});

// Every owner that holds her body still holds the layer while she answers (window-liveliness.ts `owned`; only listening's own hold is dropped there).
// DeepSeek c590: dance, an offer (give) and a picked head motion were not tested here, so dropping any of them from `owned` passed.
for (const fps of [60, 30]) {
  test(`${fps} fps: while she answers, a dance, an offer or a picked head motion still holds the layer off`, { timeout: 300_000 }, async () => {
    const plain = await run(fps, true, answer);
    assert.ok(Math.min(...within(plain, 3.2, 4.3).map(f => f.layer)) > 0.9, 'without an owner the layer is on while she answers');
    const owners: Record<string, Partial<ListenScript>> = {
      give: { games: { at: 2.4, kind: 'give' } },
      dance: { music: 2.2 },
      'picked head motion': { headPickedFrom: 2.4 },
    };
    for (const [name, extra] of Object.entries(owners)) {
      const frames = await run(fps, true, { ...answer, ...extra });
      report(`${fps} fps answer + ${name}: layer weight max ${Math.max(...within(frames, 3.2, 4.3).map(f => f.layer)).toFixed(3)}`);
      assert.ok(within(frames, 3.2, 4.3).every(f => f.layer < 0.01), `${name}: the layer is off even while she speaks`);
    }
  });
}
