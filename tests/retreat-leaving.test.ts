// The give and rock-paper-scissors arms say when they are on their way down, as the hand reach's back does (docs/claude/2026-12-15-hold-handoff.md,
// step 5). Before, neither did: started while a speech beat's hand was still up on the same arm, and taken back (withdrawn, taken, the game closed)
// before that hand came down, the arm layer began the performer's aim on the freed hand 333..1133 ms after the retreat had started, and the
// wrist went 190..430 mm off a run without it (bundled Gene, Mumi, One at 30 and 60 fps). With the mark the arm layer begins none of it
// (arm-reach.ts: one on its way down begins nothing), and a hand that already carries it eases it out as before.
// Synthetic skeletons only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Skeleton, SkinnedMesh, SphereGeometry, Uint16BufferAttribute } from 'three';
import { GivePerformance } from '../src/initiative/give-performance';
import { RpsPerformance, rpsStageCue } from '../src/initiative/rps-performance';
import { RpsMatch } from '../shared/initiative/rps-match';

function body() {
  const geometry = new SphereGeometry(1, 16, 12).translate(0, 10, 0);
  const mesh = new SkinnedMesh(geometry), bones: Bone[] = [];
  const add = (parent: Bone | null, name: string, x: number, y: number, z = 0) => {
    const bone = new Bone(); bone.name = name; bone.position.set(x, y, z); (parent ?? mesh).add(bone); bones.push(bone); return bone;
  };
  const chest = add(null, '上半身', 0, 7); // ui-zh-ok: MMD bone names
  add(chest, '頭', 0, 3); // ui-zh-ok: MMD bone names
  for (const [prefix, s] of [['左', 1], ['右', -1]] as const) { // ui-zh-ok: MMD bone names
    const wrist = add(add(add(chest, `${prefix}腕`, s * 1.4, 1), `${prefix}ひじ`, s * 2.5, -0.6), `${prefix}手首`, s * 2.1, -0.5); // ui-zh-ok: MMD bone names
    ['人', '中', '薬', '小'].forEach((finger, i) => { // ui-zh-ok: MMD bone names
      let parent = wrist;
      for (let j = 1; j <= 3; j++) parent = add(parent, `${prefix}${finger}指${j}`, s * (j === 1 ? 0.65 : 0.2), 0, j === 1 ? 0.15 * (1.5 - i) : 0); // ui-zh-ok: MMD bone names
    });
  }
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones));
  return { mesh, dispose: () => geometry.dispose() };
}

for (const how of ['withdrawn', 'taken'] as const) test(`her offer, ${how}: on its way down it says so, and not before`, () => {
  const { mesh, dispose } = body(), give = new GivePerformance(null);
  try {
    give.start({ id: 'g', stage: 'hand', prop: 'snack', playful: false, picture: null, waitMs: 8000 });
    for (let i = 0; i < 120; i++) { give.frame(1 / 60, mesh); const aim = give.armAim(); if (aim) assert.equal(aim.leaving, undefined, `F${i}: reaching out`); }
    assert.ok((give.armAim()?.weight ?? 0) > 0.9, 'out');
    if (how === 'withdrawn') give.withdraw('interrupted'); else assert.equal(give.take(), true);
    let said = false, last = 1;
    for (let i = 0; i < 240; i++) {
      give.frame(1 / 60, mesh);
      const aim = give.armAim();
      if (!aim) break;
      if (aim.leaving) said = true;
      else assert.ok(!said && aim.weight >= last - 1e-9, `F${i}: not on its way down until it is, and then for good`);
      last = aim.weight;
    }
    assert.ok(said, 'the way down is marked');
  } finally { give.dispose(); dispose(); }
});

test('the game\'s raised hand, the game over: on its way down it says so', () => {
  const { mesh, dispose } = body(), rps = new RpsPerformance();
  const match = new RpsMatch({ id: 'a', origin: 'user', habits: null, firstTo: 1, maxRounds: 1, first: { hand: 'paper', intent: 'fair' },
    random: () => 0.9, nonce: () => 'n', style: { readChance: 0, teaseChance: 0 } }, 0);
  try {
    rps.cue(rpsStageCue(match.view(1, null)));
    for (let i = 0; i < 120; i++) { rps.frame(1 / 60, mesh); const aim = rps.armAim(); if (aim) assert.equal(aim.leaving, undefined, `F${i}: up`); }
    assert.ok((rps.armAim()?.weight ?? 0) > 0.9, 'up');
    rps.cue(null);
    rps.frame(1 / 60, mesh);
    const aim = rps.armAim();
    assert.ok(aim && aim.weight > 0.5 && aim.leaving === true, 'the first frame down is marked');
  } finally { dispose(); }
});
