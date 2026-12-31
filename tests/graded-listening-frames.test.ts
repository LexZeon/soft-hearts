/**
 * T-790 prototype 分级倾听 on the real Gene frame loop, in the window stage's order (tests/helpers/window-listen-run.ts), at 60 and 30 fps
 * (docs/claude/2026-12-13-t790-graded-listening.md). What must hold:
 *  - switched off it is today's stage, byte for byte, whatever cues come;
 *  - a filler never stops anything (level 1 at most, the clock stays exactly 1);
 *  - her action (a wave) and an absorbed activity (the dance) hold where they are and go on from there, not from the start;
 *  - no handoff is a jump: the unexpected step (R29, tests/helpers/frame-stats.ts surprises) stays within 1.25× of the same run without
 *    listening (floors 0.15° at 60 fps, 0.6° at 30 fps);
 *  - an interruption (a cancel, an outside owner, hidden) never leaves her frozen;
 *  - 2026-12-14 (on by default, the user's choice "先瞥你一眼，再接着做"): after her answer she picks it back up promptly, and her voice's
 *    own short gaps (streamed reading) never let her hands start and stop again.
 * The other owners (an offer, her reach) and the three bundled bodies: tests/graded-listening-owners.test.ts.
 * LISTEN_REPORT=1 prints the numbers in the record.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { listenRun, type ListenRunFrame, type ListenScript } from './helpers/window-listen-run';
import { surprises, type ShownFrame } from './helpers/frame-stats';
import { WindowListening } from '../src/unbound/window-mode/window-listening';
import { GRADED_LISTENING_KNOBS as K } from '../shared/behaviors/graded-listening/knobs';

const REPORT = process.env.LISTEN_REPORT === '1';
const DEG = 180 / Math.PI;
const FLOOR: Record<number, number> = { 60: 0.15, 30: 0.6 };
const shown = (frames: readonly ListenRunFrame[]) => frames.map(f => ({ t: f.t, world: f.turns }) as unknown as ShownFrame);
/** The largest unexpected step of any tracked bone at or after `from` (s). */
function surprise(frames: readonly ListenRunFrame[], from = 0): number {
  let top = 0;
  surprises(shown(frames)).forEach(bone => bone.forEach((v, i) => { if (frames[i + 2].t >= from) top = Math.max(top, v); }));
  return top;
}
/** How far the tracked bones turn from where they were at the span's start (°). */
function wander(frames: readonly ListenRunFrame[], from: number, to: number): number {
  const span = frames.filter(f => f.t >= from && f.t <= to);
  let top = 0;
  for (const f of span) f.turns.forEach((q, i) => { top = Math.max(top, q.angleTo(span[0].turns[i]) * DEG); });
  return top;
}
const talk = (at: number, reply: number, done: number): Partial<ListenScript> =>
  ({ cues: [{ at, cue: 'voice-turn' }, { at: reply, cue: 'reply-start' }, { at: done, cue: 'reply-done' }], answering: [[reply, done]] });
const report = (line: string) => { if (REPORT) console.log(line); };

for (const fps of [60, 30]) {
  test(`${fps} fps: switched off it is today's stage, byte for byte, whatever cues come`, { timeout: 300_000 }, async () => {
    const script: Partial<ListenScript> = { action: { at: 0.3, id: 'goodbye-wave' }, music: 0, ...talk(1, 1.6, 3), cues: [{ at: 0.5, cue: 'typing' }, { at: 1, cue: 'voice-turn' }, { at: 1.6, cue: 'reply-start' }, { at: 2, cue: 'voice-held' }, { at: 3, cue: 'reply-done' }] };
    const today = await listenRun(fps, 4, { listening: null, ...script }), off = await listenRun(fps, 4, { listening: false, ...script });
    assert.equal(off.length, today.length);
    off.forEach((f, i) => f.turns.forEach((q, b) => assert.deepEqual(q.toArray(), today[i].turns[b].toArray(), `frame ${i} bone ${b}`)));
    assert.ok(off.every(f => f.listen.level === 0 && f.listen.rate === 1));
    assert.equal(new WindowListening().enabled, true, 'on is the default (2026-12-14); off stays a real switch');
  });

  test(`${fps} fps: a filler while she dances never stops the dance (level 1, the clock exactly 1); her eyes come and go`, { timeout: 300_000 }, async () => {
    const script: Partial<ListenScript> = { music: 0, cues: [{ at: 3, cue: 'voice-held' }, { at: 3.6, cue: 'voice-held' }, { at: 4.4, cue: 'voice-possible' }] };
    const without = await listenRun(fps, 8, { listening: null, ...script }), on = await listenRun(fps, 8, { listening: true, ...script });
    assert.ok(on.some(f => f.dancing), 'she dances');
    assert.equal(Math.max(...on.map(f => f.listen.level)), 1);
    assert.ok(on.every(f => f.listen.rate === 1 && f.listen.body === 0));
    assert.ok(Math.max(...on.map(f => f.listen.eyes)) > 0.99);
    const s = surprise(on), base = surprise(without);
    report(`${fps} fps filler on the dance: unexpected step ${s.toFixed(3)}° (without listening ${base.toFixed(3)}°)`);
    assert.ok(s <= Math.max(1.25 * base, FLOOR[fps]), `${s} vs ${base}`);
  });

  test(`${fps} fps: her wave holds where it is while you talk and goes on from there after her answer; no jump at either handoff`, { timeout: 300_000 }, async () => {
    const script: Partial<ListenScript> = { action: { at: 0.3, id: 'goodbye-wave' }, ...talk(1, 1.8, 3.2) };
    const without = await listenRun(fps, 9, { listening: null, ...script }), on = await listenRun(fps, 9, { listening: true, ...script });
    const held = on.filter(f => f.listen.rate === 0);
    assert.ok(held.length > fps, 'held for more than a second');
    assert.ok(held.every(f => f.actionActive && f.actionMs === held[0].actionMs), 'her action\'s own clock stands still');
    assert.ok(held[0].actionMs > 500 && held[0].actionMs < 2000, `held mid-wave (${held[0].actionMs} ms)`);
    const resumed = on.find(f => f.t > held.at(-1)!.t + 0.5)!;
    assert.ok(resumed.actionActive && resumed.actionMs > held[0].actionMs && resumed.actionMs < held[0].actionMs + 800, 'goes on from where it stood, not from the start');
    assert.ok(on.some(f => f.listen.level === 3), 'after her answer she keeps looking (level 3) before it goes on');
    const lastActive = (frames: readonly ListenRunFrame[]) => [...frames].reverse().find(f => f.actionActive)!.t;
    const doneOn = lastActive(on), doneWithout = lastActive(without);
    // Her action's own clock lost exactly the time the listening took from it: the wave ends that much later (one frame either way).
    const lost = on.reduce((sum, f, i) => sum + (i ? (f.t - on[i - 1].t) * (1 - f.listen.rate) : 0), 0);
    assert.ok(lost > 1.5 && Math.abs(doneOn - doneWithout - lost) <= 1.5 / fps, `the wave ends later, as long later as it stood (${doneWithout.toFixed(2)} → ${doneOn.toFixed(2)} s, held ${lost.toFixed(2)} s)`);
    const going = on.find(f => f.t > 3.2 && f.listen.rate >= 0.95)!, a = 0.5;
    assert.ok(going.t - 3.2 <= K.pickUp.calmS + (K.pickUp.absorbedS - K.pickUp.calmS) * a + 0.82 * (K.resume.calmS + (K.resume.absorbedS - K.resume.calmS) * a) + 2 / fps,
      `after her answer she picks the wave back up promptly (≥ 0.95 at ${going.t.toFixed(2)} s)`);
    assert.ok(going.listen.level === 3 && going.listen.eyes === 1, 'while her eyes are still on you');
    const s = surprise(on), base = surprise(without), drift = Math.max(...held.map(f => f.wrist.distanceTo(held[0].wrist)));
    report(`${fps} fps wave: held at ${held[0].actionMs.toFixed(0)} ms for ${(held.length / fps).toFixed(2)} s; unexpected step ${s.toFixed(3)}° (without ${base.toFixed(3)}°); right wrist drift while held ${drift.toFixed(1)} mm`);
    assert.ok(s <= Math.max(1.25 * base, FLOOR[fps]), `${s} vs ${base}`);
  });

  test(`${fps} fps: the dance (absorbed) holds later and goes on more slowly from where it stood; no jump`, { timeout: 300_000 }, async () => {
    const script: Partial<ListenScript> = { music: 0, ...talk(3, 3.8, 7.2) }; // an answer long enough to see the dance stand (2026-12-14: her hands go back a beat after it)
    const without = await listenRun(fps, 10, { listening: null, ...script }), on = await listenRun(fps, 10, { listening: true, ...script });
    assert.ok(on.filter(f => f.t >= 2.5 && f.t <= 3).every(f => f.dancing), 'she is dancing when you talk');
    const level2 = on.find(f => f.listen.level === 2)!.t;
    assert.ok(level2 >= 3 + 0.8, `level 2 comes late (${level2.toFixed(2)} s): she is absorbed`);
    const held = on.filter(f => f.listen.rate === 0), a = held[0].t, b = held.at(-1)!.t;
    const heldWander = wander(on, a, b), danceWander = wander(without, a, b);
    report(`${fps} fps dance: held ${a.toFixed(2)}–${b.toFixed(2)} s; her body turns ${heldWander.toFixed(2)}° while held (dancing on: ${danceWander.toFixed(2)}°)`);
    // Half: what still turns her while held is the lean toward you (1.3°, as before). A quarter held until 2026-12-22 only because `without` counted the
    // idle twisting her clasped arms apart (21°; docs/claude/2026-12-22-hand-in-hem.md); the dance itself turns her 3.1°.
    assert.ok(heldWander < danceWander / 2, 'the dance stands still (breath, her eyes and the lean go on)');
    const back = on.findIndex(f => f.t > b && f.listen.rate === 1), going = on.find(f => f.t > 7.2 && f.listen.rate >= 0.95)!;
    assert.ok(on[back].t - b >= K.resume.absorbedS - 1.5 / fps, `eases back as gently as an absorbed one does (${(on[back].t - b).toFixed(2)} s)`);
    assert.ok(going.t - 7.2 <= K.pickUp.absorbedS + 0.82 * K.resume.absorbedS + 2 / fps, `and promptly after her answer (≥ 0.95 at ${going.t.toFixed(2)} s)`);
    assert.ok(wander(on, on[back].t, on[back].t + 1) > heldWander, 'and dances again');
    const s = surprise(on), base = surprise(without);
    report(`${fps} fps dance: unexpected step ${s.toFixed(3)}° (without listening ${base.toFixed(3)}°)`);
    assert.ok(s <= Math.max(1.25 * base, FLOOR[fps]), `${s} vs ${base}`);
  });

  test(`${fps} fps: her answer read aloud with streamed reading's short gaps: her hands wait until her voice really ends, then go back once (no start-stop)`, { timeout: 300_000 }, async () => {
    const script: Partial<ListenScript> = { action: { at: 0.3, id: 'goodbye-wave' }, cues: [{ at: 1, cue: 'voice-turn' }, { at: 1.8, cue: 'reply-start' }, { at: 2.4, cue: 'reply-done' }],
      answering: [[1.8, 4.2]], voice: 'flicker' };
    const without = await listenRun(fps, 7, { listening: null, ...script }), on = await listenRun(fps, 7, { listening: true, ...script });
    assert.ok(on.filter(f => f.t >= 2.6 && f.t < 4.2).every(f => f.listen.rate === 0), 'held through the whole reading, its gaps included');
    const rising = on.filter(f => f.t >= 4.2);
    for (let i = 1; i < rising.length; i++) assert.ok(rising[i].listen.rate >= rising[i - 1].listen.rate, `her hands go back once (${rising[i].t.toFixed(2)} s)`);
    assert.ok(rising.find(f => f.listen.rate > 0)!.t >= 4.2 + K.pickUp.calmS, 'a beat after her voice ends');
    const s = surprise(on), base = surprise(without);
    report(`${fps} fps streamed reading: unexpected step ${s.toFixed(3)}° (without listening ${base.toFixed(3)}°)`);
    assert.ok(s <= Math.max(1.25 * base, FLOOR[fps]), `${s} vs ${base}`);
  });

  test(`${fps} fps: a cancel, an outside owner (a pull) and hiding the window mid-way all let her go; she is never left frozen`, { timeout: 300_000 }, async () => {
    const wave = { action: { at: 0.3, id: 'goodbye-wave' as const } };
    for (const [name, script] of [['cancel', { ...wave, cues: [{ at: 1, cue: 'voice-turn' }, { at: 1.9, cue: 'cancel' }] }],
      ['outside owner', { ...wave, cues: [{ at: 1, cue: 'voice-turn' }], blockedFrom: 1.9 }],
      ['hidden', { ...wave, cues: [{ at: 1, cue: 'voice-turn' }], hidden: [1.9, 2.6] }]] as [string, Partial<ListenScript>][]) {
      const without = await listenRun(fps, 7, { listening: null, ...script }), on = await listenRun(fps, 7, { listening: true, ...script });
      const late = on.filter(f => f.t >= 3.2);
      assert.ok(late.every(f => f.listen.rate === 1 && f.listen.level === 0), `${name}: her own pace again`);
      const moving = on.filter(f => f.t >= 2.7 && f.actionActive);
      assert.ok(moving.length && moving.at(-1)!.actionMs > moving[0].actionMs, `${name}: her wave goes on`);
      const s = surprise(on, 1.5), base = surprise(without);
      report(`${fps} fps ${name}: unexpected step after 1.5 s ${s.toFixed(3)}° (without listening, whole run ${base.toFixed(3)}°)`);
      assert.ok(s <= Math.max(1.25 * base, FLOOR[fps]), `${name}: ${s} vs ${base}`);
    }
  });
}

// DeepSeek C-571 (2026-12-14) items 3 and 4, in the real frame loop.
for (const fps of [60, 30]) {
  test(`${fps} fps: C-571 item 4 — a reply that opens and closes between two frames (empty, instant) does not hold her hands for the 12 s wait`, { timeout: 300_000 }, async () => {
    const script: Partial<ListenScript> = { action: { at: 0.3, id: 'goodbye-wave' }, cues: [{ at: 1, cue: 'voice-turn' }, { at: 2.4, cue: 'reply-start' }, { at: 2.4, cue: 'reply-done' }] };
    const on = await listenRun(fps, 8, { listening: true, ...script });
    assert.ok(on.filter(f => f.t > 2.2 && f.t < 2.39).every(f => f.listen.rate === 0), 'she was waiting for the answer, hands held');
    const going = on.find(f => f.t > 2.4 && f.listen.rate >= 0.95)!;
    assert.ok(going && going.t - 2.4 <= K.pickUp.calmS + K.resume.calmS + 2 / fps, `her hands are back at ${going?.t.toFixed(2)} s (not at ${1 + K.limits.waitReplyS} s)`);
    assert.ok(on.filter(f => f.t > 6).every(f => f.listen.level === 0 && f.listen.rate === 1), 'and she is done listening');
  });

  test(`${fps} fps: C-571 item 3 — a cancel, and an outside owner a few frames later: her clock is exactly 1 within the quick release`, { timeout: 300_000 }, async () => {
    const script: Partial<ListenScript> = { action: { at: 0.3, id: 'goodbye-wave' }, cues: [{ at: 1, cue: 'voice-turn' }, { at: 2, cue: 'cancel' }], blockedFrom: 2.05 };
    const on = await listenRun(fps, 5, { listening: true, ...script });
    const from = on.find(f => f.t >= 2.05)!.t, back = on.find(f => f.t >= 2.05 && f.listen.rate === 1)!;
    assert.ok(back.t - from <= K.limits.quickReleaseS + 1.5 / fps, `back to 1 after ${(back.t - from).toFixed(3)} s`);
    assert.ok(on.filter(f => f.t >= back.t).every(f => f.listen.rate === 1 && f.listen.body === 0), 'and it stays');
  });
}

// DeepSeek C-578 item 3, in the real frame loop: her words are all there (reply-done at 3 s) but her voice starts 0.5 s or 2 s later (the
// voice is loading). Her wave stays held until she has spoken, then goes on a beat after her voice; no jump at either handoff.
for (const fps of [60, 30]) {
  test(`${fps} fps: C-578 item 3 — her voice 0.5 s or 2 s after her words are done: her hands wait for it, then pick up after it`, { timeout: 600_000 }, async () => {
    for (const gap of [0.5, 2]) {
      const voiceAt = 3 + gap, voiceEnd = voiceAt + 1.5;
      const script: Partial<ListenScript> = { action: { at: 0.3, id: 'goodbye-wave' }, cues: [{ at: 1, cue: 'voice-turn' }, { at: 1.8, cue: 'reply-start' }, { at: 3, cue: 'reply-done' }],
        answering: [[1.8, 3], [voiceAt, voiceEnd]], preparing: [[2.6, voiceEnd]] };
      const without = await listenRun(fps, voiceEnd + 3, { listening: null, ...script }), on = await listenRun(fps, voiceEnd + 3, { listening: true, ...script });
      const waiting = on.filter(f => f.t > 2.5 && f.t < voiceEnd);
      assert.ok(waiting.every(f => f.listen.rate === 0), `gap ${gap} s: held until her voice ends (moved at ${waiting.find(f => f.listen.rate !== 0)?.t.toFixed(3)} s)`);
      const back = on.find(f => f.t >= voiceEnd && f.listen.rate > 0)!;
      assert.ok(back.t - voiceEnd <= K.pickUp.calmS + 4 / fps, // the first frame past pickUp, and the rate leaves 0 the frame after
        `gap ${gap} s: picks up ${(back.t - voiceEnd).toFixed(3)} s after her voice`);
      const s = surprise(on, 1.5), base = surprise(without);
      report(`${fps} fps voice ${gap} s after the words: held ${waiting.length} frames; unexpected step after 1.5 s ${s.toFixed(3)}° (without listening ${base.toFixed(3)}°)`);
      assert.ok(s <= Math.max(1.25 * base, FLOOR[fps]), `gap ${gap}: ${s} vs ${base}`);
    }
  });
}
