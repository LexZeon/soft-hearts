// Finger ownership round 3, step 1 (docs/claude/2026-12-20-finger-ownership.md「第三轮」; Codex T-1910, T-1920): a bone hung alone straight on
// the wrist with a finger joint's name, while that finger's chain runs elsewhere in the hand, is off the chain (HandOwnership.offChain) for every
// reader: the arm reach, the clip players (bonesByOwnName, firstNameMisses), the retarget's by-name route, her daily poses and the profile.
// T-1910: a right thumb 右親指０ → RightThumb1 → 右親指２ beside a bare 右親指１ on the wrist made the whole right hand "names unclear" (48 frames
// of 'missing' on a V); swapping the two names gave a whole hand. Now the whole chain is the thumb whichever bone has the exact name, and the
// bare one is never written, also when it is the only bone of its name (the real middle missing). ui-zh-ok: MMD bone names below
import assert from 'node:assert/strict';
import test from 'node:test';
import { HandOwnership, bonesByOwnName, firstNameMisses, indexedBones, type OwnedBone } from '../shared/foundation/hand-ownership';
import { ownedFingerIndex } from '../shared/actions/retarget-owned-finger';
import { StageModelProfile } from '../src/stage/model-profile';
import { thumbRig, thumbVsign, type ThumbKind } from './helpers/off-chain-thumbs';

const at = (rig: ReturnType<typeof thumbRig>, bone: unknown) => rig.mesh.skeleton.bones.indexOf(bone as never);

test('T-1910: the English-named middle in a whole chain beside a bare 右親指１ on the wrist: the right hand waves, the V turns the real middle only (30 / 60 Hz, both numberings, both orders)', () => {
  for (const start of [0, 1] as const) for (const strayFirst of [false, true]) for (const fps of [30, 60]) {
    const run = thumbVsign(thumbRig(start, 'english-middle', strayFirst), fps), label = `${start}${strayFirst ? ' stray first' : ''} @${fps}`;
    assert.equal(run.built, true, `${label}: the right hand is built (was finger-names-unclear)`);
    assert.deepEqual(run.thumbRows, ['root', 'mid', 'end'], label);
    assert.equal(run.receipt, 'wrote', label);
    assert.ok(run.mid !== 'none' && run.mid.peak > 20 && run.mid.frames > 0, `${label}: the real middle curls (${JSON.stringify(run.mid)})`);
    assert.deepEqual(run.stray, { peak: 0, frames: 0 }, `${label}: the bare one on the wrist is never written`);
  }
});

test('T-1910: the same thumb with the two names swapped (the case that already worked) gives the very same frames', () => {
  for (const fps of [30, 60]) {
    const english = thumbVsign(thumbRig(0, 'english-middle'), fps), complete = thumbVsign(thumbRig(0, 'complete'), fps);
    assert.deepEqual(english.mid, complete.mid);
  }
});

test('T-1920\'s variants: a bare stray beside the chain never counts; two whole chains still tie', () => {
  const expect: Record<ThumbKind, string[] | string> = {
    complete: ['root', 'mid', 'end'], 'english-middle': ['root', 'mid', 'end'], 'same-name': ['root', 'mid', 'end'],
    short: ['root', 'mid'], 'stray-child': ['root', 'mid', 'end'], 'second-stray-index': ['root', 'mid', 'end'],
    'two-chains': 'finger-names-unclear', 'middle-missing': ['root', 'end'],
  };
  for (const start of [0, 1] as const) for (const strayFirst of [false, true]) for (const [kind, want] of Object.entries(expect) as [ThumbKind, string[] | string][]) {
    const run = thumbVsign(thumbRig(start, kind, strayFirst), 30), label = `${start} ${kind}${strayFirst ? ' stray first' : ''}`;
    if (typeof want === 'string') { assert.equal(run.noSide, want, label); continue; }
    assert.deepEqual(run.thumbRows, want, label);
    if (run.stray !== 'none') assert.deepEqual(run.stray, { peak: 0, frames: 0 }, `${label}: the stray is never written`);
  }
});

test('T-1910 last row: the real middle missing, the bare 右親指１ the only bone of its name: off the chain, not written (was 48 frames)', () => {
  for (const start of [0, 1] as const) {
    const rig = thumbRig(start, 'middle-missing'), hands = new HandOwnership(rig.mesh.skeleton.bones), name = '右親指' + '０１２３'[start + 1];
    assert.equal(hands.offChain(rig.stray!), true);
    assert.deepEqual(hands.finger(name, false), { bone: null, ambiguous: false, stray: true }, 'a stray, as one under her chest is');
    assert.equal(hands.finger(name).bone, null);
  }
});

test('the rule itself: a bare joint on the wrist stays when its finger has no chain elsewhere; a bone with a joint of its finger below is never off the chain', () => {
  type Node = { name: string; parent: Node | null };
  const add = (bones: Node[], name: string, parent: Node | null) => { const b = { name, parent }; bones.push(b); return b; };
  const arm = () => { const bones: Node[] = []; const wrist = add(bones, '右手首', add(bones, '右ひじ', add(bones, '右腕', add(bones, '上半身', null)))); return { bones, wrist }; };
  // A hand whose fingers are single bones on the wrist (a simple rig): each is the finger.
  const flat = arm();
  const loose = ['右親指１', '右人指１', '右中指１'].map(name => add(flat.bones, name, flat.wrist));
  const flatHands = new HandOwnership(flat.bones as OwnedBone[]);
  for (const b of loose) { assert.equal(flatHands.offChain(b), false, b.name); assert.equal(flatHands.finger(b.name, false).bone, b, b.name); }
  // Every joint hung loose on the wrist, no chain anywhere: nothing says which is out of place, all stay.
  const loose3 = arm(); const all = ['右人指１', '右人指２', '右人指３'].map(name => add(loose3.bones, name, loose3.wrist));
  const loose3Hands = new HandOwnership(loose3.bones as OwnedBone[]);
  for (const b of all) assert.equal(loose3Hands.offChain(b), false, b.name);
  // A bare 右人指２ on the wrist beside 右人指１ → 右人指３ (the chain skips 2): off the chain; its tip below would keep it on.
  const skip = arm(); const one = add(skip.bones, '右人指１', skip.wrist); add(skip.bones, '右人指３', one); const two = add(skip.bones, '右人指２', skip.wrist);
  assert.equal(new HandOwnership(skip.bones as OwnedBone[]).offChain(two), true);
  add(skip.bones, '右人指先', two);
  assert.equal(new HandOwnership(skip.bones as OwnedBone[]).offChain(two), false, 'a bone of its finger below it: not alone');
  // Codex T-1925's fork: W → 右親指０ alone, W → 右親指１ → 右親指２. The 1 heads the usable short chain and stays; the lone 0 is off it.
  const fork = arm(); const zero = add(fork.bones, '右親指０', fork.wrist), first = add(fork.bones, '右親指１', fork.wrist); add(fork.bones, '右親指２', first);
  const forkHands = new HandOwnership(fork.bones as OwnedBone[]);
  assert.equal(forkHands.offChain(zero), true, 'the lone 0 beside a chain that starts at 1');
  assert.equal(forkHands.offChain(first), false, 'the short chain\'s root is kept');
  assert.equal(forkHands.finger('右親指１', false).bone, first);
  // Not on the wrist itself (under a palm bone): left to the round-2 rule.
  const palm = arm(); const p1 = add(palm.bones, '右人指１', palm.wrist); add(palm.bones, '右人指３', add(palm.bones, 'RightIndex2', p1));
  const under = add(palm.bones, '右人指２', add(palm.bones, 'palm', palm.wrist));
  assert.equal(new HandOwnership(palm.bones as OwnedBone[]).offChain(under), false);
});

test('every reader takes the chain: the clip players\' names, the base mixer\'s first-name binding, the retarget\'s by-name route, the profile', () => {
  // Both names on the thumb: the real middle and the stray carry 右親指１; the stray listed first (three binds the first bone of a name).
  const rig = thumbRig(0, 'same-name', true), bones = rig.mesh.skeleton.bones;
  assert.equal(bonesByOwnName(bones).get('右親指１'), rig.mid, 'the action player and her daily poses bind the real middle');
  assert.equal(firstNameMisses(new HandOwnership(bones)).get('右親指１'), at(rig, rig.mid), 'the base mixer re-binds the track to the real middle by index');
  const profileBones = bones.map(b => ({ name: b.name, parent: bones.indexOf(b.parent as never) }));
  assert.equal(ownedFingerIndex({ bones: profileBones } as never, '右親指１'), at(rig, rig.mid), 'the retarget by name');
  assert.equal(indexedBones(profileBones).length, bones.length);
  for (const kind of ['same-name', 'english-middle', 'middle-missing'] as const) for (const strayFirst of [false, true]) {
    const r = thumbRig(0, kind, strayFirst), profile = new StageModelProfile(r.mesh, { reviewed: false }).profile!;
    const fingers = profile.bones.fingers, label = `${kind}${strayFirst ? ' stray first' : ''}`;
    assert.equal(profile.bones.fingerIssues.some(issue => issue.finger === 'thumbRight'), false, `${label}: the thumb is not left out (${JSON.stringify(profile.bones.fingerIssues)})`);
    assert.equal(fingers.thumb0Right?.index, at(r, r.root), label);
    assert.equal(fingers.thumb1Right?.index, r.mid ? at(r, r.mid) : undefined, `${label}: the middle is the chain's, never the stray`);
    assert.equal(fingers.thumb2Right?.index, at(r, r.end), label);
  }
});
