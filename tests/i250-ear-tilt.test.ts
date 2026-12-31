/**
 * I-250 step 1 「在听的样子」 (src/unbound/window-mode/window-ear-tilt.ts, docs/claude/2026-12-23-call-overhaul.md): she falls silent for you in a call and her
 * head tilts a little. In the real frame loop of the window stage (tests/helpers/window-listen-run.ts) on the three bundled bodies, at 60 and
 * 30 fps: it can be seen, it goes back, no handoff is a jump, and without the cue every frame is the same. EAR_REPORT=1 prints the numbers.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { listenRun, type ListenModel, type ListenRunFrame, type ListenScript } from './helpers/window-listen-run';
import { TRACKED_BONES, surprises, type ShownFrame } from './helpers/frame-stats';
import { EarTilt, earTilt } from '../src/unbound/window-mode/window-ear-tilt';
import { isEarCue } from '../shared/voice';
import { CALL_LISTEN_KNOBS } from '../shared/behaviors/call-listen/knobs';

const K = CALL_LISTEN_KNOBS.ear, DEG = 180 / Math.PI, HEAD = TRACKED_BONES.indexOf('頭' as never), FLOOR: Record<number, number> = { 60: 0.15, 30: 0.6 };
const surprise = (frames: readonly ListenRunFrame[]) => Math.max(...surprises(frames.map(f => ({ t: f.t, world: f.turns }) as unknown as ShownFrame)).map(bone => Math.max(...bone)));
const call = (extra: Partial<ListenScript>): ListenScript => ({ listening: true, voice: 'steady', ...extra });

for (const model of ['gene', 'mumi', 'one'] as const satisfies readonly ListenModel[]) for (const fps of [60, 30]) {
  test(`${model} ${fps} fps: her head tilts as she falls silent and goes back as she goes on; again in the middle of going back; no jump`, { timeout: 300_000 }, async () => {
    // "嗯" (0.9 s of quiet); a second one that comes 0.2 s after she went on; then a stop, your sentence, and your words reaching her.
    const ear: ListenScript['ear'] = [{ at: 3, cue: 'hold' }, { at: 3.9, cue: 'go-on' }, { at: 4.1, cue: 'hold' }, { at: 4.9, cue: 'go-on' }, { at: 6.5, cue: 'hold' }, { at: 6.9, cue: 'stopped' }];
    const script = { model, cues: [{ at: 0.4, cue: 'voice-turn' as const }, { at: 0.5, cue: 'reply-start' as const }, { at: 8.4, cue: 'voice-turn' as const }], answering: [[0.5, 6.5], [9, 10.5]] as [number, number][] };
    const without = await listenRun(fps, 10.5, call(script)), on = await listenRun(fps, 10.5, call({ ...script, ear }));
    const apart = (t: number) => { const i = on.findIndex(f => f.t >= t); return on[i].turns[HEAD].angleTo(without[i].turns[HEAD]) * DEG; };
    const s = surprise(on), base = surprise(without);
    if (process.env.EAR_REPORT) console.log(`${model} ${fps} fps: tilt ${apart(3.85).toFixed(1)}° at the hum, back ${apart(6.4).toFixed(1)}°, ${apart(8.3).toFixed(1)}° while you speak on; unexpected step ${s.toFixed(3)}° (without ${base.toFixed(3)}°)`);
    assert.ok(apart(3.85) > 3 && apart(3.85) < 12, `seen: ${apart(3.85)}`);
    assert.ok(apart(6.4) < 0.6, `back: ${apart(6.4)}`);
    assert.ok(apart(8.3) > 3, `she stays with you to the end of your sentence: ${apart(8.3)}`);
    assert.ok(on.filter(f => f.t > 7 && f.t < 8.4).every(f => f.listen.body === 1 && f.listen.eyes === 1), 'and does not lean back to her own things meanwhile');
    assert.ok(s <= Math.max(1.25 * base, FLOOR[fps]), `unexpected step ${s} vs ${base}`);
  });
}

test('without a cue nothing is laid over her, and only the three words are cues', () => {
  const ear = new EarTilt();
  for (let i = 0; i < 60; i++) assert.equal(ear.frame(1 / 60, null, false), null);
  ear.cue('stopped'); assert.equal(ear.on, false, 'stopped with nothing held: she was stopped another way');
  for (const value of ['hold', 'go-on', 'stopped']) assert.ok(isEarCue(value));
  for (const value of ['typing', '', null, 1]) assert.ok(!isEarCue(value));
});

test('another owner of her body lets it go soon, and it never stays for good', () => {
  const run = (ear: EarTilt, s: number, blocked = false) => { let last: ReturnType<EarTilt['frame']> = null; for (let i = 0; i < s * 60; i++) last = ear.frame(1 / 60, null, blocked); return last?.head ?? 0; };
  const pulled = new EarTilt(); pulled.cue('hold'); assert.ok(Math.abs(run(pulled, 1)) > 0.08); assert.equal(run(pulled, K.quickS + 0.05, true), 0); assert.equal(pulled.on, false);
  const lost = new EarTilt(); lost.cue('hold'); lost.cue('stopped'); assert.ok(run(lost, 5) > 0); assert.equal(run(lost, K.capS), 0, 'words that never came');
});

const view = (over: Record<string, number>, baseline: Record<string, number> = {}, more: object = {}) => { const usual = { D: 50, O: 50, E: 50, N: 50, C: 50, ...baseline };
  return { snapshot: { values: { ...usual, ...over }, boredom: 0, longing: 0 }, parameters: { baseline: usual, evidence: { level: 1 } }, fatigue: { A: 0.2, sleeping: false }, expressions: true, ...more } as Parameters<typeof earTilt>[0] & object; };
test('mood: at her baseline the knob; close more, tense less, sleepy slower, hurt hardly; two characters differ; 自动表现 off: none', () => {
  const plain = earTilt(view({}));
  assert.deepEqual(plain, { rad: K.headRad, inS: K.inS }); assert.deepEqual(earTilt(null), plain);
  assert.ok(earTilt(view({ O: 80 })).rad > plain.rad * 1.15); assert.ok(earTilt(view({ C: 85 })).rad < plain.rad * 0.75);
  assert.ok(earTilt(view({}, {}, { fatigue: { A: 0.8, sleeping: false } })).inS > plain.inS * 1.4);
  assert.ok(earTilt(view({}, { O: 80 })).rad > earTilt(view({}, { O: 25 })).rad * 1.3, 'two characters at rest');
  const hurt = view({}); (hurt as unknown as { snapshot: { hurt?: object } }).snapshot.hurt = { depth: 1 };
  assert.ok(earTilt(hurt).rad < plain.rad * 0.3); assert.equal(earTilt(view({}, {}, { expressions: false })).rad, 0);
});
