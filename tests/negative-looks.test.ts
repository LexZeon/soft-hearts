/**
 * 不高兴和惊讶一眼看得出 (I-314): which look her mood asks for, that it is there within a second, her own way of it, what it waits for, and what is done
 * for a model without the shapes. The body's own numbers are in negative-looks-stage.test.ts.
 */
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_CONTACT } from '../src/mood';
import { NEGATIVE_LOOK, NEGATIVE_LOOKS, negativeAsk, NegativePlay, negativeTakes, setNegativeLooksOn, SIDE_SHAPES, STARTLE, startlePose, startleWho, type MoodView } from '../shared/mood';
import { setMoodShowOn } from '../src/unbound/window-mode/window-mood-show';
import { WindowFace, type WindowFaceEnv, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import type { WindowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { crossShapes } from '../src/unbound/window-mode/window-negative-fit';
import { cardOf, HURT_MODELS, momentView, type HurtModel } from '../scripts/dev/i263-hurt/scenes';
import { sceneView } from './helpers/mood-show-scene';
import { hurtView } from './helpers/hurt-scene';
import { syntheticRig } from './helpers/window-face-fixture';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
afterEach(() => { setNegativeLooksOn(null); setMoodShowOn(null); });
const DEG = 180 / Math.PI, env: WindowFaceEnv = { shown: true, adjusting: false, voiced: false, speaking: false };
const angry = (m: HurtModel, over: object = {}) => ({ ...sceneView(cardOf(m), 'upset-plain', `n-${m}`), ...over }) as MoodView;
const sad = (m: HurtModel) => momentView(m, 'sad', true, { parameters: cardOf(m) }), hurt = (m: HurtModel) => momentView(m, 'hurt', true, { parameters: cardOf(m) });
const context = (view: MoodView, context: string) => ({ ...view, snapshot: { ...view.snapshot, context } }) as MoodView;

function player(model: HurtModel, rig: Partial<WindowFaceRig> = {}) {
  const face = new WindowFace(); setMoodShowOn(true); setNegativeLooksOn(true);
  face.attach(syntheticRig({ slots: { a: 1, smileEyes: 2, mouthSmile: 3, sad: 4, angry: 14, jitome: 5, browUp: 6, surprise: 7, blink: 8, shy: 9, mouthPucker: 10, o: 11, u: 12 }, morphNames: ['口角下げ', '∧'], ...rig }));
  face.setMood(sceneView(cardOf(model), 'calm', `n-${model}`));
  const run = (seconds: number, extra: Partial<WindowFaceEnv> = {}, each?: (f: WindowFaceFrame) => void) => { let out!: WindowFaceFrame; for (let i = 0; i < Math.max(1, Math.round(seconds * 30)); i++) { out = face.frame(1 / 30, { ...env, ...extra }); each?.(out); } return out; };
  run(1); return { face, run };
}
const mouth = (f: WindowFaceFrame) => Math.max(0, ...Object.entries(f.exprNamed).filter(([n]) => n.includes('∧')).map(([, v]) => v));
const down = (f: WindowFaceFrame) => (f.head.pitch + (f.neck?.pitch ?? 0) + f.torso.pitch) * DEG;

test('her own numbers say which one it is, her card which way; the hurt of a quiet one, and of one who will not say so, stays with the look they had', () => {
  assert.deepEqual(HURT_MODELS.map(m => { const a = negativeAsk(angry(m))!; return [m, a.kind, a.way]; }), [['gene', 'angry', 'turned'], ['one', 'angry', 'stubborn'], ['mumi', 'angry', 'quiet']]);
  assert.deepEqual(HURT_MODELS.map(m => [negativeAsk(sad(m))!.kind, negativeAsk(hurt(m))?.kind ?? null]), [['sad', 'hurt'], ['sad', null], ['sad', null]]);
  for (const m of HURT_MODELS) for (const calm of ['calm', 'happy', 'shy', 'sleepy', 'bored'] as const) assert.equal(negativeAsk(sceneView(cardOf(m), calm)), null, `${m} ${calm}: nothing of hers to show`);
  assert.deepEqual([...negativeTakes(negativeAsk(angry('one')), false), ...negativeTakes(negativeAsk(sad('one')), true), ...negativeTakes(null, false)], ['tense'], 'only her own mood\'s look is left out, and only the one taken over');
});

test('the three ways are three: no two do the same with their body, face and hands', () => {
  for (const kind of ['angry', 'sad'] as const) {
    const holds = Object.values(NEGATIVE_LOOK[kind]).map(l => JSON.stringify([l!.hold, l!.beats])); assert.equal(new Set(holds).size, 3);
  }
  assert.ok(NEGATIVE_LOOK.angry.turned!.hold.fists && NEGATIVE_LOOK.angry.stubborn!.hold.fold && NEGATIVE_LOOK.angry.quiet!.hold.fists);
});

test('the same line, other numbers: wide awake it is bigger and quicker, tired smaller with heavy lids, close to you she looks back sooner, coaxed it lets go', () => {
  const plain = negativeAsk(angry('gene'))!, base = angry('gene'), v = base.snapshot.values, at = (values: Partial<typeof v>, A?: number) => negativeAsk({ ...base, snapshot: { ...base.snapshot, values: { ...v, ...values } }, ...(A === undefined ? {} : { fatigue: { ...base.fatigue, A } }) } as MoodView)!;
  const awake = at({ N: 95 }), dull = at({ N: 45 }), close = at({ O: v.O + 25 }), tired = at({}, 0.88);
  assert.ok(awake.size > dull.size + 0.04 && awake.speed > dull.speed + 0.08, `${awake.size} ${dull.size}`);
  assert.ok(close.looks < plain.looks - 0.05); assert.ok(tired.size < plain.size - 0.15 && tired.speed < plain.speed && tired.heavy > 0.1 && plain.heavy === 0);
  // As deep as before and only the count of kind words another: a kind word also makes the hurt shallower, which hid it when this was not looked at (a mutation found that).
  const sore = hurtView({ on: true, kind: 'sad', parameters: cardOf('one') }), strength = (coaxed: number) => negativeAsk({ ...sore, snapshot: { ...sore.snapshot, hurt: { ...sore.snapshot.hurt!, coaxed } } } as MoodView)!.strength;
  assert.ok(strength(1) < 0.75 * strength(0), 'one kind word is seen on her'); assert.ok(strength(3) < strength(1) && strength(9) > 0.4 * strength(0), 'more of them more, never all of it');
});

test('it waits for you: you low, a fright, her asleep, her expressions off, the switch', () => {
  for (const m of HURT_MODELS) {
    for (const c of ['concern', 'fright']) { assert.equal(negativeAsk(context(angry(m), c)), null, `${m} ${c}: no cross face for you now`); assert.equal(negativeAsk(context(sceneView(cardOf(m), 'sad'), c)), null); }
    assert.equal(negativeAsk(angry(m, { expressions: false })), null); assert.equal(negativeAsk(angry(m, { fatigue: { ...angry(m).fatigue, sleeping: true } })), null);
  }
  for (const m of HURT_MODELS) { // you in danger: whoever she was cross with a moment ago, nothing of it is left on her, though the numbers are
    const q = player(m); q.face.setMood(angry(m)); q.run(1.2); assert.ok(q.face.held.negative.state!.now.angry > 0.7); q.face.setMood({ ...angry(m), revision: 9, worryHush: 'serious' } as MoodView); q.run(1.5); assert.ok((q.face.held.negative.state?.now.angry ?? 0) < 0.05 && (q.face.held.negative.state?.now.fists ?? 0) < 0.05, `${m}: no cross face while you are in danger`);
  }
  const p = player('one'); setNegativeLooksOn(false); p.face.setMood(angry('one')); p.run(1); assert.equal(p.face.held.negative.active, false); assert.equal(NEGATIVE_LOOKS.enabled, false, 'off as shipped');
});

test('angry within a second, on the face and in the body; sad goes down and she looks up at you once; the mood\'s own look leaves it alone', () => {
  for (const m of HURT_MODELS) {
    const p = player(m), calm = p.run(0.03); p.face.setMood(angry(m)); const one = p.run(1), at = p.face.held.negative.state!;
    assert.ok(one.expr.angry! > 0.7 && mouth(one) > 0.6, `${m}: brows ${one.expr.angry} and mouth ${mouth(one)} by one second`);
    assert.ok((one.shoulders?.up ?? 0) - (calm.shoulders?.up ?? 0) > 0.004, `${m}: her shoulders come up`); assert.ok(at.now.atUser > 0.8, 'straight at you'); assert.ok(one.hands?.left && one.hands.right, 'both hands say it too');
    p.face.setMood(sad(m)); let most = -99, least = 99, looked = 0; p.run(1.5); p.run(9, {}, f => { most = Math.max(most, down(f)); least = Math.min(least, down(f)); looked = Math.max(looked, p.face.held.negative.state!.now.atUser); });
    assert.ok(most > 14 && most <= NEGATIVE_LOOKS.furthest.down + 6, `${m}: down ${most.toFixed(0)}°, her face still there`); assert.ok(looked > 0.5 && least < most - 8, `${m}: one look up at you`);
  }
});

test('a hand on her, her words: it makes room, and comes back', () => {
  const p = player('gene'); p.face.setMood(angry('gene')); p.run(1.2); const whole = p.face.held.negative.state!.now.angry;
  p.run(1, { speaking: true }); const said = p.face.held.negative.state!.now.angry; assert.ok(said > 0.7 * whole && said < whole, 'cross words with a cross face');
  p.run(NEGATIVE_LOOKS.afterWordsS + 1); p.face.setContact({ ...EMPTY_CONTACT, contact: true, hover: 1 }); p.run(1);
  const petted = p.face.held.negative.state!.now; assert.ok(petted.angry < 0.4 * whole && petted.fists < 0.4, `under your hand ${petted.angry}`);
  p.face.setContact(EMPTY_CONTACT); p.run(3); assert.ok(p.face.held.negative.state!.now.angry > 0.9 * whole);
});

test('over, all of it is let go, to the last number', () => {
  const p = player('mumi'); p.face.setMood(angry('mumi')); p.run(4); p.face.setMood(sceneView(cardOf('mumi'), 'calm', 'n-mumi')); p.run(8); assert.equal(p.face.held.negative.active, false); assert.equal(p.face.held.negative.state, null);
});

test('held, her body goes on: beats of uneven length, never the same second twice; less motion asked, less of it', () => {
  const ask = negativeAsk(angry('one'))!, seen = (less: boolean) => { const play = new NegativePlay(7), changes: number[] = []; let yaw = 0, last = ''; for (let i = 0; i < 30 * 60; i++) { const g = play.frame(1 / 30, ask, less).goal, key = JSON.stringify(g); if (key !== last) changes.push(i / 30); last = key; yaw = Math.max(yaw, Math.abs(g.yaw)); } return { changes, yaw }; };
  const now = seen(false), gaps = now.changes.slice(3, 23).map((t, i) => +(now.changes[i + 4]! - t).toFixed(2)); assert.ok(new Set(gaps).size > 12, gaps.join(' ')); assert.ok(seen(true).yaw < 0.5 * now.yaw);
});

test('a model without the shapes: what it has stands in, and nothing is put on a shape it has not', () => {
  const sides = SIDE_SHAPES.down.flatMap(n => n.split('|')), f = { looks: 1, sad: 0, down: 0, crossEyes: 1, crossMouth: 1, sadEyes: 0, sadMouth: 0, pout: 0, puff: 0, angry: 1 }, of = (names: string[]) => crossShapes(f, { slot: () => true, named: list => list.split('|').some(n => names.includes(n)) });
  assert.ok(Object.entries(of(['∧']).named).some(([n, v]) => n.includes('∧') && v === 1) && of(['∧']).pucker === 0); const none = of([]); assert.deepEqual(none.named, {}); assert.ok(none.lids > 0 && none.pucker > 0.3, 'her lids and lips say it');
  assert.ok(SIDE_SHAPES.down.every(n => of(sides).named[n] === 1));
  const bare = player('one', { slots: {}, morphNames: [] }); bare.face.setMood(angry('one')); const f2 = bare.run(1.2); assert.ok((f2.shoulders?.up ?? 0) > 0.004 && f2.hands?.left && f2.softLids > 0.1); assert.deepEqual(Object.keys(f2.expr).filter(k => k !== 'shy' && (f2.expr as Record<string, number>)[k]! > 0), []);
});

test('startled: back and up at once, her hands with it, wide; gone within its time, never longer than her face, and her own size', () => {
  for (const m of HURT_MODELS) {
    const who = startleWho(sceneView(cardOf(m), 'calm')), at = (t: number, level = 1) => startlePose(t, level, 1, who);
    assert.ok(at(0.17).forward < -8 && at(0.17).shoulderUp > 8 && at(0.17).wide > 0.99, m); assert.ok(at(0.3).up + at(0.3).chest > 0.95); assert.ok(at(1.7).roll > 3, 'and then lets go'); for (const v of Object.values(at(STARTLE.times.over, 0))) assert.ok(Math.abs(v) < 1e-9);
    assert.ok(at(0.5, 0.05).wide < 0.12 && at(0.5, 0.05).up < 0.12, 'her face lets go: so does she');
  }
  const wake = startleWho(sceneView(cardOf('gene'), { levels: { N: 90 } })).size, tired = startleWho(sceneView(cardOf('gene'), { A: 0.9 })).size, plain = startleWho(sceneView(cardOf('gene'), 'calm')).size;
  assert.ok(wake > plain && tired < plain, `${wake} ${plain} ${tired}`);
  setNegativeLooksOn(false); const q = player('gene'); setNegativeLooksOn(false); q.face.show('surprise', { onset: 'quick', intensity: 0.85, holdS: 1.3 }); q.run(0.4); assert.equal(q.face.held.startle.active, false, 'off as shipped');
  const p = player('gene'); p.run(0.1); p.face.show('surprise', { onset: 'quick', intensity: 0.85, holdS: 1.3 }); let back = 0, hands = 0; p.run(0.6, {}, f => { back = Math.min(back, f.pelvis?.forward ?? 0); hands = Math.max(hands, f.hands?.left?.weight ?? 0); });
  assert.ok(back < -0.012 && hands > 0.8, `back ${back}, hands ${hands}`); p.run(6); assert.equal(p.face.held.startle.active, false);
  // It nearly always comes at the head of a line she says aloud: her hands come up all the same. Your hand on her, or her arms full: they stay.
  const said = (env: object) => { const q = player('gene'); q.run(0.1); q.face.show('surprise', { onset: 'quick', intensity: 0.85, holdS: 1.3 }); let up = 0; q.run(0.6, env, f => { up = Math.max(up, f.hands?.left?.weight ?? 0); }); return up; };
  assert.ok(said({ speaking: true, voiced: true }) > 0.8); assert.ok(said({ performing: true }) < 1e-3 && said({ walking: true }) < 1e-3 && said({ armsHeld: true }) < 1e-3);
});
