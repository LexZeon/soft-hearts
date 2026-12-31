// Audit c640 9-12 (docs/claude/2026-12-24-audit-c639-640-sleep.md): her sleep met midway. The app opens (or her model is changed) while she is
// already asleep or falling asleep; a model whose body the sleep poses cannot use; a model that lists a bone before its parent.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3, type SkinnedMesh } from 'three';
import { DriftOff, type DriftContext, type DriftFacts } from '../src/stage/drift-off';
import { FatiguePresentation } from '../src/stage/fatigue-presentation';
import { StageModelProfile } from '../src/stage/model-profile';
import { SleepBody, type SleepBodyInput } from '../src/stage/sleep-body';
import { buildSleepRig, placePose, posedPoint, forward } from '../src/stage/sleep-postures';
import { createFatigue, fatigueSnapshot, type FatiguePhase } from '../shared/mood/fatigue';
import { loadPublicGeneForTargets } from './public-gene-fixture';
import { evening, seeded, type Moment } from './helpers/falling-asleep-run';
import { PerspectiveCamera } from 'three';
import { tellDrift } from '../src/unbound/window-mode/window-drift';
import { faceView } from './helpers/window-face-fixture';

const usual = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.7, B: 0, M: 0 };
const who = (over: Partial<DriftContext>): DriftContext => ({ mood: null, style: { size: 1, speed: 1 }, habit: 0, hurt: false, camera: null, head: null, eyes: [], ...over });
const facts = (phase: string, over: Partial<DriftFacts> = {}): DriftFacts => ({ phase, p: 2, target: 2, kind: 'lie', W: 0, touched: false, poseOk: true, ...over });
const fatigue = (phase: FatiguePhase) => ({ ...fatigueSnapshot(createFatigue({ monotonicMs: 0, localMinute: 900 }, { A: 0.9, F: 0.8, phase })), sleepEntryReady: true });

test('already asleep when she is first seen, or when her model is changed: she breathes as she is now, not as nobody in particular', () => {
  /** Her breaths a second once she sleeps deeply. */
  const breathes = (mood: DriftContext['mood'], drift = new DriftOff(() => 0.5)) => {
    drift.context = who({ mood });
    for (let t = 0; t < 60; t += 0.1) drift.step(0.1, facts('asleep'));
    return drift.breathRate(0.3);
  };
  const tense = { ...usual, C: 100 }, content = { ...usual, E: 100 };
  assert.ok(breathes(tense) > breathes(content) * 1.1, `tense ${breathes(tense).toFixed(4)}, content ${breathes(content).toFixed(4)}`);
  const one = new DriftOff(() => 0.5), first = breathes(tense, one);
  one.reset();
  assert.ok(breathes(content, one) < first * 0.92, 'the next one is not breathing as the one before her');
});

test('another character on the same body while she sleeps (the model is not loaded again): her breath is the new one\'s', () => {
  const drift = new DriftOff(() => 0.5);
  /** Sixty seconds of this one asleep, told as the window tells it; her breaths a second at the end. */
  const sleeps = (characterId: string, values: Partial<typeof usual>) => {
    const base = faceView({ primary: 'calm', companion: null, phase: 'asleep', F: 0.9 });
    const view = { ...base, characterId, snapshot: { ...base.snapshot, values: { ...base.snapshot.values, ...values } } } as never;
    for (let t = 0; t < 60; t += 0.1) {
      tellDrift(drift, { view, habit: 0, camera: new PerspectiveCamera(), head: null, eyes: [], talking: false });
      drift.step(0.1, facts('asleep'));
    }
    return drift.breathRate(0.3);
  };
  const one = sleeps('one', { C: 100 }), other = sleeps('other', { E: 100 });
  assert.ok(other < one * 0.92, 'the first one ' + one.toFixed(4) + ', the other ' + other.toFixed(4));
});

test('how long she sits and nods is of the mood she falls asleep in, the first evening too', () => {
  const sits = (N: number) => { const drift = new DriftOff(() => 0.5); drift.context = who({ mood: { ...usual, N } }); return drift.settle({ sitDelay: 2, sitDwell: 3 }, 6).sitDwell; };
  assert.ok(sits(100) > sits(50) * 1.15, `wide awake in her mind ${sits(100).toFixed(2)} s, as usual ${sits(50).toFixed(2)} s`);
});

for (const fps of [60, 30] as const) test(`falling asleep already when she is first seen (${fps} fps): she nods, blinks slowly and closes her eyes like any evening, and nothing jumps`, async () => {
  const script = (t: number): Moment => ({ phase: t < 30 ? 'falling-asleep' : 'asleep' }), e = await evening(fps, 60, script, { on: true });
  const falling = e.states.slice(e.at(1), e.at(20));
  assert.ok(falling.some(s => s!.nodding), 'she nods while she sits');
  assert.ok(falling.every(s => s!.stage !== 'none'), 'from the first moment');
  const comfort = e.states.findIndex(s => s!.stage === 'comfort') / fps; assert.ok(comfort > 0 && comfort < 31, `down and settling at ${comfort}`);
  assert.ok(e.lids[e.at(55)] > 0.93, 'asleep in the end');
  assert.ok(e.surprise(0, 60) < (fps === 60 ? 0.15 : 0.6), `unforetold step ${e.surprise(0, 60)}`);
  assert.ok(Math.max(...e.lids.slice(1).map((v, i) => Math.abs(v - e.lids[i]))) < (fps === 60 ? 0.13 : 0.26), 'her lids do not snap');
});

/** Ten minutes drowsy on a body the sleep poses cannot use (no hips, or no spine). */
const input = (over: Partial<SleepBodyInput>): SleepBodyInput => ({ owner: {} as SkinnedMesh, rig: null, phase: 'drowsy', A: 0.5, F: 0.8, allowed: true, yielding: false, free: true, view: null, viewKey: '', scene: null, ...over });
test('a body the sleep poses cannot use: she goes on yawning all evening, and is not taken to be moving when nothing of her is', () => {
  for (const seed of [1, 2, 3]) {
    const body = new SleepBody(seeded(seed)), same = input({}), yawns: number[] = []; let moving = 0;
    for (let i = 0; i < 6000; i++) {
      body.frame(0.1, same, { remember() {} }); if (i > 50 && body.moving) moving++; // the first seconds: the layer comes in
      if (body.takeCue()?.kind === 'yawn') yawns.push(i / 10);
    }
    assert.ok(yawns.some(t => t > 400), `seed ${seed}: her last yawn at ${yawns.at(-1)} s of 600`);
    assert.equal(moving, 0, `seed ${seed}: drawn at full pace for ${moving / 10} s with nothing moving`);
  }
});

test('her lids: a reset forgets that she was just arriving', () => {
  const lids = new FatiguePresentation(), gates = { verifiedGene: true, expressions: true, faceBlocked: false, contact: false };
  lids.arrive(); lids.frame(undefined, 1 / 60, gates);
  const first = lids.frame(fatigue('asleep') as never, 1 / 60, gates).eyelids;
  assert.ok(first < 0.2, `closed at once: ${first}`);
});

/** Gene with her bone list turned round (every child before its parent), which three.js shows exactly the same. */
function childrenFirst(mesh: SkinnedMesh): void {
  const { skeleton } = mesh, n = skeleton.bones.length;
  skeleton.bones.reverse(); skeleton.boneInverses.reverse();
  for (const grant of mesh.geometry.userData.MMD.grants as { index: number; parentIndex: number }[]) { grant.index = n - 1 - grant.index; grant.parentIndex = n - 1 - grant.parentIndex; }
  const skin = mesh.geometry.getAttribute('skinIndex'); for (let i = 0; i < skin.array.length; i++) skin.array[i] = n - 1 - skin.array[i];
}
test('a model that lists children before their parents: her sleeping pose is planned where three.js then shows her', async () => {
  for (const turned of [false, true]) for (const kind of ['lie', 'desk'] as const) {
    const fixture = await loadPublicGeneForTargets(), mesh = fixture.mesh;
    try {
      mesh.updateMatrixWorld(true);
      if (turned) childrenFirst(mesh);
      const profile = new StageModelProfile(mesh, { reviewed: true }), rig = buildSleepRig(mesh, slot => profile.bone(slot), profile.profile?.collision, 0)!;
      const pose = placePose(rig, { kind, side: -1, cameraYaw: 0 }), fk = forward(rig, pose.local, pose.centerOffset);
      for (const [i, q] of pose.local) rig.bones[i].bone.quaternion.copy(q);
      rig.bones[rig.slot.center].bone.position.add(pose.centerOffset);
      mesh.updateMatrixWorld(true);
      const shown = new Vector3(), off = (['head', 'wristLeft', 'ankleLeft', 'ankleRight'] as const).map(slot => rig.bones[rig.slot[slot]].bone.getWorldPosition(shown).distanceTo(posedPoint(rig, fk, rig.slot[slot], rig.bones[rig.slot[slot]].rest)));
      assert.ok(Math.max(...off) < 0.02, `${kind}${turned ? ', children first' : ''}: planned ${Math.max(...off).toFixed(2)} units from where she is (she is ${rig.height.toFixed(1)} tall)`);
    } finally { fixture.close(); }
  }
});
