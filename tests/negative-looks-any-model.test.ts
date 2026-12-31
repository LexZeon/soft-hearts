/**
 * Angry, sad and startled on a model nobody here has seen (I-314, I-318): her hands lie on what she wears and not in it, what cannot be done over it is left for what
 * can, a fist is a fist whatever way the thumb rests, and a face is found by the names it has. Found on five models of other people; nothing of theirs is here.
 */
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { Bone, BufferGeometry, Float32BufferAttribute, MeshBasicMaterial, Quaternion, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3 } from 'three';
import { setNegativeLooksOn, type MoodView } from '../shared/mood';
import { besideAt, inTheWayOf, wornBeside } from '../src/stage';
import { mixShape, type HandShapeTable } from '../src/unbound/arm-reach-types';
import { thumbTurns } from '../src/unbound/arm-reach-side';
import type { HandGoal } from '../src/unbound/arm-reach-math';
import { OffWorn } from '../src/unbound/hand-off-worn';
import { holdsBlinks, mergeHeldLids, NO_HELD_LIDS } from '../shared/behaviors/part-mix/held-lids';
import { STARTLED_MARK } from '../shared/behaviors/part-mix/mouth';
import { IntentLayer } from '../src/unbound/intent-layer';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { WindowLife } from '../src/unbound/window-mode/window-life';
import { setMoodShowOn } from '../src/unbound/window-mode/window-mood-show';
import { WindowFace, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import type { WindowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { crossShapes, heldArm, holdingHand, limpArm, shutHand } from '../src/unbound/window-mode/window-negative-fit';
import { cardOf, momentView, type HurtModel } from '../scripts/dev/i263-hurt/scenes';
import { sceneView } from './helpers/mood-show-scene';
import { steadyClock } from './helpers/steady-clock';
import { syntheticVrm } from './helpers/synthetic-vrm';
import { syntheticStandardBody } from './helpers/unbound-vrm';
import { syntheticRig } from './helpers/window-face-fixture';

steadyClock();
afterEach(() => { setNegativeLooksOn(null); setMoodShowOn(null); });

/** A body of bones with rings of cloth about her legs (`half` wide and deep at a height; her thigh is 4 long, her hips at 10), and one far wide ring on her arm. */
function dressed(half: (y: number) => number): SkinnedMesh {
  const at: [string, number, number, number, number][] = [['センター', -1, 0, 8, 0], ['下半身', 0, 0, 10.5, 0], ['上半身', 0, 0, 11, 0], ['上半身2', 2, 0, 13, 0], ['首', 3, 0, 15.5, 0], ['頭', 4, 0, 16.2, 0], ['左足', 1, 0.8, 10, 0], ['右足', 1, -0.8, 10, 0], ['左ひざ', 6, 0.8, 6, 0], ['右ひざ', 7, -0.8, 6, 0], ['左腕', 3, 1.6, 15, 0], ['右腕', 3, -1.6, 15, 0]];
  const bones = at.map(([name]) => Object.assign(new Bone(), { name })), pos: number[] = [], skin: number[] = [], weight: number[] = [], index: number[] = [];
  at.forEach(([, parent, x, y, z], i) => { const p = parent < 0 ? [0, 0, 0] : at[parent].slice(2) as number[]; bones[i].position.set(x - p[0], y - p[1], z - p[2]); if (parent >= 0) bones[parent].add(bones[i]); });
  const ring = (y: number, r: number, bone: number) => { for (let k = 0; k < 24; k++) { const a = k / 24 * 2 * Math.PI; pos.push(r * Math.sin(a), y, r * Math.cos(a)); skin.push(bone, 0, 0, 0); weight.push(1, 0, 0, 0); } };
  for (let y = 12.4; y > 4; y -= 0.2) ring(y, half(y), 1); ring(9, 9, 10); for (let i = 0; i + 2 < pos.length / 3; i += 3) index.push(i, i + 1, i + 2);
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('skinIndex', new Uint16BufferAttribute(skin, 4)); g.setAttribute('skinWeight', new Float32BufferAttribute(weight, 4)); g.setIndex(index);
  const mesh = new SkinnedMesh(g); mesh.add(bones[0]); mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones)); return mesh;
}
const wide = (y: number) => 1.2 + 1.1 * Math.max(0, 11.5 - y), slim = () => 1.3;
const bone = (mesh: SkinnedMesh, name: string) => mesh.skeleton.bones.find(b => b.name === name)!;
/** The arm hanging as a mood lets it: five and a half long, a little out and before her. */
const hanging = (s: number, out = 0.18, forth = 0.2): HandGoal => { const point = new Vector3(s * out, -1, forth).normalize().multiplyScalar(5.5); return { point, finger: new Vector3(0, -0.98, 0.15).normalize(), normal: new Vector3(-s, 0, 0), pole: point.clone().normalize(), curl: 0, shape: shutHand('left', 1, 0).fingers as HandShapeTable }; };
const lies = (mesh: SkinnedMesh, goal: HandGoal, s: number) => { const p = goal.point.clone().add(bone(mesh, s > 0 ? '左腕' : '右腕').getWorldPosition(new Vector3())).sub(new Vector3(0, 10, 0)).divideScalar(4), worn = wornBeside(mesh)!; return Math.hypot(p.x / besideAt(worn.half, worn, p.y), p.z / besideAt(worn.front, worn, p.y)); };

test('a hand let hang lies on her skirt, however wide; beside trousers it hangs as it did; before her, it stays', () => {
  const skirt = dressed(wide), trousers = dressed(slim), off = OffWorn.of(skirt)!, none = OffWorn.of(trousers)!;
  assert.ok(besideAt(wornBeside(skirt)!.half, wornBeside(skirt)!, -0.25) < 1.2, 'what is on her arm is not her skirt');
  for (const s of [1, -1]) {
    const swing = (o: OffWorn, mesh: SkinnedMesh, goal: HandGoal, share = 1) => { o.swing(goal, s, bone(mesh, '上半身2'), bone(mesh, s > 0 ? '左腕' : '右腕').getWorldPosition(new Vector3()), share); return goal; };
    assert.ok(lies(skirt, hanging(s), s) < 0.95, 'as it was: in it'); const on = swing(off, skirt, hanging(s)); assert.ok(lies(skirt, on, s) > 1.02, `on it: ${lies(skirt, on, s)}`); assert.ok(Math.abs(on.point.length() - 5.5) < 1e-9, 'the arm is as long as it was');
    const beside = swing(none, trousers, hanging(s)); assert.ok(beside.point.distanceTo(hanging(s).point) < 1e-9);
    const before = hanging(s, -0.1, 1.2), kept = before.point.clone(); assert.ok(swing(off, skirt, before).point.distanceTo(kept) < 1e-6, 'out before her already');
    let last: Vector3 | null = null, most = 0; for (let k = 0; k <= 400; k++) { const g = swing(off, skirt, hanging(s, 0.5 - k / 400, 0.1 + 1.2 * (k / 400))); if (last) most = Math.max(most, g.point.distanceTo(last)); last = g.point.clone(); } assert.ok(most < 0.06, `no step as it goes round her: ${most}`);
  }
  // Her hips put out to one side take the skirt along: that hand goes further out, the other less.
  const lean = dressed(wide); bone(lean, '下半身').position.x += 0.8; lean.updateMatrixWorld(true); const l = OffWorn.of(lean)!, x = (s: number) => { const g = hanging(s); l.swing(g, s, bone(lean, '上半身2'), bone(lean, s > 0 ? '左腕' : '右腕').getWorldPosition(new Vector3()), 1); return Math.abs(g.point.x); };
  assert.ok(x(1) > x(-1) + 0.4);
  assert.ok(limpArm('left', 1).aim!.off === 1 && shutHand('right', 1, 0).aim!.off === 1, 'both hanging hands ask for it');
});

test('her thumb goes where a fist has it, from whatever way it rests; two joints end as three do; into a shape without it, no corner', () => {
  const axes = [new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, -1, 0)] as const, to = shutHand('left', 1, 0).fingers!.thumbTo!.to;
  const ends = (rest: Vector3[]) => { const joints = rest.map((dir, joint) => ({ bone: new Bone(), finger: 0, joint, curl: new Vector3(), spread: new Vector3(), dir: dir.normalize() })), turns = thumbTurns({ shapeJoints: joints, handAxes: axes }, to), q = new Quaternion(); return joints.map(j => { q.multiply(turns.get(j.bone)!); const d = j.dir.clone().applyQuaternion(q); return axes.map(a => d.dot(a)); }); };
  const a = ends([new Vector3(1, 0, 1), new Vector3(1, 0, 0.8), new Vector3(1, 0, 0.6)]), b = ends([new Vector3(0.3, -1, 0.4), new Vector3(0.9, -0.2, 0.1), new Vector3(1, 0, 0)]);
  a.forEach((v, i) => { const want = new Vector3(to[i].x, to[i].y, to[i].z).normalize().toArray(); v.forEach((x, k) => { assert.ok(Math.abs(x - want[k]) < 1e-6); assert.ok(Math.abs(b[i][k] - want[k]) < 1e-6); }); });
  const two = ends([new Vector3(1, 0, 1), new Vector3(1, 0, 0.6)]); assert.ok(two[1].every((x, k) => Math.abs(x - a[2][k]) < 1e-6));
  const fist = shutHand('left', 1, 0).fingers as HandShapeTable, bare: HandShapeTable = { thumb: fist.thumb, fingers: fist.fingers }; assert.ok(mixShape(bare, fist, 1e-3).thumbTo!.by < 2e-3 && mixShape(fist, bare, 1 - 1e-3).thumbTo!.by < 2e-3 && mixShape(bare, bare, 0.5).thumbTo === undefined);
});

function player(model: HurtModel, rig: Partial<WindowFaceRig> = {}) {
  const face = new WindowFace(); setMoodShowOn(true); setNegativeLooksOn(true);
  face.attach(syntheticRig({ slots: { a: 1, smileEyes: 2, mouthSmile: 3, sad: 4, angry: 14, jitome: 5, browUp: 6, surprise: 7, blink: 8, shy: 9, mouthPucker: 10, o: 11, u: 12 }, morphNames: ['∧'], ...rig })); face.setMood(sceneView(cardOf(model), 'calm', `a-${model}`));
  const run = (seconds: number, each?: (f: WindowFaceFrame) => void) => { let out!: WindowFaceFrame; for (let i = 0; i < Math.round(seconds * 30); i++) { out = face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false }); each?.(out); } return out; };
  run(1); return { face, run };
}
test('what is in the way of her hands is left for what is not: over a wide skirt she lets them hang, in wide sleeves she does not fold her arms', () => {
  assert.deepEqual([inTheWayOf(0.2, wornBeside(dressed(wide))), inTheWayOf(0.5, wornBeside(dressed(slim))), inTheWayOf(0.1, null)], [{ sleeves: false, skirt: true }, { sleeves: true, skirt: false }, { sleeves: false, skirt: false }]);
  const sad = (m: HurtModel) => momentView(m, 'sad', true, { parameters: cardOf(m) }), after = (m: HurtModel, view: MoodView, way?: { sleeves: boolean; skirt: boolean }) => { const p = player(m, way ? { inTheWay: () => way } : {}); p.face.setMood(view); return p.run(3); };
  const free = after('one', sad('one')); const across = (f: WindowFaceFrame) => Math.max(-f.hands!.left!.aim!.fore.x, f.hands!.right!.aim!.fore.x);
  assert.ok(across(free) > 0.9, 'nothing in the way: she has hold of her arm');
  // Its elbow out before her: back by her side, the forearm came out of her belly (a dark coat hid it, a bare arm did not).
  for (const s of ['left', 'right'] as const) for (const w of [0.5, 1]) { const { upper, fore } = holdingHand(s, w).aim!; assert.ok(upper.z > 0.4 && Math.abs(upper.x) < 0.2 && Math.abs(fore.x) > 0.85); assert.ok(heldArm(s, w).aim!.fore.y < -0.9); }
  for (const m of ['one', 'mumi'] as const) { const f = after(m, sad(m), { sleeves: false, skirt: true }); assert.ok(across(f) < 0.2 && f.hands!.left!.weight > 0.8 && f.hands!.right!.aim!.off === 1, m); }
  const angry = sceneView(cardOf('one'), 'upset-plain', 'a-one'), fold = after('one', angry), sleeves = after('one', angry, { sleeves: true, skirt: false }), up = (f: WindowFaceFrame) => f.hands!.left!.aim!.fore.y;
  assert.ok(up(fold) > -0.2 && up(sleeves) < -0.8, 'her arms at her sides, her hands shut');
  const start = (way?: { sleeves: boolean; skirt: boolean }) => { const p = player('one', way ? { inTheWay: () => way } : {}); p.face.show('surprise', { onset: 'quick', intensity: 0.85, holdS: 1.3 }); let left = 0; p.run(0.8, f => { left = Math.max(left, f.hands?.left?.weight ?? 0); }); return left; };
  assert.ok(start() < 1e-3 && start({ sleeves: false, skirt: true }) > 0.8, 'the other hand does not stay behind in it');
});

test('a face is found by the names it has, and one without any surprise opens its mouth', () => {
  const f = { looks: 1, sad: 0, down: 0, crossEyes: 1, crossMouth: 1, sadEyes: 0, sadMouth: 0, pout: 0, puff: 0, angry: 1 }, of = (over: object, ...names: string[]) => crossShapes({ ...f, ...over }, { slot: () => true, named: list => list.split('|').some(n => names.includes(n)) });
  for (const name of ['∧', '∧口', 'mouth_angry_geo_C']) { const got = of({}, name); assert.ok(got.mouthDone && got.pucker === 0 && Object.keys(got.named).some(n => n.split('|').includes(name)), name); }
  assert.equal(of({ sadMouth: 0.8, crossMouth: 0 }, 'mouth_sed_geo_C').named.mouth_sed_geo_C, 0.8);
  const most = (slots: object) => { const p = player('gene', { slots, morphNames: [] } as Partial<WindowFaceRig>); p.face.show('surprise', { onset: 'quick', intensity: 0.85, holdS: 1.3 }); const at = { a: 0, o: 0 }; p.run(0.8, x => { at.a = Math.max(at.a, x.expr.a ?? 0); at.o = Math.max(at.o, x.expr.o ?? 0); }); return at; };
  const named = (names: string[], surprise?: number) => { const p = player('gene', { slots: { a: 0, ...(surprise === undefined ? {} : { surprise }) }, morphNames: names } as Partial<WindowFaceRig>); p.face.show('surprise', { onset: 'quick', intensity: 0.85, holdS: 1.3 }); let a = 0, own = 0; p.run(0.8, x => { a = Math.max(a, x.exprNamed[STARTLED_MARK] ?? 0); own = Math.max(own, ...Object.entries(x.exprNamed).filter(([n]) => n.includes('Fcl_MTH_Surprised')).map(e => e[1]), 0); }); return [a > 0.25, own > 0.5]; };
  assert.deepEqual([named(['あ', 'びっくり'], 1), named(['あ', 'surprised'], 1), named(['あ', 'びっくり', 'Fcl_MTH_Surprised'], 1)], [[true, false], [false, false], [false, true]], 'eyes alone are not her mouth; a whole face has it; one of its own comes first');
  const both = most({ a: 1, o: 11, blink: 8 }), round = most({ o: 11, blink: 8 }); assert.ok(both.a > 0.25 && both.o > 0.15 && round.o > 0.4 && round.a === 0, JSON.stringify([both, round]));
});

test('startled in the middle of her words: no blink begins on her wide eyes, and her mouth is not shut again between two sounds', () => {
  const p = player('gene', { slots: { a: 1, o: 11, blink: 8 }, morphNames: [] } as Partial<WindowFaceRig>); p.face.show('surprise', { onset: 'quick', intensity: 0.85, holdS: 1.3 });
  let stares = 0, open = 0, f!: WindowFaceFrame; for (let i = 0; i < 60; i++) { f = p.face.frame(1 / 30, { shown: true, adjusting: false, voiced: true, speaking: true }); if (i < 30 && holdsBlinks(f.heldLids)) stares++; if (i < 30) open = Math.max(open, Math.min(f.expr.o ?? 0, f.exprNamed[STARTLED_MARK] ?? 0)); }
  assert.ok(stares > 18 && open > 0.2, `${stares} ${open}`); p.run(6); f = p.run(0.1); assert.ok(!holdsBlinks(f.heldLids) && !f.exprNamed[STARTLED_MARK], 'and then as ever');
  assert.deepEqual(mergeHeldLids({ settled: 1, shut: 0, sly: 0 }, { settled: 0, shut: 0, sly: 0, awake: 0.8 }), { settled: 1, shut: 0, sly: 0, awake: 0.8 }); assert.ok(!('awake' in mergeHeldLids(NO_HELD_LIDS, NO_HELD_LIDS)!));
  const shut = (awake?: number) => { let seed = 7; const life = new WindowLife(() => (seed = (seed * 16807) % 2147483647) / 2147483647); let most = 0; for (let i = 0; i < 900; i++) most = Math.max(most, life.frame({ dt: 1 / 30, follow: false, face: { heldLids: { shut: 0, awake } } } as never).blink ?? 0); return most; };
  assert.ok(shut(0.9) === 0 && shut() > 0.9 && shut(0.1) > 0.9);
  for (const slot of ['お', 'あ']) { // the whole way to her figure: her lips own the opening, a share of the startled one stays
    const mesh = new SkinnedMesh(new BufferGeometry(), new MeshBasicMaterial()); mesh.bind(new Skeleton([])); mesh.morphTargetDictionary = { [slot]: 0, まばたき: 1 }; mesh.morphTargetInfluences = [0, 0]; const layer = new IntentLayer(mesh), key = slot === 'お' ? 'o' : 'a';
    const shown = (talk: number, mark: number) => { layer.setMouthTalk(talk); layer.set({ ...REST_TARGETS, expr: { [key]: 0.5 }, exprNamed: { [STARTLED_MARK]: mark } }); for (let i = 0; i < 240; i++) layer.advance(1 / 120); layer.restore(); layer.apply(() => {}); return mesh.morphTargetInfluences![0]; };
    assert.ok(Math.abs(shown(0, 0.3) - 0.5) < 1e-2); assert.ok(Math.abs(shown(1, 0.3) - 0.3) < 1e-2, slot); assert.ok(shown(1, 0) < 1e-2, 'any other opening gives way');
  }
});

/** The same model, its face's targets called what a VRM 0.x export of VRoid calls them. */
function prefixed(glb: Uint8Array): Uint8Array {
  const b = Buffer.from(glb), n = b.readUInt32LE(12), rest = b.subarray(20 + n); let text = b.subarray(20, 20 + n).toString('utf8').trimEnd().replace(/"Fcl_/g, '"Face.M_F00_000_00_Fcl_'); while (Buffer.byteLength(text) % 4) text += ' ';
  const json = Buffer.from(text), out = Buffer.concat([b.subarray(0, 20), json, rest]); out.writeUInt32LE(out.length, 8); out.writeUInt32LE(json.length, 12); return new Uint8Array(out);
}
test('VRoid\'s parts of a face are the same parts whatever its exporter put before their names', async () => {
  const glb = syntheticVrm({ face: 'full' }) as unknown as Uint8Array, plain = await syntheticStandardBody('1.0', glb as never), other = await syntheticStandardBody('1.0', prefixed(glb) as never);
  try {
    const said = (b: typeof plain) => b.morphs.map(m => m.name).sort(), binds = (b: typeof plain, slot: 'mouthPucker' | 'smileEyes' | 'a') => b.model.expression(slot).map(x => [x.index, x.weight]);
    assert.deepEqual(said(other), said(plain)); for (const slot of ['mouthPucker', 'smileEyes', 'a'] as const) assert.deepEqual(binds(other, slot), binds(plain, slot), slot);
  } finally { plain.dispose(); other.dispose(); }
});
