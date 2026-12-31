/**
 * I-292 on by default: how she stands together with everything else that owns her body in the companion window, on the real frame loop
 * (scripts/dev/i292-standing/loop.ts). Whoever takes her body gets it within a moment, her feet stay, nothing jumps when they start or
 * end; what only plays on top leaves her standing. Then: the switch turned while she stands, her tendencies at their ends, models with
 * bones missing. The limit of a frame's unexpected step is R29's, as in tests/stance-frames.test.ts.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { setStanceOn } from '../shared/behaviors/stance';
import { CHARACTERS, CHAT, STAND_SCENES } from '../scripts/dev/i292-standing/cases';
import type { StandFrame, StandScript } from '../scripts/dev/i292-standing/loop';
import type { GeneEdit } from './helpers/unbound-gene';
import { ankles, at, noJump, run } from './helpers/stance-run';

const DEG = 180 / Math.PI, FROM = 5, TO = 9;
afterEach(() => setStanceOn(null));
const during = (t: number) => t >= FROM && t < TO;
const quiet: StandScript = { ...STAND_SCENES.quiet, seconds: 14 };

/** Who takes her body in the small window, as the stage hands it in (window-stage.ts tick): each of them holds her from FROM to TO. A hand on her is not one of them (tests/stance-hand.test.ts). */
const OWNERS: Record<string, Partial<StandScript>> = {
  'a pull': { pulled: [[FROM, TO]] },
  'a held hand, a snack or a game': { handHeld: [[FROM, TO]] },
  'a dance to the music': { extra: t => ({ music: { beat: null, dancing: during(t) } }) },
  'the camera being set': { extra: t => ({ adjusting: during(t) }) },
  'the developer\'s stand still': { extra: t => ({ still: Math.max(0, Math.min(1, (t - FROM) / 0.6, (TO - t) / 0.6)) }) },
};
for (const [who, script] of Object.entries(OWNERS)) test(`${who} takes her body and gives it back: no jump, her feet stay`, async () => {
  for (const [model, fps] of [['gene', 60], ['gene', 30], ['one', 30]] as const) {
    const on = await run(model, fps, { ...quiet, ...script }, true), off = await run(model, fps, { ...quiet, ...script }, false);
    noJump(on, off, fps, `${who}, ${model}`);
    assert.ok(Math.abs(at(on, FROM - 0.1).pelvisTilt) > 3, 'she stood on one leg');
    assert.ok(Math.abs(at(on, FROM + 1.5).pelvisTilt) < 1.6, `level hips while it lasts: ${at(on, FROM + 1.5).pelvisTilt}`);
    assert.ok(Math.abs(at(on, 13.5).pelvisTilt) > 3, 'and back on one leg after it');
    ankles(at(on, TO - 0.1)).forEach((v, k) => assert.ok(Math.abs(v - ankles(at(on, FROM - 0.1))[k]) < 1, 'her feet stayed'));
  }
});

test('what plays on top of her (a wave, crossed arms: her own motions; her hand at her cheek) leaves her standing, and nothing jumps', async () => {
  for (const [what, script] of [['her own motion', { performing: [[FROM, TO]] }], ['her hand at her cheek', { beats: [{ at: FROM, word: 'hand-cheek' }] }]] as const) for (const [model, fps] of [['gene', 60], ['gene', 30], ['mumi', 30]] as const) {
    const on = await run(model, fps, { ...quiet, ...script }, true), off = await run(model, fps, { ...quiet, ...script }, false);
    noJump(on, off, fps, `${what}, ${model}`);
    assert.ok(on.filter(f => f.t > 2 && f.t < TO).every(f => Math.abs(f.pelvisTilt) > 3 && f.why!.why === 'start'), 'she keeps standing as she stood');
  }
});

test('she falls asleep and wakes up: the sleeping body is what it is without her stance, and she stands her way again after it', async () => {
  const sleep: StandScript = { ...quiet, seconds: 44, fatigue: t => t < 5 ? 'awake' : t < 8 ? 'drowsy' : t < 19 ? 'falling-asleep' : t < 27 ? 'asleep' : 'awake' };
  const on = await run('gene', 30, sleep, true), off = await run('gene', 30, sleep, false);
  noJump(on, off, 30, 'sleep');
  const a = at(on, 26), b = at(off, 26); // asleep, everything settled
  assert.ok(Math.max(...a.turns.map((q, i) => q.angleTo(b.turns[i]) * DEG)) < 3, 'asleep she lies as she did');
  assert.ok(Math.abs(at(on, 43.5).pelvisTilt) > 3);
});

test('a character without the sleeping poses dozes on her feet: she does not change legs in her sleep', async () => {
  const on = await run('gene', 30, { ...quiet, seconds: 110, noSleepPose: true, fatigue: t => t < 5 ? 'awake' : t < 12 ? 'falling-asleep' : t < 90 ? 'asleep' : 'awake' }, true);
  const asleep = on.filter(f => f.t > 14 && f.t < 90);
  assert.ok(asleep.every(f => f.why!.why === 'start'), 'nothing new starts while she sleeps');
  assert.ok(on.some(f => f.t > 90 && f.why!.why === 'tired'), 'and awake again she is tired of that leg');
});

test('another character on the same body: she takes over her own way of standing without a jump', async () => {
  const who = (t: number) => t < 7 ? { characterId: 'a', dispositions: CHARACTERS.lively.dispositions } : { characterId: 'b', dispositions: CHARACTERS.reserved.dispositions };
  for (const fps of [60, 30]) {
    const on = await run('gene', fps, { ...quiet, seconds: 16, who }, true), off = await run('gene', fps, { ...quiet, seconds: 16, who }, false);
    noJump(on, off, fps, 'character switch');
    assert.ok(Math.abs(at(on, 15.5).pelvisTilt) < Math.abs(at(on, 6.9).pelvisTilt) - 1, 'the reserved one shifts less');
  }
});

test('switched off while she stands her way: at once, gliding, her feet step home; on again: the same', async () => {
  const OFF = 5, ON = 12;
  for (const [model, fps] of [['gene', 60], ['gene', 30], ['mumi', 60], ['mumi', 30], ['one', 30]] as const) {
    const on = await run(model, fps, { ...quiet, seconds: 20, before: t => setStanceOn(t < OFF || t >= ON) }, true), off = await run(model, fps, { ...quiet, seconds: 20 }, false);
    noJump(on, off, fps, `the switch, ${model}`);
    assert.ok(Math.abs(at(on, OFF - 0.1).pelvisTilt) > 3 && Math.abs(at(on, OFF + 1.5).pelvisTilt) < 1.6, 'no restart: level hips a moment later');
    ankles(at(on, ON - 0.1)).forEach((v, k) => assert.ok(Math.abs(v - ankles(at(off, ON - 0.1))[k]) < 20, 'her feet are under her again'));
    // Every feature that her stance held back is the old one's again: her hips move as they did.
    assert.ok(Math.abs(at(on, ON - 0.1).pelvisTilt - at(off, ON - 0.1).pelvisTilt) < 0.7);
    assert.ok(Math.abs(at(on, 19.9).pelvisTilt) > 3);
  }
});

test('her tendencies at their ends, in the best and the worst mood: still a person standing', async () => {
  const mood = { calm: { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.2, B: 10, M: 10 }, worst: { D: 0, O: 0, E: 0, N: 0, C: 100, A: 0.5, B: 0, M: 100 }, best: { D: 100, O: 100, E: 100, N: 100, C: 0, A: 0, B: 100, M: 0 } };
  const ends = [[0, 0, 0, 0], [100, 100, 100, 100], [0, 100, 100, 0], [100, 0, 0, 100]] as const;
  for (const [shy, clingy, lively, restrained] of ends) for (const [name, values] of Object.entries(mood)) {
    const what = `shy ${shy} clingy ${clingy} lively ${lively} restrained ${restrained}, ${name}`;
    const f = (await run('gene', 30, { ...CHAT, mood: () => ({ primary: 'calm', values }) }, true, { dispositions: { shy, clingy, lively, restrained, volatile: lively, soothable: 50 } })).filter(x => x.t > 2.5);
    const most = (get: (x: StandFrame) => number) => Math.max(...f.map(x => Math.abs(get(x))));
    assert.ok(most(x => x.hipX / ((x.feet[0] - x.feet[3]) / 2)) < 1.15, `${what}: her hips never pass the ankle that carries her`);
    assert.ok(most(x => x.pelvisTilt) < 12 && most(x => x.shoulderTilt) < 12, `${what}: hips ${most(x => x.pelvisTilt)}, shoulders ${most(x => x.shoulderTilt)}`);
    assert.ok(most(x => x.lean) < 12 && most(x => x.headTilt) < 22 && most(x => x.headPitch) < 20, `${what}: lean ${most(x => x.lean)}, head ${most(x => x.headTilt)} ${most(x => x.headPitch)}`);
    assert.ok(most(x => x.chestYaw) < 32, `${what}: turned ${most(x => x.chestYaw)}° away`);
    assert.ok(Math.min(...f.map(x => x.feet[0] - x.feet[3])) > 60, `${what}: her feet never cross`);
  }
});

/** The public Gene with bones taken out of reach (renamed in memory): a stand-in for models that lack them. `ik` false: and nothing of the model's own holds her feet either. */
const without = (which: RegExp, ik: boolean): GeneEdit => data => { let n = 0; for (const b of data.bones as { name: string; ik?: unknown }[]) { if (which.test(b.name)) b.name = `gone${n++}`; if (!ik) delete b.ik; } assert.ok(n > 0, String(which)); };
// ui-zh-ok: MMD bone names inside the model file, not interface text
for (const [what, bones, stands] of [['no toe bones', /つま先|足先/, true], ['no shoulder bones', /^[左右]肩$/, true], ['no upper chest bone', /^上半身2$/, true], ['no centre bone', /^センター$/, true],
  ['one knee missing', /^左ひざ$/, false], ['one ankle missing', /^右足首$/, false], ['one leg without its IK', /^左足ＩＫ$/, false]] as const) test(`a model with ${what}: no jump, her feet on the floor`, async () => {
  const edit = without(bones, stands), script = { ...CHAT, seconds: 34 }, on = await run('gene', 30, script, true, { edit }), off = await run('gene', 30, script, false, { edit });
  noJump(on, off, 30, what);
  assert.ok(on.every(f => Number.isFinite(f.headTilt) && f.turns.every(q => Number.isFinite(q.x + q.y + q.z + q.w))));
  const tilt = Math.max(...on.map(f => Math.abs(f.pelvisTilt)));
  if (stands) assert.ok(tilt > 4, 'she stands on one leg');
  else { // nobody can hold her feet on the floor: her hips stay, so her feet do not slide; her upper body still answers
    const slide = (f: StandFrame[]) => { const xs = [0, 1].flatMap(s => f.map(x => Math.hypot(x.feet[s * 3] - f[0].feet[s * 3], x.feet[s * 3 + 2] - f[0].feet[s * 3 + 2]))).filter(Number.isFinite); return Math.max(...xs); };
    assert.ok(slide(on) <= slide(off) + 2, `her feet slid ${slide(on)} mm (${slide(off)} without her stance)`);
    const lean = (f: StandFrame[]) => Math.max(...f.map(x => x.lean)) - Math.min(...f.map(x => x.lean));
    assert.ok(lean(on) > lean(off) + 1.5, `she leans as she thinks and speaks: ${lean(on)} ${lean(off)}`);
  }
  // Her head has no curve to give back where her spine draws none: it tilts no more than on the whole model.
  assert.ok(Math.max(...on.map(f => Math.abs(f.headTilt))) < 20);
});
