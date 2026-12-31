/**
 * Clasped hands lie on what she wears (docs/claude/2026-12-28-hands-over-skirt.md, src/unbound/hands-on-cloth.ts): the real small-window frame loop on a
 * bundled model in a made-up wide skirt, and the three bundled models as they are, the same to the last bit.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { Bone, Vector3, type SkinnedMesh } from 'three';
import { handsRun } from '../scripts/dev/hand-in-hem/run';
import { CHAT, chatIn } from '../scripts/dev/i292-standing/cases';
import { quantile, unexpected } from '../scripts/dev/i292-standing/stats';
import { setStancePlay } from '../scripts/dev/i292-standing/switch';
import type { HerActionId } from '../shared/actions/her-actions';
import { HandsOnCloth } from '../src/unbound/hands-on-cloth';
import { listenRun } from './helpers/window-listen-run';
import { WIDE, dress, type Skirt } from './helpers/wide-skirt';

const OF = HandsOnCloth.of;
afterEach(() => { HandsOnCloth.of = OF; setStancePlay(null); });
/** Her clothes from now on. `kept`: with what lays her hands on them, or (false) as it was. */
let now: HandsOnCloth | null = null;
function wears(skirt: Skirt | null, kept: boolean, change: (made: HandsOnCloth) => void = () => {}): void {
  HandsOnCloth.of = (mesh, ...rest) => { if (skirt) dress(mesh, skirt); now = kept ? OF(mesh, ...rest) : null; if (now) change(now); return now; };
}
const bone = (mesh: SkinnedMesh, name: string) => mesh.skeleton.bones.find(b => b.name === name)!;
/** How straight each of her arms is (1: quite). */
function straight(mesh: SkinnedMesh): number {
  const at = (name: string) => bone(mesh, name).getWorldPosition(new Vector3());
  return Math.max(...['左', '右'].map(side => { const [s, e, w] = [`${side}腕`, `${side}ひじ`, `${side}手首`].map(at); return s.distanceTo(w) / (s.distanceTo(e) + e.distanceTo(w)); })); // ui-zh-ok: MMD bone names inside the model file, not interface text
}

/** The unexpected step (deg), from her third frame on: in the first one after she loads, before anyone sees her, everything is still put in its place. */
const stepOf = (frames: readonly { t: number }[]) => unexpected(frames.slice(3) as never).worst;

test('without it, a wide skirt hides both hands (what this test sees)', async () => {
  wears(WIDE, false);
  const h = (await handsRun('mumi', 30, { ...chatIn('calm'), seconds: 12 }, { every: 0.5 })).filter(f => f.hands && f.t > 3).map(f => f.hands!);
  assert.ok(quantile(h.map(x => Math.min(x.left.deep, x.right.deep)), 0.5) > 40, `only ${quantile(h.map(x => Math.min(x.left.deep, x.right.deep)), 0.5).toFixed(0)} mm`);
});

for (const [model, mood, fps, stance] of [['mumi', 'calm', 60, true], ['mumi', 'sad', 30, true], ['gene', 'sad', 60, true], ['gene', 'calm', 30, false]] as const) test(`${model} in a wide skirt, ${mood}, ${fps} fps: her clasped hands lie on it through a whole talk`, async () => {
  setStancePlay(stance); wears(WIDE, true); const frames = await handsRun(model, fps, chatIn(mood), { every: 0.5 }), h = frames.filter(f => f.hands && f.t > 2).map(f => ({ t: f.t, ...f.hands! }));
  for (const x of h) {
    for (const side of ['left', 'right'] as const) assert.ok(x[side].deep < 6, `at ${x.t.toFixed(1)} s her ${side} hand is ${x[side].deep.toFixed(0)} mm in her skirt`);
    assert.ok(x.gap < 3, `at ${x.t.toFixed(1)} s her hands are ${x.gap.toFixed(0)} mm apart`);
  }
  const off = quantile(h.map(x => Math.min(x.left.off ?? 99, x.right.off ?? 99)), 0.5); assert.ok(off < 35, `the nearer hand hangs ${off.toFixed(0)} mm before the cloth`);
  assert.ok(stepOf(frames) < (fps === 60 ? 0.17 : 0.6), `a step of ${stepOf(frames).toFixed(3)}°`);
});

test('a skirt no arm reaches round: her hands lie higher up, still together, her arms still bent', async () => {
  const up: number[] = [];
  for (const flare of [WIDE.flare, 1.1]) {
    let most = 0, high = 0; wears({ ...WIDE, flare }, true);
    const frames = await listenRun(30, 6, { listening: true, model: 'mumi', each(mesh, t, perMm) { if (t > 3) { most = Math.max(most, straight(mesh)); high = Math.max(high, bone(mesh, '左手首').getWorldPosition(new Vector3()).y / perMm); } } }); // ui-zh-ok: an MMD bone name inside the model file, not interface text
    assert.ok(frames.length);
    assert.ok(most < 0.98, `an arm is ${(100 * most).toFixed(1)} % straight (flare ${flare})`); up.push(high);
    const h = (await handsRun('mumi', 30, { ...chatIn('calm'), seconds: 8 }, { every: 0.5 })).filter(f => f.hands && f.t > 3).map(f => f.hands!);
    assert.ok(Math.max(...h.map(x => x.gap)) < 3 && Math.max(...h.map(x => Math.max(x.left.deep, x.right.deep))) < 8, `${Math.max(...h.map(x => x.gap)).toFixed(0)} mm apart, ${Math.max(...h.map(x => Math.max(x.left.deep, x.right.deep))).toFixed(0)} mm in (flare ${flare})`);
  }
  assert.ok(up[1] > up[0] + 15, `her wrist at ${up.map(x => x.toFixed(0))} mm`);
});

test('a skirt that stands far out all the way up: her hands go up rather than her arms going stiff', async () => {
  let most = 0; wears({ ...WIDE, waist: 0.5, flare: 0.4 }, true);
  await listenRun(30, 6, { listening: true, model: 'mumi', each(mesh, t) { if (t > 3) most = Math.max(most, straight(mesh)); } });
  assert.ok(now!.weight > 0.99 && most < 0.94, `an arm is ${(100 * most).toFixed(1)} % straight`);
});

// Each of these brings her hands somewhere a slim body's clothes are "in the way" for a moment: to her chest, to her face, bent over.
const ACTIONS: readonly HerActionId[] = ['clap', 'cover-face', 'bow', 'lean'];
const acted = (model: 'gene' | 'mumi' | 'one', action: HerActionId, fps = 30) => listenRun(fps, 11, { listening: true, model, action: { at: 3, id: action } });
const same = (a: Awaited<ReturnType<typeof listenRun>>, b: typeof a, what: string) => { assert.equal(a.length, b.length); a.forEach((f, i) => f.turns.forEach((q, k) => assert.deepEqual(q.toArray(), b[i].turns[k].toArray(), `${what}: bone ${k} at ${f.t.toFixed(2)} s`))); };
for (const model of ['gene', 'mumi', 'one'] as const) test(`${model} as she is: the same to the last bit, talking and in her gestures`, async () => {
  for (const mood of ['calm', 'sad']) {
    wears(null, true); const a = await handsRun(model, 30, chatIn(mood), { every: 60 }); wears(null, false); const b = await handsRun(model, 30, chatIn(mood), { every: 60 });
    a.forEach((f, i) => f.turns.forEach((q, k) => assert.deepEqual(q.toArray(), b[i].turns[k].toArray(), `${mood}: bone ${k} at ${f.t}`)));
  }
  for (const action of ACTIONS) { wears(null, true); const a = await acted(model, action); wears(null, false); same(a, await acted(model, action), action); }
});

test('what is not drawn, and what hangs on her head, is no clothes: nothing moves', async () => {
  for (const change of [{ drawn: false }, { on: '頭' }]) { // ui-zh-ok: an MMD bone name inside the model file, not interface text
    wears({ ...WIDE, ...change }, true); const a = await listenRun(30, 5, { listening: true, model: 'mumi' }); wears(null, false); same(a, await listenRun(30, 5, { listening: true, model: 'mumi' }), JSON.stringify(change));
  }
});

test('seated (her thighs level) it leaves her hands alone', async () => {
  const lie = (made: HandsOnCloth) => { // the legs it reads: a seat's
    for (const leg of (made as unknown as { legs: { hip: Bone; knee: Bone }[] }).legs) { const hip = new Bone(), knee = new Bone(); knee.position.set(0, -0.1, 0.9); hip.add(knee); hip.updateMatrixWorld(true); leg.hip = hip; leg.knee = knee; }
  };
  wears(WIDE, true, lie); const a = await listenRun(30, 5, { listening: true, model: 'mumi' }); wears(null, false); same(a, await listenRun(30, 5, { listening: true, model: 'mumi' }), 'seated');
});

for (const action of ['cover-face', 'open-arms', 'bow'] as const) test(`${action} in a wide skirt: her hands leave it and come back onto it without a jump`, async () => {
  const run = async (kept: boolean, fps: number) => { wears(WIDE, kept); return await acted('mumi', action, fps); };
  for (const fps of [30, 60]) {
    const with_ = await run(true, fps); assert.ok(now!.weight > 0.99, `${action}: her hands are not back on her skirt (${now!.weight.toFixed(2)})`);
    const step = stepOf(with_), was = stepOf(await run(false, fps)), room = fps === 60 ? 0.17 : 0.55;
    assert.ok(step < was + room, `${fps} fps: a step of ${step.toFixed(3)}° (${was.toFixed(3)}° without)`);
  }
});
