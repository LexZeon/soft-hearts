/**
 * T-790 分级倾听, on by default since 2026-12-14 (docs/claude/2026-12-13-t790-graded-listening.md): every other owner of her body still
 * wins cleanly. Codex's boundary: what listening holds is her action's clock, not her hand in the world, so while she carries something
 * (an offer: the snack in her hand) or reaches for your hand (to hold it; the high five and the pinky take the same path) the clock is
 * never held. In the real window frame loop (tests/helpers/window-listen-run.ts, the games run as the stage runs them) on the three
 * bundled bodies (the public Gene, Mumi through the motion retarget, One as a VRM) at 60 and 30 fps:
 *  - she is listening (her stand's clock held) when the offer or the reach begins: the clock is back to exactly 1 within the quick release
 *    and stays 1 while the games hold her arm; your words meanwhile start nothing (no new glance, no stop; her eyes ease back in glance.outS);
 *  - the games' own arm (its weight per side, their own clock) is the same frame for frame with and without listening;
 *  - no jump: the unexpected step (R29) stays within 1.25× of the same run without listening (floors 0.15° at 60 fps, 0.6° at 30 fps).
 * The pure rule (each owner in listenBlocked) is in tests/graded-listening.test.ts; the pull, a cancel and hiding in the frames test.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { listenRun, type ListenModel, type ListenRunFrame, type ListenScript } from './helpers/window-listen-run';
import { surprises, type ShownFrame } from './helpers/frame-stats';
import { GRADED_LISTENING_KNOBS as K } from '../shared/behaviors/graded-listening/knobs';

const REPORT = process.env.LISTEN_REPORT === '1';
const FLOOR: Record<number, number> = { 60: 0.15, 30: 0.6 };
const surprise = (frames: readonly ListenRunFrame[]) => {
  let top = 0;
  surprises(frames.map(f => ({ t: f.t, world: f.turns }) as unknown as ShownFrame)).forEach(bone => bone.forEach(v => { top = Math.max(top, v); }));
  return top;
};
const START = 2;

for (const model of ['gene', 'mumi', 'one'] as ListenModel[]) for (const fps of [60, 30]) {
  test(`${model}, ${fps} fps: an offer and her reach for your hand while she listens: the clock is never held while her arm is theirs`, { timeout: 300_000 }, async () => {
    for (const kind of ['give', 'hold'] as const) {
      const script: Partial<ListenScript> = { model, games: { at: START, kind },
        cues: [{ at: 1, cue: 'voice-turn' }, { at: START + 0.8, cue: 'voice-turn' }, { at: START + 1.2, cue: 'sent' }, { at: START + 1.4, cue: 'typing' }] };
      const without = await listenRun(fps, 5, { listening: null, ...script }), on = await listenRun(fps, 5, { listening: true, ...script });
      assert.ok(on.filter(f => f.t >= 1.6 && f.t < START).every(f => f.listen.rate === 0), `${kind}: she was listening, her stand's clock held`);
      const busy = on.filter(f => f.t > START + K.limits.quickReleaseS + 1 / fps && f.armsBusy);
      assert.ok(busy.length > fps, `${kind}: her arm is theirs`);
      assert.ok(busy.every(f => f.listen.rate === 1 && f.listen.level === 0), `${kind}: the clock is 1 and your words start nothing while her arm is theirs`);
      for (let i = 1; i < busy.length; i++) assert.ok(busy[i].listen.eyes <= busy[i - 1].listen.eyes, `${kind}: her eyes only go (no new glance) at ${busy[i].t.toFixed(3)} s`);
      assert.ok(busy.filter(f => f.t > START + Math.max(K.glance.outS, K.limits.quickReleaseS) + 1 / fps).every(f => f.listen.eyes === 0), `${kind}: and are back with what she does`);
      on.forEach((f, i) => {
        for (const side of ['left', 'right'] as const) assert.ok(Math.abs(f.armWeight[side] - without[i].armWeight[side]) < 1e-9, `${kind}: their arm (${side}) on their own clock at ${f.t.toFixed(3)} s`);
      });
      assert.ok(on.some(f => f.armWeight.left + f.armWeight.right > 0.5), `${kind}: and it is out`);
      const s = surprise(on), base = surprise(without);
      if (REPORT) console.log(`${model} ${fps} fps ${kind} while listening: unexpected step ${s.toFixed(3)}° (without listening ${base.toFixed(3)}°)`);
      assert.ok(s <= Math.max(1.25 * base, FLOOR[fps]), `${kind}: ${s} vs ${base}`);
    }
  });
}
