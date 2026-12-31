// I-291: a pinch takes hold of the hair that is seen, on a model with no hair bone at all, and moves the drawn shape only.
// On the code before 2026-12-23 most of these could not even take hold: it needed a physics bone of the hair's own under the press.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, BufferGeometry, Float32BufferAttribute, Matrix4, MeshBasicMaterial, OrthographicCamera, Skeleton, Mesh, SkinnedMesh, Texture, Vector2, Vector3, Vector4 } from 'three';
import { HairPinch } from '../src/stage/hair-pinch';
import { HairPinchSpring } from '../src/stage/hair-pinch-spring';
import { HairStrands } from '../src/stage/hair-lock';
import { SKULL_H, SKULL_W, measureHead, skullAt } from '../src/stage/head-shape';
import { hairPulled, injectHairPull } from '../src/stage/hair-pull-shader';
import { STAGE_ORDER, addMaterialStage, materialStages, ownCompileHook } from '../src/stage/deform/material-hook';
import { readAlphaPlane, setAlphaReader, texelsOpaque } from '../src/stage/hair-alpha';

const PX = 130, SIZE = 400; // CSS px in a world unit; her head is one wide
type Part = 'face' | 'hair' | 'clip' | 'rim' | 'coat';
const PARTS = ['face', 'hair', 'clip', 'rim', 'coat'] as const;
/** A head (one unit wide, looking to +z), nine locks down its front and sides, hair behind it, a clip on one lock, a coat below. Only a head bone. */
function model({ dense = 1, on = true, brow = 0, curtain = false } = {}) {
  const at: number[] = [], index: Record<Part, number[]> = { face: [], hair: [], clip: [], rim: [], coat: [] }, locks: number[][] = [];
  const sheet = (part: Part, nu: number, nv: number, place: (u: number, v: number) => [number, number, number]) => {
    const first = at.length / 3, own: number[] = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { own.push(at.length / 3); at.push(...place(i / nu, j / nv)); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = first + j * (nu + 1) + i, b = a + nu + 1; index[part].push(a, b, a + 1, a + 1, b, b + 1); }
    return own;
  };
  sheet('face', 16, 16, (u, v) => { const a = (u - .5) * Math.PI, b = (v - .5) * Math.PI; const x = .5 * Math.sin(a) * Math.cos(b); return [x, -.6 * Math.sin(b), .53 * Math.cos(a) * Math.cos(b) * (1 + brow * Math.exp(-((x / .2) ** 2)))]; });
  sheet('hair', 12, 12, (u, v) => { const a = (u - .5) * Math.PI, b = (v - .5) * Math.PI; return [.58 * Math.sin(a) * Math.cos(b), -.7 * Math.sin(b), -.62 * Math.cos(a) * Math.cos(b)]; });
  for (let k = -4; k <= 4; k++) locks.push(sheet('hair', 1, 14 * dense, (u, v) => [k * .1 + (u - .5) * .09, .68 - 1.3 * v, .62]));
  // One more lock that only starts beside her face, under the others.
  const deep = sheet('hair', 1, 10, (u, v) => [.25 + (u - .5) * .06, .1 - .75 * v, .6]);
  // Hair beside her right cheek, cut coarsely, from before her ear to behind her jaw (where her face hides it from the front).
  const beside = curtain ? sheet('hair', 3, 7, (u, v) => { const a = 1.15 + u, r = 1.03 + .12 * u; return [.5 * r * Math.sin(a), .55 - 1.2 * v, .53 * r * Math.cos(a)]; }) : [];
  // Its inner layer: just under her skin there, out of sight behind her jaw.
  const lining = curtain ? sheet('hair', 3, 7, (u, v) => { const a = 1.5 + .45 * u; return [.485 * Math.sin(a) * Math.cos(.5 * v), .2 - .7 * v, .514 * Math.cos(a) * Math.cos(.5 * v)]; }) : [];
  const clip = sheet('clip', 2, 2, (u, v) => [.2 + (u - .5) * .08, .1 + (v - .5) * .08, .65]);
  const rim = sheet('rim', 2, 2, (u, v) => [.2 + (u - .5) * .08, .1 + (v - .5) * .08, .65]);
  const coat = sheet('coat', 4, 4, (u, v) => [(u - .5) * 1.4, -.75 - v, .3]);
  const g = new BufferGeometry(), all = PARTS.flatMap(p => index[p]), n = at.length / 3;
  g.setAttribute('position', new Float32BufferAttribute(at, 3)); g.setIndex(all);
  let from = 0;
  PARTS.forEach((p, i) => { g.addGroup(from, index[p].length, i); from += index[p].length; });
  g.setAttribute('skinIndex', new Float32BufferAttribute(new Float32Array(n * 4), 4));
  g.setAttribute('skinWeight', new Float32BufferAttribute(Float32Array.from({ length: n * 4 }, (_, i) => i % 4 ? 0 : 1), 4));
  const materials = PARTS.map(name => new MeshBasicMaterial({ name, side: 2 }));
  const mesh = new SkinnedMesh(g, materials), head = new Bone(), camera = new OrthographicCamera(-SIZE / 2 / PX, SIZE / 2 / PX, SIZE / 2 / PX, -SIZE / 2 / PX, .1, 12);
  camera.position.z = 4; camera.updateMatrixWorld();
  mesh.add(head); mesh.updateMatrixWorld(true); mesh.bind(new Skeleton([head]));
  let t = 0, enabled = true;
  const view = { width: SIZE, height: SIZE, camera }, tool = on ? new HairPinch(true, () => t) : new HairPinch();
  tool.attach(mesh, head, () => enabled);
  const shift = (i: number) => tool.shift(mesh, i).multiplyScalar(PX);
  return { tool, view, mesh, head, materials, locks, deep, beside, lining, clip, rim, coat, shift, css: (x: number, y: number): [number, number] => [SIZE / 2 + x * PX, SIZE / 2 - y * PX],
    frame: (fps = 60) => { t += 1000 / fps; mesh.updateMatrixWorld(true); tool.afterFrame(view, 1 / fps); }, disable: () => { enabled = false; },
    /** Where a vertex is drawn (CSS px). */
    drawn: (i: number) => { const p = mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld).add(tool.shift(mesh, i)); return new Vector3(SIZE / 2 + p.x * PX, SIZE / 2 - p.y * PX, p.z); },
    everyVertex: () => Array.from({ length: n }, (_, i) => i) };
}
const near = (m: ReturnType<typeof model>, lock: number, v: number) => m.locks[lock][Math.round(v * (m.locks[lock].length / 2 - 1)) * 2];

test('off by default: nothing is taken, shielded or put on her materials', () => {
  const m = model({ on: false });
  assert.equal(m.tool.begin(m.view, ...m.css(0, 0)), null);
  assert.equal(m.tool.blocks(m.view, ...m.css(0, 0)), false);
  assert.ok(m.materials.every(one => materialStages(one) === 0));
});

test('every press on hair that is seen takes hold and the hair there goes with the hand; her face, the gap and the coat are not hair', () => {
  const m = model();
  for (let lock = 0; lock < 9; lock++) for (const y of [.5, .2, -.1, -.4]) {
    const [x, h] = m.css((lock - 4) * .1, y), hold = m.tool.begin(m.view, x, h);
    assert.ok(hold, `lock ${lock} at ${y}`);
    for (let i = 1; i <= 40; i++) { hold.move(x + Math.min(1, i / 12) * 55, h); m.frame(); }
    const moved = Math.max(...m.locks[lock].map(i => m.shift(i).length()));
    assert.ok(moved > (y > .4 ? 12 : 22), `lock ${lock} at ${y} went ${moved.toFixed(1)} px of 55`);
    m.tool.drop();
  }
  assert.equal(m.tool.begin(m.view, ...m.css(0, -1)), null, 'the coat');
  assert.equal(m.tool.begin(m.view, 5, 5), null, 'nothing there');
  assert.equal(model().tool.begin(m.view, NaN, 3), null);
});

test('a lock: rooted where it grows, whole at the hand, less beside it, and only hair (with what sits in it)', () => {
  const m = model(), [x, y] = m.css(.2, -.2), hold = m.tool.begin(m.view, x, y)!;
  hold.move(x + 30, y + 10);
  for (let i = 0; i < 60; i++) m.frame();
  const at = (lock: number, v: number) => m.shift(near(m, lock, v)).length();
  assert.equal(at(6, 0), 0, 'its root stays on her head');
  const along = [0, .2, .4, .65].map(v => at(6, v));
  assert.ok(along.every((d, i) => !i || d > along[i - 1]), `from the root to the hand: ${along}`);
  assert.ok(at(6, 1) >= .9 * at(6, .65), 'its tip hangs from the hand');
  assert.ok(at(6, .34) < .62 * at(6, .68), 'half way down it goes about half as far');
  assert.ok(m.shift(m.deep[0]).length() < 1.5 && m.shift(m.deep[2]).length() < .35 * at(6, .5), 'a lock that starts lower down stays on her head where it starts');
  assert.ok(m.shift(m.deep.at(-1)!).length() > 12, 'and goes along farther down');
  const beside = [6, 7, 8].map(lock => at(lock, .65));
  assert.ok(beside[1] < 1.02 * beside[0] && beside[2] < .9 * beside[0] && beside[1] > beside[2] && beside[1] > .3 * beside[0], `beside it: ${beside}`);
  assert.equal(at(1, .65), 0, 'the other side of her head stays');
  const clip = m.clip.map(i => m.shift(i));
  assert.ok(clip[0].length() > 8, 'the clip goes with the lock it sits on');
  assert.ok(clip.every(one => one.distanceTo(clip[0]) < 1e-5), 'and is not bent');
  assert.ok(m.rim.every((i, k) => m.shift(i).distanceTo(clip[k]) < 1e-6) && materialStages(m.materials[3]) === 1, 'and its rim, a material of its own on the same points');
  assert.ok(m.coat.every(i => m.shift(i).length() === 0));
  assert.equal(materialStages(m.materials[0]), 0); assert.equal(materialStages(m.materials[4]), 0);
});

test('the held place goes to the hand, at any frame rate, and stays with it while she moves', () => {
  const ends = [24, 30, 60, 144].map(fps => {
    const m = model(), [x, y] = m.css(-.3, -.2), hold = m.tool.begin(m.view, x, y)!, id = near(m, 1, .68), was = m.drawn(id);
    hold.move(x - 12, y + 6);
    for (let i = 0; i < fps; i++) m.frame(fps);
    const now = m.drawn(id), went = new Vector3(now.x - was.x, now.y - was.y, 0);
    assert.ok(went.distanceTo(new Vector3(-12, 6, 0)) < 3, `${fps} fps: ${went.x.toFixed(1)}, ${went.y.toFixed(1)}`);
    // She turns her head a little: the hair under the hand does not run off with it.
    const before = m.drawn(id);
    m.head.position.x += .04; for (let i = 0; i < fps; i++) m.frame(fps);
    assert.ok(Math.abs(m.drawn(id).x - before.x) < .45 * .04 * PX, 'her head went, the held hair mostly not');
    return went;
  });
  for (const end of ends) assert.ok(end.distanceTo(ends[2]) < .3);
});

test('how finely a model is cut does not change what goes along', () => {
  const [a, b] = [1, 6].map(dense => { const m = model({ dense }), [x, y] = m.css(.1, .1), hold = m.tool.begin(m.view, x, y)!; hold.move(x + 40, y);
    for (let i = 0; i < 60; i++) m.frame(); return [5, 6, 7].flatMap(lock => [.3, .6, 1].map(v => m.shift(near(m, lock, v)).length())); });
  a.forEach((d, i) => assert.ok(Math.abs(d - b[i]) < 4, `${i}: ${d.toFixed(1)} and ${b[i].toFixed(1)}`));
});

test('her head is measured from her face, whichever side has more hair, however she stands', () => {
  for (const [dense, yaw] of [[1, 0], [6, 0], [6, 2.1]]) {
    const m = model({ dense }); m.head.rotation.y = yaw; m.mesh.updateMatrixWorld(true);
    const e = measureHead([m.mesh], m.head)!.world(m.head, new Matrix4()).elements, width = Math.hypot(e[0], e[1], e[2]);
    assert.ok(Math.abs(width - 1) < .06, `${width}`); assert.ok(new Vector3(e[8], 0, e[10]).normalize().dot(new Vector3(Math.sin(yaw), 0, Math.cos(yaw))) > .98);
    assert.ok(Math.hypot(e[12], e[13], e[14]) < .12);
  }
});

test('how far out her face is, is read from her face in every direction', () => {
  const skull = (brow: number) => { const m = model({ brow }), { skull } = measureHead([m.mesh], m.head)!; return (x: number) => skullAt(skull, new Vector3(x, 0, 1)); };
  const [flat, high] = [skull(0), skull(.3)];
  assert.ok(Math.abs(flat(0) - flat(.8)) < .08, 'a ball is a ball'); assert.ok(high(0) - high(.8) > .18, 'a forehead that stands out is seen');
});

test('nothing goes into her head, however it is drawn across it', () => {
  for (const [dx, dy] of [[-300, 0], [300, 60], [0, 200]]) {
    const m = model(), frame = measureHead([m.mesh], m.head)!, unit = new Matrix4().copy(frame.world(m.head, new Matrix4())).scale(frame.half).invert();
    const far = (i: number, pulled: boolean) => { const p = m.mesh.getVertexPosition(i, new Vector3()).applyMatrix4(m.mesh.matrixWorld); if (pulled) p.add(m.tool.shift(m.mesh, i)); p.applyMatrix4(unit); return p.length() / skullAt(frame.skull, p); };
    m.head.rotation.y = .7; // so the hand, which only goes across the screen, does draw it inward
    m.mesh.updateMatrixWorld(true);
    unit.copy(frame.world(m.head, new Matrix4())).scale(frame.half).invert();
    const base = m.everyVertex().map(i => Math.min(1.06, far(i, false)));
    let taken = 0;
    for (let px = 120; px <= 280; px += 16) {
      const hold = m.tool.begin(m.view, px, 180); if (!hold) continue;
      taken++; hold.move(px + dx, 180 + dy);
      for (let i = 0; i < 30; i++) m.frame();
      m.everyVertex().forEach((id, k) => assert.ok(far(id, true) >= base[k] - .02, `vertex ${id} from ${base[k]} to ${far(id, true)}`));
      m.tool.drop();
    }
    assert.ok(taken > 4);
  }
});

test('hair drawn across her face goes over it, however far out her face is there', () => {
  // The same head with a forehead that stands out a fifth more than a ball would: what lies beside it has to rise on the way.
  const m = model({ brow: .2 }), [x, y] = m.css(-.4, .1), hold = m.tool.begin(m.view, x, y)!, skin = (px: number) => .53 * Math.cos(Math.asin(Math.min(1, px / .5))) * (1 + .2 * Math.exp(-((px / .2) ** 2)));
  hold.move(x + 90, y); for (let i = 0; i < 60; i++) m.frame();
  let over = 0;
  for (const i of m.locks.flat()) { if (m.shift(i).length() < 1e-6) continue; const p = m.drawn(i), px = (p.x - SIZE / 2) / PX, py = (SIZE / 2 - p.y) / PX; if (Math.abs(py) > .12 || Math.abs(px) > .3) continue; over++; assert.ok(p.z > skin(px) * Math.cos(py), `${px.toFixed(2)}: ${p.z.toFixed(3)} behind ${skin(px).toFixed(3)}`); }
  assert.ok(over > 4);
});

test('a clip stays on top of the hair it sits on, wherever that is drawn', () => {
  const m = model(), z = (i: number) => m.drawn(i).z, was = z(m.clip[4]);
  for (const [at, dx] of [[.1, 60], [.3, -60]]) {
    const [x, y] = m.css(at, .1), hold = m.tool.begin(m.view, x, y)!; hold.move(x + dx, y); for (let i = 0; i < 60; i++) m.frame();
    const mine = m.drawn(m.clip[4]), under = m.locks.flat().map(i => m.drawn(i)).filter(p => Math.hypot(p.x - mine.x, p.y - mine.y) < 12);
    assert.ok(mine.z > was + .1, 'nearer to the one who looks'); assert.ok(under.every(p => p.z < mine.z));
    m.tool.drop(); assert.equal(z(m.clip[4]), was);
  }
});

test('let go: it swings back without a jump, and leaves nothing on her', () => {
  for (const fps of [30, 60]) {
    const m = model(), [x, y] = m.css(.4, -.2), hold = m.tool.begin(m.view, x, y)!, id = near(m, 8, .7);
    hold.move(x + 80, y);
    let last = m.shift(id), most = 0, crossed = false;
    const step = () => { m.frame(fps); const now = m.shift(id); most = Math.max(most, now.distanceTo(last)); last = now; };
    for (let i = 0; i < fps; i++) step();
    const out = last.x; hold.release(x + 80, y); hold.release(0, 0); hold.move(0, 0);
    for (let i = 0; i < 4 * fps && m.tool.active; i++) { step(); crossed ||= last.x < -.5; }
    assert.ok(out > 40, `${out}`); assert.ok(crossed, 'it swings past its rest once');
    assert.ok(most < 5.6 * PX * .5 / .33 / fps, `at most ${most.toFixed(1)} px in a frame at ${fps} fps`);
    assert.equal(m.tool.active, false); assert.equal(m.shift(id).length(), 0);
    assert.deepEqual(Object.keys(m.mesh.geometry.attributes).sort(), ['position', 'skinIndex', 'skinWeight']);
  }
});

/** How far in from the outline of her face (1: on it, 0: its middle) hair lies in front of it, at the most. Read all over the triangles, not at their corners only. */
const over = (m: ReturnType<typeof model>, sheet = m.beside) => {
  const p = sheet.map(i => m.drawn(i)), at = new Vector3(), corner = (j: number, i: number) => p[j * 4 + i]; let most = 1;
  for (let j = 0; j < 7; j++) for (let i = 0; i < 3; i++) for (const [a, b, c] of [[corner(j, i), corner(j + 1, i), corner(j, i + 1)], [corner(j, i + 1), corner(j + 1, i), corner(j + 1, i + 1)]])
    for (let k = 0; k <= 12; k++) for (let l = 0; l <= 12 - k; l++) {
      at.set(0, 0, 0).addScaledVector(a, k / 12).addScaledVector(b, l / 12).addScaledVector(c, (12 - k - l) / 12);
      const x = (at.x - SIZE / 2) / PX, y = (SIZE / 2 - at.y) / PX, far = Math.hypot(x / .5, y / .6);
      if (far < 1 && at.z > .53 * Math.sqrt(1 - far * far)) most = Math.min(most, far);
    }
  return most;
};

test('let go beside her cheek: it swings, but none of it is drawn across her cheek on the way back', () => {
  for (const fps of [30, 60]) for (const pull of [20, 80]) for (const height of [-.05, -.35]) {
    const m = model({ curtain: true }), [x, y] = m.css(.52, height), rest = over(m), under = over(m, m.lining), hold = m.tool.begin(m.view, x, y)!;
    assert.ok(hold); hold.move(x + pull, y); for (let i = 0; i < fps; i++) m.frame(fps);
    const tip = m.beside.slice(-4).reduce((a, b) => m.shift(a).x > m.shift(b).x ? a : b);
    assert.ok(m.shift(tip).x > .3 * Math.min(pull, 50), `held: ${m.shift(tip).x.toFixed(1)} px of ${pull}`); hold.release(x + pull, y);
    let worst = 1, through = 1, back = 0, last = m.shift(tip), most = 0;
    for (let i = 0; i < 4 * fps && m.tool.active; i++) { m.frame(fps); worst = Math.min(worst, over(m)); through = Math.min(through, over(m, m.lining)); const now = m.shift(tip); back = Math.min(back, now.x); most = Math.max(most, now.distanceTo(last)); last = now; }
    assert.ok(worst > rest - .03, `${fps} fps, pulled ${pull} px at ${height}: ${rest.toFixed(2)} at rest, ${worst.toFixed(2)} on the way back`);
    assert.ok(under > .97 && through > .97, `what her jaw hides stays behind it: ${under.toFixed(2)}, ${through.toFixed(2)}`);
    assert.ok(back < -.04 * pull, `its end still swings past its rest: ${back.toFixed(1)} px`); assert.ok(most < 5.6 * PX * .5 / .33 / fps, `no jump: ${most.toFixed(1)} px`);
  }
});

test('hair beside her cheek held a little inward stays beside it, drawn far it passes in front of her face, and between the two it does not jump', () => {
  const m = model({ curtain: true }), [x, y] = m.css(.52, -.1), hold = m.tool.begin(m.view, x, y)!, ids = m.beside.filter((_, i) => (i % 4 === 1 || i % 4 === 2) && i > 7 && i < 24);
  const rest = over(m); let last = ids.map(i => m.drawn(i)), most = 0;
  const inside = () => ids.filter(i => { const p = m.drawn(i), far = Math.hypot((p.x - SIZE / 2) / PX / .5, (SIZE / 2 - p.y) / PX / .6); return far < .8 && p.z > .53 * Math.sqrt(1 - far * far); }).length;
  for (let px = 0; px <= 90; px++) {
    hold.move(x - px, y); for (let i = 0; i < 40; i++) m.frame();
    if (px <= 14) assert.ok(over(m) > rest - .04, `${px} px in: ${over(m).toFixed(2)}, ${rest.toFixed(2)} at rest`);
    if (px <= 14) assert.ok(over(m, m.lining) > .97, `${px} px in: what her jaw hides`);
    const now = ids.map(i => m.drawn(i)); now.forEach((p, k) => { most = Math.max(most, Math.hypot(p.x - last[k].x, p.y - last[k].y)); }); last = now;
  }
  assert.ok(inside() > 3, 'across'); assert.ok(most < 8, `${most.toFixed(1)} px for one of the hand's`);
});

test('two locks at once: the barest share of one drawn far does not throw what lies beside her cheek across it', () => {
  // One lock still close to rest beside her cheek, the next one taken and drawn far: a point that goes mostly with the first stays where that puts it.
  const skull = new Float32Array(SKULL_W * SKULL_H).fill(1), head = new Matrix4().makeScale(.5, .5, .5), lining = new Vector3(.465, 0, -.1);
  const moves = [new Vector3(-.03, 0, 0), new Vector3(), new Vector3(-.35, 0, 0), new Vector3()], how = { moves, over: new Vector2(), eye: new Vector4(0, 0, 1, 0), head };
  const at = (other: number) => hairPulled(lining, [1, 0, other, 0], how, skull), alone = at(0);
  assert.ok(alone.z < 0, `alone it stays behind: ${alone.z.toFixed(2)}`);
  let last = alone;
  for (let share = 0; share <= 1.0001; share += .001) { const now = at(share); assert.ok(now.distanceTo(last) < .02, `share ${share.toFixed(3)}: ${now.distanceTo(last).toFixed(3)} from its neighbour`); last = now; }
});

test('caught again while it swings: it goes on from where it is', () => {
  for (const fps of [60, 30, 15]) {
    const m = model(), [x, y] = m.css(.3, -.2), id = near(m, 7, .68), hold = m.tool.begin(m.view, x, y)!;
    hold.move(x + 40, y); for (let i = 0; i < fps; i++) m.frame(fps);
    hold.release(x + 40, y); m.frame(fps); m.frame(fps);
    const was = m.shift(id), now = m.drawn(id), again = m.tool.begin(m.view, now.x, now.y);
    assert.ok(again); m.frame(fps);
    assert.ok(m.shift(id).distanceTo(was) < 700 / fps, `${m.shift(id).distanceTo(was)}`);
    for (let i = 0; i < fps; i++) m.frame(fps);
    assert.ok(m.shift(id).distanceTo(was) < 3, 'held still, it stays there');
  }
});

test('hair drawn as several meshes: while locks are held each of them is told how it goes, also the ones out of reach', () => {
  // A mesh without shares of its own would read (0, 0, 0, 1) for them in the shader: all of it would go with the end of the second lock
  // (One's hairpin slid across her head, 12-23).
  const m = model(), away = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ name: 'hair', side: 2 })), coat = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ name: 'coat' }));
  for (const [mesh, y] of [[away, .4], [coat, -2]] as const) mesh.geometry.setAttribute('position', new Float32BufferAttribute([-.7, y, -.3, -.6, y, -.3, -.65, y - .5, -.3], 3));
  m.head.add(away, coat); m.mesh.updateMatrixWorld(true);
  const tool = new HairPinch(true, () => 0); tool.attach(m.mesh, m.head, () => true);
  assert.equal(materialStages(away.material as MeshBasicMaterial), 1);
  const first = tool.begin(m.view, ...m.css(.4, -.3))!; first.move(300, 300); tool.afterFrame(m.view, 1 / 60);
  assert.deepEqual(tool.unshared, [], 'one lock'); first.cancel(); tool.afterFrame(m.view, 1 / 60);
  const second = tool.begin(m.view, ...m.css(.1, .1)); assert.ok(second); tool.afterFrame(m.view, 1 / 60);
  assert.deepEqual(tool.unshared, [], 'two'); assert.equal(away.geometry.getAttribute('shHairShare').count, 3);
  assert.ok([...away.geometry.getAttribute('shHairShare').array].every(n => n === 0), 'it stays');
  assert.equal(coat.geometry.getAttribute('shHairShare'), undefined, 'what is not drawn with the pull carries nothing');
  tool.clear(); assert.equal(away.geometry.getAttribute('shHairShare'), undefined);
});

test('two locks at most: one held while the last swings back; a third is in the hand but waits for them, and none is thrown to rest', () => {
  const m = model(), go = (x0: number) => { const [x, y] = m.css(x0, -.3), h = m.tool.begin(m.view, x, y); h?.move(x + 30, y); for (let i = 0; i < 10; i++) m.frame(); return h; };
  const a = go(-.4)!, before = m.shift(near(m, 0, .8));
  assert.equal(m.tool.begin(m.view, ...m.css(.4, -.3)), null, 'one hand, one lock');
  a.cancel(); assert.ok(m.shift(near(m, 0, .8)).distanceTo(before) < 1e-9, 'let go, not snapped back');
  const b = go(0)!; assert.ok(b); b.cancel();
  assert.ok(m.shift(near(m, 0, .8)).length() > 0, 'the first is still on its way');
  // On hair still means her hair (not a pull at all of her): held, still, until one of the two is at rest; then it goes to the hand from where it is.
  const [x, y] = m.css(.4, -.3), third = m.tool.begin(m.view, x, y)!, id = near(m, 8, .75); assert.ok(third); third.move(x + 30, y);
  const still = m.shift(near(m, 0, .8)); m.frame(); assert.equal(m.shift(id).length(), 0); assert.ok(m.shift(near(m, 0, .8)).distanceTo(still) < 6, 'the first swings on');
  let last = 0, most = 0; for (let i = 0; i < 150; i++) { m.frame(); const now = m.shift(id).length(); most = Math.max(most, now - last); last = now; }
  assert.ok(last > 20 && third.held(), `${last}`); assert.ok(most < 6, `no jump when it begins: ${most}`);
  third.cancel(); for (let i = 0; i < 300; i++) m.frame(); assert.equal(m.tool.active, false);
  // Let go before its turn came: nothing of it is left.
  go(-.4)!.cancel(); go(0)!.cancel(); const brief = m.tool.begin(m.view, x, y)!; assert.ok(brief); brief.cancel(); m.frame(); assert.equal(brief.held(), false);
  for (let i = 0; i < 300; i++) { m.frame(); assert.ok(m.shift(id).length() < 12); } assert.equal(m.tool.active, false);
});

test('a model with hundreds of small things about her head is read without measuring each against all of her hair', () => {
  const near = HairStrands.prototype as unknown as { apart(p: number, q: number): number }, own = near.apart; let measured = 0;
  near.apart = function (p, q) { measured++; return own.call(this, p, q); };
  try {
    const m = model({ dense: 40 }), pins = Array.from({ length: 300 }, (_, k) => { const a = k * 2.39, y = -.4 + (k % 29) / 36, [x, z] = [Math.sin(a) * .66, Math.cos(a) * .66]; return [x, y, z, x + .03, y, z, x, y + .03, z]; }).flat();
    const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(pins, 3)); m.head.add(new Mesh(g, new MeshBasicMaterial({ name: 'pin', side: 2 }))); m.mesh.updateMatrixWorld(true);
    const meshes = [m.mesh, m.head.children[0] as Mesh], strands = new HairStrands(meshes, m.head, measureHead(meshes, m.head)!); measured = 0; strands.finish();
    assert.ok(measured < 60 * strands.points, `${measured} distances for ${strands.points} points`);
  } finally { near.apart = own; }
});

test('gone at once when she is off screen or the model goes; the hair switch only lets go', () => {
  const m = model(), [x, y] = m.css(.3, -.2), id = near(m, 7, .7), pull = () => { const h = m.tool.begin(m.view, x, y)!; h.move(x + 40, y); for (let i = 0; i < 20; i++) m.frame(); assert.ok(m.shift(id).length() > 10); assert.equal(h.held(), true); return h; };
  const first = pull(); m.tool.drop(); assert.equal(first.held(), false, 'the hand hears of it'); assert.equal(m.shift(id).length(), 0); assert.equal(m.tool.active, false);
  const second = pull(); m.disable(); m.frame(); assert.equal(second.held(), false); assert.ok(m.shift(id).length() > 5);
  for (let i = 0; i < 240; i++) m.frame(); assert.equal(m.tool.active, false);
  assert.equal(m.tool.begin(m.view, x, y), null); assert.equal(m.tool.blocks(m.view, x, y), true, 'it still covers her cheek');
  m.tool.clear();
  assert.ok(m.materials.every(one => materialStages(one) === 0)); assert.equal(m.tool.blocks(m.view, x, y), false);
  assert.deepEqual(Object.keys(m.mesh.geometry.attributes).sort(), ['position', 'skinIndex', 'skinWeight']);
});

test('she goes away under the hand (lies down, walks): it slips out of the hand and swings back; a turn or a lean keeps it', () => {
  for (const [by, stays] of [[.6, true], [2.2, false]] as const) {
    const m = model(), [x, y] = m.css(.3, -.2), hold = m.tool.begin(m.view, x, y)!; hold.move(x + 40, y); for (let i = 0; i < 20; i++) m.frame();
    for (let i = 1; i <= 60; i++) { m.head.position.y = -by * i / 60; m.frame(); }
    assert.equal(hold.held(), stays, `${by} heads`);
    if (!stays) { for (let i = 0; i < 240; i++) m.frame(); assert.equal(m.tool.active, false); }
  }
});

test('a quick press flicks it a little and it settles', () => {
  const m = model(), [x, y] = m.css(.3, -.2), hold = m.tool.begin(m.view, x, y)!;
  m.frame(); hold.release(x, y);
  let most = 0; for (let i = 0; i < 240; i++) { m.frame(); most = Math.max(most, m.shift(near(m, 7, .7)).length()); }
  assert.ok(most > 2 && most < 40, `${most}`); assert.equal(m.tool.active, false);
});

test('the shader: after everything else has placed the vertex, once, and only where it fits', () => {
  const shader = '#include <common>\nvoid main() {\n#include <skinning_vertex>\n#include <project_vertex>\n}', out = injectHairPull(shader)!;
  assert.ok(out.indexOf('shHairMove[0]') > out.indexOf('#include <skinning_vertex>') && out.lastIndexOf('transformed +=') < out.indexOf('#include <project_vertex>'));
  assert.equal(injectHairPull(out), out); assert.equal(injectHairPull('void main() {}'), null);
  assert.ok(STAGE_ORDER.hair < STAGE_ORDER.jelly);
  const material = (model().materials[1]); // what is asked of the material stays its own
  assert.equal(materialStages(material), 1); assert.equal(ownCompileHook(material), new MeshBasicMaterial().onBeforeCompile);
  addMaterialStage(material, { order: 10, hook: p => p, key: p => p }); assert.equal(materialStages(material), 2);
  assert.match(material.customProgramCacheKey(), /soft-hearts-hair-v1/);
});

test('the soft edge of a lock can be held but does not shield her cheek', async () => {
  const plane = { width: 2, height: 2, alpha: Uint8Array.from([160, 160, 160, 160]) } as Parameters<typeof texelsOpaque>[0];
  assert.equal(texelsOpaque(plane, .5, .5, 1, 0), false); assert.equal(texelsOpaque(plane, .5, .5, 1, 0, .5), true);
  assert.equal(texelsOpaque(plane, .5, .5, 1, .8, .5), false, 'cut away by its own alphaTest: not drawn, not held');
  setAlphaReader((_image, width, height) => new Uint8Array(width * height).fill(160));
  try {
    const m = model(), image = { width: 4, height: 4 }, material = m.materials[1], position = m.mesh.geometry.attributes.position;
    m.mesh.geometry.setAttribute('uv', new Float32BufferAttribute(new Float32Array(position.count * 2).fill(.5), 2));
    material.map = new Texture(image as never); material.transparent = true;
    await readAlphaPlane(image);
    const at = m.css(.3, -.2);
    assert.ok(m.tool.begin(m.view, ...at), 'held'); assert.equal(m.tool.blocks(m.view, ...at), false, 'no shield');
  } finally { setAlphaReader(null); }
});

test('hair coloured by its points still shields and is still held once the pull is on its material', () => {
  const m = model(), count = m.mesh.geometry.attributes.position.count, at = m.css(.3, -.2);
  m.mesh.geometry.setAttribute('color', new Float32BufferAttribute(new Float32Array(count * 3).fill(1), 3)); m.materials[1].vertexColors = true;
  assert.equal(materialStages(m.materials[1]), 1);
  assert.equal(m.tool.blocks(m.view, ...at), true); assert.ok(m.tool.begin(m.view, ...at));
});

test('a tap on her hair is judged by how long the events say the button was down', t => {
  for (const [pageMs, heldMs, taps] of [[1000, 80, 1], [0, 1000, 0], [80, undefined, 1]] as const) {
    const m = model(), flicks = t.mock.method(HairPinchSpring.prototype, 'flick');
    const at = m.css(0, -.2), hold = m.tool.begin(m.view, ...at);
    assert.ok(hold, 'took hold');
    for (let time = 0; time < pageMs; time += 1000 / 60) m.frame();
    hold.release(...at, heldMs);
    assert.equal(flicks.mock.callCount(), taps, `page ${pageMs} ms, events ${heldMs} ms`);
    flicks.mock.restore();
  }
});
