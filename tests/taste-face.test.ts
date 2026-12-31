/**
 * 尝出味道的脸: her face answers the taste of what she was fed once it is recognised, after the chewing, and comes
 * back. The cue, the pick by character, the fit on a model with fewer shapes, and the window face that plays it.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseTasteFace, DOWN_SHAPES, fitTaste, readTasteFaceCue, sampleTaste, tasteOf, tasteSeconds, TASTES, TASTE_WAYS, WIDE_SHAPES,
  type TasteFaceCue, type TasteModel, type TasteNow } from '../shared/behaviors/taste-face';
import { readReactionStageCue } from '../shared/behaviors/reactions/stage';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';
import { playReactionCue } from '../src/mood/reaction-performers';
import { WindowFace, type WindowFaceEnv } from '../src/unbound/window-mode/window-face';
import { EMPTY_CONTACT } from '../src/mood';
import { faceView, syntheticRig } from './helpers/window-face-fixture';

const cue = (over: Partial<TasteFaceCue> = {}): TasteFaceCue => ({ id: 'taste-snack-1', kind: 'taste', taste: 'disliked', way: 'wince', side: 1, strength: 1, ...over });
const now = (over: Partial<TasteNow['dispositions']> = {}, rest: Partial<TasteNow> = {}): TasteNow => ({ dispositions: { ...deriveDispositions(null), ...over }, intensity: 50, sleepy: false, ...rest });
const env: WindowFaceEnv = { shown: true, adjusting: false, voiced: false, speaking: false };

test('a taste cue is strict, and travels on the reaction stage channel', () => {
  assert.deepEqual(readReactionStageCue(cue()), cue());
  for (const bad of [{ ...cue(), name: '草莓蛋糕' }, { ...cue(), way: 'shine' }, { ...cue(), side: 0 }, { ...cue(), strength: 2 }, { ...cue(), taste: 'yummy' }]) {
    assert.equal(readTasteFaceCue(bad), null);
    assert.equal(readReactionStageCue(bad), null);
  }
  const played: unknown[] = [];
  const port = { showingOther: () => false, playExpression: () => null, playTaste: (c: TasteFaceCue) => { played.push(c); return true; } };
  assert.equal(playReactionCue(cue(), port), 'played');
  assert.equal(playReactionCue(cue(), { ...port, playTaste: () => false }), 'busy');
  assert.equal(playReactionCue(cue(), { showingOther: () => false, playExpression: () => null }), 'unsupported');
  assert.equal(playReactionCue({ id: 'r1', kind: 'shy', level: 'mid' }, { ...port, showingOther: () => true }), 'busy');
  assert.equal(played.length, 1);
});

test('the taste of a bite: loved, not to her taste, not food; an ordinary or unclear one says nothing', () => {
  assert.equal(tasteOf({ edible: true, category: '甜点', liking: '爱吃' }), 'loved');
  assert.equal(tasteOf({ edible: true, category: '正餐', liking: '不爱吃' }), 'disliked');
  assert.equal(tasteOf({ edible: false, category: '不是吃的', liking: '不知道' }), 'notFood');
  assert.equal(tasteOf({ edible: true, category: '零食', liking: '一般' }), null);
  assert.equal(tasteOf({ edible: false, category: '看不清', liking: '不知道' }), null);
});

test('her character decides how much and which way; never the same way twice running; a card with no expression shows none', () => {
  const many = (who: TasteNow, taste: 'loved' | 'disliked') => Array.from({ length: 200 }, (_, i) => chooseTasteFace('x', taste, who, null, seeded(i + 1))!);
  const share = (list: TasteFaceCue[], way: string) => list.filter(item => item.way === way).length / list.length;
  assert.ok(share(many(now({ shy: 90 }), 'loved'), 'bashful') > share(many(now(), 'loved'), 'bashful') + 0.3);
  assert.ok(share(many(now({ shy: 90 }), 'disliked'), 'aside') > share(many(now(), 'disliked'), 'aside') + 0.2);
  const mean = (list: TasteFaceCue[]) => list.reduce((sum, item) => sum + item.strength, 0) / list.length;
  assert.ok(mean(many(now({ restrained: 90 }), 'loved')) < mean(many(now(), 'loved')) - 0.25, 'a restrained character shows little');
  assert.ok(mean(many(now({}, { sleepy: true }), 'loved')) < mean(many(now(), 'loved')) - 0.2);
  assert.ok(new Set(many(now(), 'loved').map(item => item.strength)).size > 5, 'not the same every time');
  for (const taste of TASTES) for (const way of TASTE_WAYS[taste]) for (let i = 1; i < 30; i++) assert.notEqual(chooseTasteFace('x', taste, now(), way, seeded(i))!.way, way);
  assert.equal(chooseTasteFace('x', 'loved', now({}, { intensity: 0 })), null);
});

test('every way starts and ends at rest, and the three tastes differ in the head', () => {
  for (const taste of TASTES) for (const way of TASTE_WAYS[taste]) {
    for (const t of [0, tasteSeconds(way), tasteSeconds(way) + 1]) assert.ok(Object.values(sampleTaste(way, t)).every(v => v === 0), `${way} at ${t}`);
    assert.ok(tasteSeconds(way) >= 3 && tasteSeconds(way) <= 4);
  }
  assert.ok(sampleTaste('shine', 0.4).pitch < -0.1, 'liked: a lift');
  assert.ok(sampleTaste('wince', 0.6).pitch < -0.08 && sampleTaste('wince', 0.6).torso < -0.05, 'not to her taste: the head draws back');
  assert.ok(sampleTaste('wince', 3).smile > 0.3, 'and she still takes it kindly');
  assert.ok(sampleTaste('tilt', 1.2).roll > 0.2, 'not food: head on one side');
});

test('a model without a shape uses another shape, the lids or the head', () => {
  const full: TasteModel = { slot: () => true, named: () => true }, none: TasteModel = { slot: () => false, named: () => false };
  const wide = fitTaste(sampleTaste('shine', 0.6), full, 1);
  assert.ok(wide.named[WIDE_SHAPES]! > 0.8);
  assert.ok(fitTaste(sampleTaste('shine', 0.6), { slot: s => s === 'surprise', named: () => false }, 1).slots.surprise! > 0.7);
  assert.ok(fitTaste(sampleTaste('shine', 0.6), none, 1).head.pitch < wide.head.pitch - 0.05);
  assert.ok(fitTaste(sampleTaste('wince', 0.8), full, 1).named[DOWN_SHAPES]! > 0.8);
  assert.ok(fitTaste(sampleTaste('wince', 0.8), { slot: s => s === 'mouthPucker', named: () => false }, 1).slots.mouthPucker! > 0.3);
  const bare = fitTaste(sampleTaste('wince', 0.8), none, 1);
  assert.deepEqual(bare.slots, {});
  assert.ok(bare.lids > 0.3 && bare.head.yaw > fitTaste(sampleTaste('wince', 0.8), full, 1).head.yaw);
  assert.equal(fitTaste(sampleTaste('tilt', 1.2), full, -1).head.roll, -fitTaste(sampleTaste('tilt', 1.2), full, 1).head.roll);
});

/** The window face with every slot and the two named shapes, stepped at 30 fps. */
function face(over: Parameters<typeof faceView>[0] = {}) {
  const f = new WindowFace();
  f.attach(syntheticRig({ morphNames: ['見開き', '口角下げ'] }));
  f.setMood(faceView({ primary: 'calm', companion: null, ...over }));
  const run = (seconds: number, extra: Partial<WindowFaceEnv> = {}) => { let out = f.frame(1 / 30, { ...env, ...extra }); for (let t = 1 / 30; t < seconds; t += 1 / 30) out = f.frame(1 / 30, { ...env, ...extra }); return out; };
  run(0.5);
  return { f, run };
}
const down = (frame: ReturnType<WindowFace['frame']>) => frame.exprNamed[DOWN_SHAPES] ?? 0;

test('she finishes chewing first, then it plays once and comes back', () => {
  const { f, run } = face();
  f.setContact({ ...EMPTY_CONTACT, feeding: true, accepted: true });
  run(0.2);
  assert.equal(f.taste.play(cue()), true);
  assert.equal(down(run(2)), 0, 'still chewing');
  assert.equal(f.taste.state?.phase, 'waiting');
  f.setContact(null);
  const playing = run(1.8);
  assert.equal(f.taste.state?.phase, 'playing');
  assert.ok(down(playing) > 0.8 && (playing.expr.sad ?? 0) > 0.7 && playing.head.pitch < -0.06 && playing.softLids > 0.3);
  const after = run(3.5);
  assert.equal(f.taste.active, false);
  assert.equal(down(after), 0);
  assert.equal(f.taste.play(cue()), false, 'the same bite never twice');
});

test('never while she is asleep or her expressions are off; a pinch or a pull takes her face back', () => {
  for (const over of [{ phase: 'asleep' as const }, { expressions: false }]) assert.equal(face(over).f.taste.play(cue()), false);
  const { f, run } = face();
  f.taste.play(cue());
  assert.ok(down(run(1)) > 0.8);
  assert.ok(down(run(0.5, { adjusting: true })) === 0, 'eased away');
  assert.equal(f.taste.active, false);
  const late = face();
  late.f.taste.play(cue());
  late.run(10, { adjusting: true });
  assert.equal(down(late.run(2)), 0, 'never played late');
});

test('a tap on her answers first: a taste that plays eases out, one that waits starts after the tap is over', () => {
  const spot = { x: 0.3, y: -0.1, body: false, side: null }, usual = { shy: 50, clingy: 50, lively: 50, restrained: 50 };
  const { f, run } = face();
  f.taste.play(cue());
  assert.ok(down(run(1)) > 0.8);
  f.tapMove.start(spot, usual);
  assert.equal(down(run(0.5)), 0, 'eased away');
  assert.equal(f.taste.active, false);
  const waiting = face();
  waiting.f.tapMove.start(spot, usual);
  waiting.f.taste.play(cue());
  assert.equal(down(waiting.run(1)), 0, 'the tap has her face');
  assert.equal(waiting.f.taste.active, true, 'it waits');
  let most = 0; for (let i = 0; i < 40; i++) most = Math.max(most, down(waiting.run(0.1)));
  assert.ok(most > 0.8, `then it plays (${most.toFixed(2)})`);
});

test('another show waits its turn; her speaking mouth keeps the openings', () => {
  const { f, run } = face();
  f.taste.play(cue({ taste: 'notFood', way: 'tilt' }));
  run(1, { tasteBusy: true });
  assert.equal(f.taste.state?.phase, 'waiting');
  const quiet = run(1.6);
  assert.ok((quiet.expr.o ?? 0) > 0.3);
  const speaking = face();
  speaking.f.taste.play(cue({ taste: 'notFood', way: 'tilt' }));
  const talk = speaking.run(1.8, { speaking: true, voiced: true });
  assert.ok((talk.expr.o ?? 0) < 0.02, 'lip-sync owns the opening');
  assert.ok(talk.head.roll !== 0 && (talk.expr.browUp ?? 0) > 0.5, 'the rest of the face stays');
});

function seeded(seed: number): () => number {
  let s = seed * 2654435761 % 4294967296;
  return () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
}

/** A model that has exactly these face shapes (no slots). */
const only = (...names: string[]): TasteModel => ({ slot: () => false, named: list => list.split('|').some(n => names.some(own => own.toLowerCase() === n.toLowerCase())) });
/** The names written that a model with `names` would land on (the stage takes the first of each '|' list the model has). */
const landed = (fitted: Record<string, number>, names: string[]) => Object.keys(fitted).map(list => list.split('|').find(n => names.includes(n))).filter(Boolean).sort();

test('a model with a left and a right shape gets both, never one side', () => {
  for (const names of [['mouthFrownLeft', 'mouthFrownRight'], ['mouthFrown_L', 'mouthFrown_R'], ['mouth_frown_left', 'mouth_frown_right']]) {
    assert.deepEqual(landed(fitTaste(sampleTaste('wince', 0.8), only(...names), 1).named, names), [...names].sort());
  }
  const wide = ['eyeWideLeft', 'eyeWideRight'];
  assert.deepEqual(landed(fitTaste(sampleTaste('shine', 0.6), only(...wide), 1).named, wide), wide);
  const smile = ['mouthSmileLeft', 'mouthSmileRight'];
  assert.deepEqual(landed(fitTaste(sampleTaste('shine', 1), only(...smile), 1).named, smile), smile);
  assert.deepEqual(fitTaste(sampleTaste('wince', 0.8), only('mouthFrownLeft'), 1).named, {});
});

test('a model with smiling eyes but no smiling mouth opens them wide first and smiles with them afterwards', () => {
  const model: TasteModel = { slot: slot => slot === 'smileEyes' || slot === 'surprise', named: () => false };
  const early = fitTaste(sampleTaste('shine', 0.7), model, 1), later = fitTaste(sampleTaste('shine', 2), model, 1);
  assert.ok((early.slots.surprise ?? 0) > 0.5 && (early.slots.smileEyes ?? 0) < 0.3, JSON.stringify(early.slots));
  assert.ok((later.slots.smileEyes ?? 0) > 0.5, JSON.stringify(later.slots));
});

test('the face of a bite is dropped when she is already on the next one; a gap within one bite keeps it', () => {
  const chew = { ...EMPTY_CONTACT, feeding: true, accepted: true };
  const next = face();
  next.f.taste.play(cue());
  next.run(1, { tasteBusy: true });
  next.f.setContact(chew);
  next.run(0.3, { tasteBusy: true });
  assert.equal(next.f.taste.active, false, 'the second bite');
  const same = face();
  same.f.setContact(chew);
  same.f.taste.play(cue());
  same.run(0.3); same.f.setContact(null); same.run(0.1); same.f.setContact(chew); same.run(0.3);
  assert.equal(same.f.taste.state?.phase, 'waiting', 'still the same bite');
});

test('a model with no face shapes still draws her head back when it is not to her taste', () => {
  const none: TasteModel = { slot: () => false, named: () => false };
  const fit = fitTaste(sampleTaste('wince', 0.6), none, 1);
  assert.ok(fit.head.pitch < -0.09 && fit.torso < -0.05, `pitch ${fit.head.pitch}`);
  assert.ok(fit.head.yaw > 0.17 && fit.lids > 0.35 && Math.abs(fit.head.roll) > 0.05);
});

test('smiling eyes are shut on any model: the lids make up what the shape leaves open', () => {
  const { f, run } = face();
  f.taste.play(cue({ taste: 'loved', way: 'beam', strength: 0.55 }));
  const frame = run(1.8);
  assert.ok((frame.expr.smileEyes ?? 0) > 0.75 && (frame.blink ?? 0) > 0.75, `blink ${frame.blink}`);
});

test('hidden, or another conversation: a waiting or playing taste is gone and never comes back', () => {
  for (const leave of [(f: WindowFace) => f.hide(), (f: WindowFace) => f.setMood({ ...faceView({ primary: 'calm', companion: null }), conversation: 'another' })]) {
    for (const chewing of [true, false]) {
      const { f, run } = face();
      if (chewing) f.setContact({ ...EMPTY_CONTACT, feeding: true, accepted: true });
      f.taste.play(cue());
      run(1);
      leave(f);
      f.setContact(null);
      assert.equal(f.taste.active, false);
      assert.equal(down(run(2)), 0);
    }
  }
  const { f } = face();
  f.hide();
  assert.equal(f.taste.play(cue()), false, 'nothing is taken while she is hidden');
});
