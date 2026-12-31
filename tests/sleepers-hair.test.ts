/**
 * The hair of an MMD model as she sleeps (src/stage/sleep-hair.ts), as it ships (her own physics there, her hair physics off), with it on, and with no
 * physics at all: it goes over nothing in one frame, lies still, and is as it was once she is up, whatever her night was cut short by.
 * On the page's own frames, some a little early and some late (docs/claude/2026-12-29-springs-for-mmd.md, 「自带物理的模型也不再甩头发」).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { heights } from '../scripts/dev/mmd-spring/height';
import { night } from '../scripts/dev/mmd-spring/night';
import { setGoingToBedOn } from '../shared/behaviors/going-to-bed/knobs';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import { hangsItself } from '../src/stage/mmd-spring';
import { MmdSprings } from '../src/stage/mmd-spring/mmd-springs';
import type { SleepGround } from '../src/stage/sleep-ground';
import { LocalModelPhysics } from '../src/stage/model-physics';
import { growthOf, SLUMP, slumpOf } from '../src/stage/vrm-spring/hair-rest';
import { loadAmmoForTests } from './helpers/ammo-node';
import { asleepPage } from './helpers/unbound-asleep-page';

const DEG = 180 / Math.PI, FPS = 30;
test.after(() => { setGoingToBedOn('way', null); setGoingToBedOn('night', null); });
type Night = Awaited<ReturnType<typeof night>>;
const most = (n: Night, of: 'turn' | 'paced' | 'inHead' | 'under') => Math.max(...Object.values(n.stages).map(s => s[of]));

// Before: 84 to 113 degrees in one frame at any frame rate, and at the desk a lock 80 one way and 80 back all night (100 to 208 degrees in a second).
for (const [kind, pose, way, fps, turn, still, inHead] of [
  ['Gene', 'side', 'off', 30, 17, 12, 1.5], ['Gene', 'desk', 'off', 30, 26, 10, 1.5], ['Mumi', 'side', 'off', 30, 21, 8, 1.5], ['Mumi', 'desk', 'off', 30, 28, 12, 2.5],
  ['Gene', 'desk', 'off', 60, 16, 14, 1.5], ['Gene', 'desk', 'off', 'uneven', 30, 10, 1.5], ['Gene', 'side', 'stiff', 30, 17, 12, 1.5], ['Gene', 'desk', 'own', 30, 27, 10, 2.2], ['Mumi', 'side', 'own', 30, 20, 12, 3.2],
] as const) test(`${kind}, ${pose}, ${way === 'off' ? 'as she ships' : way === 'own' ? 'her own hair physics on' : 'no physics at all'}, ${fps === 'uneven' ? 'frames of any length' : `${fps} fps`}`, async () => {
  const n = await night(kind, pose, way, fps), said = JSON.stringify(n.stages);
  assert.match(n.choice, new RegExp(pose));
  assert.ok(most(n, fps === 'uneven' ? 'paced' : 'turn') < turn, `no lock turns further in one frame: ${said}`);
  assert.ok(n.stages.asleep.turn < 1, `asleep: ${said}`);
  assert.ok(n.stillMost < still, `asleep nothing trembles: ${n.stillMost} deg in a second, ${n.stillAt}`);
  assert.ok(most(n, 'inHead') < inHead, `not in her head: ${said}`);
});

/** Her page, and what her hair does on it: how far a lock turns in one frame (a long one counted as the time it takes), and how far it is from how it stood. */
async function bed(kind: 'Gene' | 'Mumi', physics: 'off' | 'own' = 'off', pose: 'side' | 'desk' = 'side') {
  setGoingToBedOn('way', true); setGoingToBedOn('night', true);
  const page = await asleepPage(kind, 'laptop', { depthM: 4.4, bed: [pose, 'side'] }), mesh = page.figure.mesh as SkinnedMesh, own = MmdSprings.hairOf(mesh)!, hair: Bone[] = own.bones().length ? [...own.bones()] : own.rig.chains.flatMap(chain => chain.joints.map(joint => joint.bone)); own.dispose();
  if (physics === 'own') page.figure.attachPhysics(new LocalModelPhysics(mesh, await loadAmmoForTests(), normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 0.65 }, chest: { enabled: false, strength: 1 }, quality: 'standard' })));
  const stood = hair.map(bone => bone.quaternion.clone()); let was: Quaternion[] = [], frames = 0;
  const run = (phase: 'awake' | 'falling-asleep' | 'asleep', seconds: number) => { let turn = 0, at = '';
    for (let i = 0; i < seconds * FPS; i++) { const long = [0.6, 1, 1, 1.9, 0.8, 1.1][frames++ % 6]; page.frame(phase, long / FPS); hair.forEach((bone, k) => { const by = was.length ? bone.quaternion.angleTo(was[k]) * DEG / Math.max(1, long) : 0; if (by > turn) { turn = by; at = `${bone.name} ${phase} +${(i / FPS).toFixed(1)}s`; } }); was = hair.map(bone => bone.quaternion.clone()); }
    return { turn, at }; };
  const off = () => Math.max(...hair.map((bone, k) => bone.quaternion.angleTo(stood[k]) * DEG));
  return { page, mesh, hair, run, off };
}

for (const seconds of [4, 9, 12.5, 21]) test(`called up ${seconds} s into going to bed, on frames of any length, her hair goes back to how it stood`, async () => {
  const { page, run, off } = await bed('Gene'); run('awake', 1);
  const down = run('falling-asleep', seconds), up = run('awake', 12);
  page.close(); assert.ok(down.turn < 30 && up.turn < 30, JSON.stringify({ down, up })); assert.ok(off() < 0.01, `${off()} deg left`);
});

test('carried off to somewhere else as she sleeps: it rides along, and is as it was once she stands', async () => {
  const { page, run, off } = await bed('Mumi'); run('awake', 1); run('falling-asleep', 20); run('asleep', 2);
  page.home.xM += 0.5; page.home.depthM += 1; page.figure.changeFloor(page.home); const moved = run('asleep', 2), up = run('awake', 14);
  page.close(); assert.ok(moved.turn < 36 && up.turn < 30, /* picked up and laid down anew in half a second; 90 before */ JSON.stringify({ moved, up })); assert.ok(off() < 0.01, `${off()} deg left`);
});

test('a night that ends at once (another model, the window taken from her) leaves no lock behind', async () => {
  const { page, hair, off, run, mesh } = await bed('Gene'); run('awake', 1); run('falling-asleep', 20); assert.ok(off() > 15, 'her hair hangs'); assert.equal(hangsItself(mesh).size, 0, 'no other layer is told to leave it alone');
  const layer = MmdSprings.hairOf(mesh)!; assert.ok(layer.rig.chains.length && layer.rig.chains.every(chain => chain.fromHead) && layer.found.every(chain => chain.kind === 'hair'), 'only her hair: her clothes stay with her own physics'); layer.dispose();
  page.her.sleep.sleep.attach(null); page.figure.frame(1 / FPS); assert.ok(off() < 0.01, `${off()} deg left on ${hair.length} bones`); page.close();
});

// Drawn vertices against her drawn skull. At the desk a bob stood 4.7 cm over her skull, short ends 3.1, the cut of a head held up.
// `seen`: her ear came through as a hole in her hair (3.3 to 7.6 cm2 at the desk); Gene's is outside hers.
for (const [kind, pose, way, most, seen] of [['Gene', 'desk', 'off', 1.5, 4.5], ['Mumi', 'desk', 'off', 1.5, 2], ['Mumi', 'desk', 'own', 1.5, 2], ['Gene', 'side', 'off', 1.5, 4.5], ['Mumi', 'side', 'own', 1.5, 1], ['Mumi', 'side', 'off', 2 /* one lock behind her, hanging down toward the pillow */, 1], ['Mumi', 'desk', 'spring', 1.5, 2]] as const) test(`${kind}, ${pose}, ${way === 'off' ? 'as she ships' : way === 'own' ? 'her own hair physics on' : 'the guessed springs on'}: asleep the hair behind her face lies on her head as thick as it is standing`, async () => {
  const { locks, crest, bare, choice } = await heights(kind, pose, way), said = JSON.stringify({ locks, crest, bare });
  assert.match(choice, new RegExp(pose)); assert.ok(locks.length >= 5, said);
  for (const { name, stood, lies } of locks) assert.ok(lies < stood + most, `${name}: ${said}`);
  assert.ok(crest.lies < crest.stood + 0.5, `no lump on it: ${said}`); assert.ok(bare < seen, `no hole in it: ${said}`);
});

test('a lock gives in only where it has come round to the top of her head, bit by bit, and her fringe not at all', () => {
  const upright = new Quaternion(), skull = new Vector3(0, 1.4, 0), at = (x: number, y: number, z: number) => growthOf(new Vector3(x, 1.4 + y, z), skull, upright)!;
  const down = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2), side = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2); // on her face; on the side of her head at -x
  const nape = at(0, 0, -0.1), ear = at(0.1, 0, 0.02), under = at(-0.1, 0, 0), fringe = at(0.03, 0.05, 0.1);
  assert.equal(slumpOf(nape, down), SLUMP); assert.equal(slumpOf(nape, upright), 0); assert.equal(slumpOf(ear, side), SLUMP); assert.equal(slumpOf(under, side), 0);
  for (let i = 0, was = 0; i <= 90; i++) { const now = slumpOf(nape, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), i * Math.PI / 180)); assert.ok(now >= was && now - was < 0.03, `${i} deg`); was = now; }
  for (const turn of [down, side, down.clone().invert(), side.clone().invert()]) assert.equal(slumpOf(fringe, turn), 0);
});

test('the layer stays while a lock still hangs, however long ago she was on her way to bed', async () => {
  const { page, run } = await bed('Gene'); run('awake', 1); run('falling-asleep', 20);
  const ground = (page.her.sleep.sleep as unknown as { ground: SleepGround }).ground; for (let i = 0; i < 3 * FPS; i++) ground.frame(1 / FPS, page.scene, false, 1, [], () => {});
  assert.ok(ground.shows, 'let go now it would fall back in one frame'); page.close();
});

test('asleep for long, turning and stirring, with her hair physics on: nothing jumps', async () => {
  const { page, run } = await bed('Mumi', 'own'); (page.her.sleep.sleep as unknown as { setHabit(value: number): void }).setHabit(100); run('awake', 1); run('falling-asleep', 20);
  const long = run('asleep', 150); page.close(); assert.ok(long.turn < 17, JSON.stringify(long)); // 151 before, as she turned
});
