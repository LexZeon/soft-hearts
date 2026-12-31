/**
 * Where her face's middle is (docs/claude/2026-12-23-calm-face.md): the app shows `between` (the user's pick, 2026-12-24). Only her face changes
 * by it, on every surface that uses the window's face and its small-motion layer; her small motions, blinks and breath do not. On top of it lie
 * the clearer moods (shared/behaviors/mood-show/): together a calm face stays as clean as it is alone, and her sadness shows no less.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { loadLivelinessForEngine } from '../src/stage';
import { FACE_CALM_SHARE, FACE_CENTRE, faceMood, faceValues, setFaceCentre, temperKept, type FaceCentre } from '../src/mood/mood-face/centred-reading';
import { setMoodShowOn } from '../src/unbound/window-mode/window-mood-show';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { WindowProceduralLife } from '../src/unbound/window-mode/window-proc-life';
import { TEMPERAMENTS, stateView, type Five } from '../scripts/dev/calm-face/cases';
import { settled, shares } from '../scripts/dev/calm-face/settled';
import { cardOf, HURT_MODELS } from '../scripts/dev/i263-hurt/scenes';
import { sceneView, type SceneName } from './helpers/mood-show-scene';
import { herView } from './helpers/mood-body-view';
import { syntheticRig } from './helpers/window-face-fixture';

afterEach(() => { setFaceCentre(); setMoodShowOn(null); });
const of = (id: string) => TEMPERAMENTS.find(t => t.id === id)!.baseline;
const calmShare = (baseline: Five, centre: FaceCentre) => shares(settled(stateView(baseline, 'calm'), centre).weights).calm;

test('the app shows the one the user picked; the old one touches nothing; a card at 50 reads the same with every centre, in any mood', () => {
  const far = stateView(of('gloomy'), 'calm');
  assert.equal(FACE_CENTRE, 'between');
  assert.deepEqual(faceValues(far), faceValues(far, 'between'));
  assert.notDeepEqual(faceValues(far), far.snapshot.values);
  assert.equal(faceMood(far).values, far.snapshot.values, 'her numbers themselves stay for everything that is not her face');
  assert.equal(faceValues(far, 'fixed'), far.snapshot.values);
  setFaceCentre('fixed');
  assert.equal(faceMood(far), far.snapshot);
  const usual = herView({ values: { D: 80, C: 31, E: 44 } });
  for (const centre of ['own', 'between'] as const) assert.deepEqual(faceValues(usual, centre), usual.snapshot.values);
});

test('at rest: around her own usual she is calm whoever she is; in between calm leads and what is left of her temperament still shows', () => {
  for (const { name, baseline } of TEMPERAMENTS) {
    assert.ok(calmShare(baseline, 'fixed') < 0.5, `${name}: today her calm face is mostly another one`);
    assert.equal(calmShare(baseline, 'own'), 1, name);
    const between = calmShare(baseline, 'between');
    assert.ok(between >= FACE_CALM_SHARE - 1e-9 && between < 0.75, `${name}: ${between}`);
  }
  // Any card, however far (the technical range is 5..95), not only the four of the page.
  let s = 7; const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 300; i++) {
    const baseline = Object.fromEntries((['D', 'O', 'E', 'N', 'C'] as const).map(k => [k, Math.round(5 + 90 * random())])) as Five;
    assert.ok(calmShare(baseline, 'between') >= FACE_CALM_SHARE - 1e-9, JSON.stringify(baseline));
  }
  // A card near 50 keeps its whole temperament: at rest exactly the face it has today.
  const near = { D: 54, O: 52, E: 53, N: 50, C: 48 };
  assert.equal(temperKept(near), 1);
  assert.deepEqual(settled(stateView(near, 'calm'), 'between'), settled(stateView(near, 'calm'), 'fixed'));
});

test('a good and a bad moment still show on every card, with every centre', () => {
  for (const { name, baseline } of TEMPERAMENTS) for (const centre of ['own', 'between'] as const) {
    const calm = settled(stateView(baseline, 'calm'), centre).sliders, happy = settled(stateView(baseline, 'happy'), centre).sliders, sad = settled(stateView(baseline, 'sad'), centre).sliders;
    assert.ok(happy.mouthSmile > calm.mouthSmile + 0.15, `${name} ${centre}: ${calm.mouthSmile} -> ${happy.mouthSmile}`);
    assert.ok(sad.sad > calm.sad + 0.1, `${name} ${centre}: ${calm.sad} -> ${sad.sad}`);
  }
});

test('her sadness stands further from her calm face than today, and a card swapped for another walks there, no step', async () => {
  for (const id of ['gloomy', 'nervous', 'cool']) {
    const gap = (centre: FaceCentre) => settled(stateView(of(id), 'sad'), centre).sliders.sad - settled(stateView(of(id), 'calm'), centre).sliders.sad;
    assert.ok(gap('between') > gap('fixed') * 1.2 && gap('own') > gap('between'), `${id}: ${gap('fixed')} ${gap('between')} ${gap('own')}`);
  }
  const lib = await loadLivelinessForEngine();
  for (const centre of ['between', 'own'] as const) for (const [before, after] of [['gloomy', 'sunny'], ['sunny', 'gloomy']]) {
    setFaceCentre('fixed'); // and the choice itself changing at the same moment
    const life = new WindowProceduralLife(lib), rig = syntheticRig(), owner = {};
    let last: Partial<Record<string, number>> | null = null, most = 0;
    for (let i = 0; i < 30 * 16; i++) {
      if (i === 30 * 8) setFaceCentre(centre);
      const { expr } = life.frame(1 / 30, { owner, rig, view: stateView(of(i < 30 * 8 ? before : after), 'calm'), pointer: { x: 0, y: 0 }, breath: 0.5, hasEyes: true, mouthBusy: false,
        gates: { contact: false, face: false, head: false, mouth: false, adjusting: false, speaking: false, gazeAllowed: true, fatigueFace: false } });
      if (last && i > 30 * 7) for (const slot of ['sad', 'mouthSmile', 'smileEyes'] as const) most = Math.max(most, Math.abs((expr[slot] ?? 0) - (last[slot] ?? 0)));
      last = expr;
    }
    assert.ok(most > 0 && most < 0.012, `${centre} ${before} -> ${after}: ${most} in one frame`);
  }
});

test('only her face hears it: her brows on the small-motion layer and her face\'s reading change, her motions, blinks and breath do not', async () => {
  const lib = await loadLivelinessForEngine(), view = stateView(of('gloomy'), 'calm');
  const run = (centre: FaceCentre) => {
    setFaceCentre(centre);
    const life = new WindowProceduralLife(lib), face = new WindowFace(), rig = syntheticRig(), owner = {};
    face.attach(rig); face.setMood(view);
    let brow = 0, sad = 0;
    for (let i = 0; i < 60 * 6; i++) {
      brow = life.frame(1 / 60, { owner, rig, view, pointer: { x: 0, y: 0 }, breath: 0.5, hasEyes: true, mouthBusy: false,
        gates: { contact: false, face: false, head: false, mouth: false, adjusting: false, speaking: false, gazeAllowed: true, fatigueFace: false } }).expr.sad ?? 0;
      sad = face.frame(1 / 60, { shown: true, adjusting: false, voiced: false, speaking: false, heightM: 1.6, naturalBlink: 0, lifeBlush: 0 } as never).softFace!.sad;
    }
    return { temper: { ...life.temper! }, brow, sad };
  };
  const fixed = run('fixed'), own = run('own'), between = run('between');
  assert.ok(fixed.brow > 0.08 && own.brow === 0 && between.brow > 0.02 && between.brow < fixed.brow * 0.7, `brows ${fixed.brow} ${between.brow} ${own.brow}`);
  assert.ok(fixed.sad > between.sad && between.sad > own.sad, `the soft layer's sadness ${fixed.sad} ${between.sad} ${own.sad}`);
  assert.deepEqual(own.temper, fixed.temper);
  assert.deepEqual(between.temper, fixed.temper);
});

/** Her face on one of the bundled cards, as the window draws it, settled in a state (the mean of the last two seconds; her blush and blinks left out). */
function drawn(model: (typeof HURT_MODELS)[number], scene: SceneName, centre: FaceCentre, show: boolean): Record<'sad' | 'mouthSmile' | 'smileEyes', number> {
  setFaceCentre(centre); setMoodShowOn(show);
  const face = new WindowFace(); face.attach(syntheticRig()); face.setMood(sceneView(cardOf(model), scene));
  const mean = { sad: 0, mouthSmile: 0, smileEyes: 0 }, from = 60 * 10, to = 60 * 12;
  for (let i = 0; i < to; i++) {
    const { expr } = face.frame(1 / 60, { shown: true, adjusting: false, voiced: false, speaking: false, heightM: 1.6, naturalBlink: 0, lifeBlush: 0 } as never);
    if (i >= from) for (const slot of Object.keys(mean) as (keyof typeof mean)[]) mean[slot] += (expr[slot] ?? 0) / (to - from);
  }
  return mean;
}
test('with the clearer moods on top: calm is exactly the calm face, and sad is no lighter than it was before', () => {
  for (const model of HURT_MODELS) {
    assert.deepEqual(drawn(model, 'calm', 'between', true), drawn(model, 'calm', 'between', false), `${model}: the clearer moods push nothing back into a calm face`);
    const before = drawn(model, 'sad', 'fixed', true), now = drawn(model, 'sad', 'between', true), calm = drawn(model, 'calm', 'between', true), alone = drawn(model, 'sad', 'between', false), aloneBefore = drawn(model, 'sad', 'fixed', false);
    assert.ok(now.sad > before.sad - 0.01 && now.sad > calm.sad + 0.4, `${model}: sad ${before.sad} -> ${now.sad}, calm ${calm.sad}`);
    assert.ok(alone.sad > aloneBefore.sad - 0.03, `${model}: without them ${aloneBefore.sad} -> ${alone.sad}`);
    const happy = drawn(model, 'happy', 'between', true);
    assert.ok(happy.mouthSmile > calm.mouthSmile + 0.3, `${model}: happy ${happy.mouthSmile}, calm ${calm.mouthSmile}`);
  }
});
