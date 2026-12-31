// Codex T-1888 as regression cases for the round-2 wrist rule (docs/claude/2026-12-20-finger-ownership.md「第二轮」): on the bundled Gene, a
// weightless second wrist B is added in memory (with a child named like the ring root): under the same elbow (the same name, or an alias), or
// under her chest. A side with two wrists under one elbow is unclear and is left alone; the other side, and a side whose twin hangs elsewhere,
// keep their gestures and their greeting. ui-zh-ok: MMD bone names below
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Skeleton, type SkinnedMesh } from 'three';
import { HandOwnership } from '../shared/foundation/hand-ownership';
import { StageModelProfile } from '../src/stage/model-profile';
import { ArmReach } from '../src/unbound/arm-reach';
import { boneNamed, loadModel } from './helpers/finger-owner-rigs';

type Side = 'left' | 'right';
const P: Readonly<Record<Side, string>> = { left: '左', right: '右' }; // ui-zh-ok

/** Adds B (and its child named like the ring root) on `side`: under that side's elbow or under her chest, named `name`. */
function addTwin(mesh: SkinnedMesh, side: Side, where: 'elbow' | 'chest', name: string): Bone[] {
  const parent = boneNamed(mesh, where === 'elbow' ? `${P[side]}ひじ` : '上半身'); // ui-zh-ok
  const b = new Bone(), child = new Bone();
  b.name = name; child.name = `${P[side]}薬指１`; // ui-zh-ok
  b.position.set(side === 'left' ? 1 : -1, 0, 0); child.position.set(side === 'left' ? 0.5 : -0.5, 0, 0);
  parent.add(b); b.add(child);
  const bones = [...mesh.skeleton.bones, b, child];
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones), mesh.bindMatrix);
  return [b, child];
}

// `nameBlocked`: the arm reach still refuses a side whose wrist NAME another bone shares (bone-chain.ts limbChain, T-718), even when the wrist
// itself is found by structure. Round 3 decided to keep it (docs/claude/2026-12-20-finger-ownership.md「第三轮」): a track of that name cannot tell
// the two apart, so the card and the clip players count that side out, and the arm layer agrees (its reason now says the names are unclear).
const CASES: readonly { label: string; twins: [Side, 'elbow' | 'chest', 'same' | 'alias'][]; unclear: Side[]; nameBlocked?: Side[] }[] = [
  { label: 'left: same name under one elbow', twins: [['left', 'elbow', 'same']], unclear: ['left'] },
  { label: 'right: an alias under one elbow', twins: [['right', 'elbow', 'alias']], unclear: ['right'] },
  { label: 'right: the same name under her chest', twins: [['right', 'chest', 'same']], unclear: [], nameBlocked: ['right'] },
  { label: 'both: the same name under each elbow', twins: [['left', 'elbow', 'same'], ['right', 'elbow', 'same']], unclear: ['left', 'right'] },
];

test('T-1888: a side with two wrists under one elbow is left alone; the healthy side and a side whose twin hangs elsewhere still gesture', async () => {
  for (const c of CASES) {
    const { mesh, close } = await loadModel('gene');
    try {
      const real = { left: boneNamed(mesh, '左手首'), right: boneNamed(mesh, '右手首') }; // ui-zh-ok
      const added = c.twins.flatMap(([side, where, naming]) => addTwin(mesh, side, where, naming === 'same' ? `${P[side]}手首` : side === 'left' ? 'LeftHand' : 'RightHand')); // ui-zh-ok
      const hands = new HandOwnership(mesh.skeleton.bones);
      const profile = new StageModelProfile(mesh, { reviewed: false }).profile!;
      const reach = new ArmReach(mesh);
      for (const side of ['left', 'right'] as const) {
        const unclear = c.unclear.includes(side), slot = side === 'left' ? 'wristLeft' : 'wristRight';
        assert.equal(mesh.skeleton.bones.indexOf(hands.wrist(side) as Bone), unclear ? -1 : mesh.skeleton.bones.indexOf(real[side]), `${c.label}: ${side} wrist`); // by index: a failing compare of bones prints the whole skeleton
        assert.equal(hands.wristUnclear(side), unclear, `${c.label}: ${side} unclear`);
        assert.equal(profile.bones.map[slot]?.index ?? null, unclear ? null : mesh.skeleton.bones.indexOf(real[side]), `${c.label}: the check-up's ${side} wrist`);
        assert.equal(reach.can(side, 'wave-small'), !unclear && !c.nameBlocked?.includes(side), `${c.label}: ${side} small wave`);
        assert.ok(!added.includes(hands.finger(`${P[side]}薬指１`).bone as Bone), `${c.label}: ${side} ring is never the twin's child`); // ui-zh-ok
      }
    } finally { close(); }
  }
});
