// Finger ownership round 2, step 2 (docs/claude/2026-12-20-finger-ownership.md「第二轮」): the standard name and an alias in the same hand.
// Codex T-1867 (a helper on the wrist with the standard name was written for 111 frames while the real joint, named in English, stayed still),
// T-1874 (re-binding to "the most complete chain" rescued 5 groups but refused 4 and mis-bound 2 of the 13 that were right), DeepSeek c609 4.2
// (右人指１ and RightIndex1 both on the wrist: the arm reach waved instead of saying the names are unclear). ui-zh-ok: MMD bone names below
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Float32BufferAttribute, Skeleton, SkinnedMesh, SphereGeometry, Uint16BufferAttribute } from 'three';
import { HandOwnership } from '../shared/foundation/hand-ownership';
import { ArmReach } from '../src/unbound/arm-reach';
import { sameWristGroups } from './helpers/same-wrist-groups';

// What the clip players bind for the track, per group (A the real joint, B the bone beside it, - neither). Round 3 (T-1910): B bare on the wrist
// while A's finger chain runs elsewhere is off the chain (HandOwnership.offChain), so the two exact twins (完全重名) now bind A; where only B
// carries the exact name the track still binds nothing (a track is never moved to the alias), the arm reach's alias pass takes A (ALIAS below).
const EXPECTED: Readonly<Record<string, 'A' | 'B' | '-'>> = {
  '薬指1 旁支 主别辅正': '-', '薬指1 旁支 主正辅别': 'A', '薬指1 旁支 唯一': 'A', '薬指1 旁支 完全重名': 'A',
  '薬指1 中介 主别辅正': '-', '薬指1 中介 主正辅别': 'A', '薬指1 缺末 主别辅正': '-', '薬指1 缺末 主正辅别': 'A',
  '薬指1 双链 主别辅正': '-', '薬指1 双链 主正辅别': '-', '薬指1 残主完整辅 主别辅正': '-', '薬指1 残主完整辅 主正辅别': '-',
  '人指2 旁支 主别辅正': '-', '人指2 旁支 主正辅别': 'A', '人指2 旁支 唯一': 'A', '人指2 旁支 完全重名': 'A',
  '人指2 中介 主别辅正': '-', '人指2 中介 主正辅别': 'A', '人指2 缺末 主别辅正': '-', '人指2 缺末 主正辅别': 'A',
  '人指2 双链 主别辅正': '-', '人指2 双链 主正辅别': '-', '人指2 残主完整辅 主别辅正': 'B', '人指2 残主完整辅 主正辅别': '-',
  '人指2 同根分叉 主别辅正': '-', '人指2 同根分叉 主正辅别': 'A',
};
// What they bound before this round (the exact name in the hand won): T-1874's 原样 column, 13 A, 11 B, 2 neither.
const BEFORE = (label: string): 'A' | 'B' | '-' => label.endsWith('完全重名') ? '-' : label.endsWith('主别辅正') ? 'B' : 'A';

test('T-1874\'s 26 groups: a bone that was right is never moved to another; a wrong one is dropped unless the chain itself says it is the finger', () => {
  const groups = sameWristGroups();
  assert.equal(groups.length, 26);
  const tally = { kept: 0, refused: 0, misbound: 0, fixed: 0, stillWrong: 0, gained: 0 };
  for (const g of groups) {
    for (const order of ['as built', 'reversed'] as const) {
      const bones = order === 'as built' ? g.bones : [...g.bones].reverse();
      const bone = new HandOwnership(bones).finger(g.target, false).bone;
      const got = bone === g.a ? 'A' : bone === g.b ? 'B' : bone === null ? '-' : '?';
      assert.equal(got, EXPECTED[g.label], `${g.label} (${order})`);
    }
    const now = EXPECTED[g.label], before = BEFORE(g.label);
    if (before === 'A') { if (now === 'A') tally.kept++; else if (now === '-') tally.refused++; else tally.misbound++; }
    if (before === 'B') { if (now === 'B') tally.stillWrong++; else tally.fixed++; }
    if (before === '-' && now === 'A') tally.gained++;
  }
  // 13 right before: 9 kept, 4 refused (two whole chains, or the real one lost its last joint beside a whole one), none moved to B.
  // 11 wrong before: 10 now write neither, 1 still B (the real index lost its last joint, the helper heads a whole chain: the chain says B).
  // Round 3: the 2 exact twins that bound neither before both rounds now bind A (B bare on the wrist is off the chain).
  assert.deepEqual(tally, { kept: 9, refused: 4, misbound: 0, fixed: 10, stillWrong: 1, gained: 2 });
});

test('the standard name on a bare helper beside the real English-named joint: the helper is never written; the reverse naming: the real joint, as before', () => {
  const g = sameWristGroups().find(row => row.label === '薬指1 旁支 主别辅正')!;
  const hands = new HandOwnership(g.bones);
  assert.equal(hands.finger(g.target, false).bone, null, 'the track names the helper: it is not written (a track never moves to the alias)');
  // Round 3 (T-1910): the helper hangs alone on the wrist while the ring's chain runs from RightRing1: it is off the chain, a stray, not a rival.
  assert.deepEqual(hands.finger(g.target, false), { bone: null, ambiguous: false, stray: true });
  assert.equal(hands.finger(g.target).bone, g.a, 'the arm reach\'s alias pass takes the real joint');
  assert.equal(hands.finger('RightRing1', false).bone, g.a, 'the English name alone is the real joint (no other bone has it)');
});


// Round 3 (Codex T-1910): what the arm reach takes (the exact name, then the alias: bone-lookup.ts boneByNames). Before round 3 it was the
// exact reading in every group (A 9, B 1, neither 16): the bare B on the wrist with the exact name stopped the whole chain beside it.
const ALIAS_NEITHER = new Set(['薬指1 双链 主别辅正', '薬指1 双链 主正辅别', '薬指1 残主完整辅 主别辅正', '薬指1 残主完整辅 主正辅别',
  '人指2 双链 主别辅正', '人指2 双链 主正辅别', '人指2 残主完整辅 主正辅别', '人指2 同根分叉 主别辅正']); // ui-zh-ok
test('round 3: the arm reach takes the whole chain beside a bare bone on the wrist, whichever has the exact name; ties and in-chain rivals stay neither', () => {
  const tally = { A: 0, B: 0, '-': 0 };
  for (const g of sameWristGroups()) for (const bones of [g.bones, [...g.bones].reverse()]) {
    const hands = new HandOwnership(bones), exact = hands.finger(g.target, false).bone;
    const bone = exact ?? hands.finger(g.target).bone, got = bone === g.a ? 'A' : bone === g.b ? 'B' : bone === null ? '-' : '?';
    const want = g.label === '人指2 残主完整辅 主别辅正' ? 'B' : ALIAS_NEITHER.has(g.label) ? '-' : 'A'; // ui-zh-ok: group 23 stays B (T-1918)
    assert.equal(got, want, g.label);
    if (bones === g.bones) tally[got as 'A' | 'B' | '-']++;
  }
  assert.deepEqual(tally, { A: 17, B: 1, '-': 8 });
});

// ---- DeepSeek c609 4.2, ported ---------------------------------------------------------------------------------------------------------
function rigWithTwoIndexRoots(): { mesh: SkinnedMesh; dispose(): void } {
  const geometry = new SphereGeometry(1, 16, 12).translate(0, 10, 0);
  const mesh = new SkinnedMesh(geometry);
  const bones: Bone[] = [];
  const add = (parent: Bone | null, name: string, x: number, y: number, z = 0) => {
    const b = new Bone(); b.name = name; b.position.set(x, y, z); (parent ?? mesh).add(b); bones.push(b); return b;
  };
  const chest = add(null, '上半身', 0, 7); // ui-zh-ok
  add(chest, '頭', 0, 3); // ui-zh-ok
  const jp = { index: '人指', middle: '中指', ring: '薬指', little: '小指' } as const; // ui-zh-ok
  for (const [prefix, s] of [['左', 1], ['右', -1]] as const) { // ui-zh-ok
    const upper = add(chest, `${prefix}腕`, s * 1.4, 1), elbow = add(upper, `${prefix}ひじ`, s * 2.5, -0.6), wrist = add(elbow, `${prefix}手首`, s * 2.1, -0.5); // ui-zh-ok
    for (const key of ['index', 'middle', 'ring', 'little'] as const) add(wrist, `${prefix}${jp[key]}１`, s * 0.65, 0, key === 'index' ? 0.22 : key === 'little' ? -0.22 : 0);
  }
  add(bones.find(b => b.name === '右手首')!, 'RightIndex1', -0.65, 0, 0.22); // ui-zh-ok: a second right index root, by an alias
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones));
  return { mesh, dispose: () => geometry.dispose() };
}

test('c609 4.2: two bones of the right hand reading as the same index joint refuse the hand as unclear names', () => {
  const { mesh, dispose } = rigWithTwoIndexRoots();
  try {
    const reach = new ArmReach(mesh);
    reach.set({ left: null, right: { pose: 'wave-small', weight: 1, wave: 0.5 } });
    reach.advance(1 / 30);
    const receipt = reach.receipts.get('right');
    assert.equal(receipt?.reason, 'finger-names-unclear', `state=${receipt?.state} reason=${receipt?.reason}`);
    assert.equal(reach.can('left', 'wave-small'), true, 'the left hand is untouched');
  } finally { dispose(); }
});
