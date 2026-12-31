// I-271 全屏里也能调镜头 (docs/claude/2026-12-23-camera-unbound.md), the page's side: the real cameras (floor-framing.ts, rig.ts), no DOM.
//  1. off, or on with nothing set: the drawn camera is her world's camera, number for number;
//  2. wherever she stands and at every preset: her feet on the floor line while she fits, her crown under the top when she does not, her face
//     always in the picture; what the page reads (her head, her silhouette) lies where the camera draws it;
//  3. she comes near by herself: the camera hands over; she only ever looks bigger, and the close moment has the picture it was made for;
//  4. 60 and 30 frames a second draw the same curve, and nothing jumps (the unexpected step of her face in the picture).
// `CAMERA_VIEW_REPORT=1` prints the numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Matrix4, Vector3 } from 'three';
import { FloorFraming } from '../src/unbound/floor-framing';
import { WorldCamera, aheadOf, nearPlaneFor, pixelsPerUnit } from '../src/unbound/camera';
import { CameraRig } from '../src/unbound/camera-view/rig';
import { PageCamera } from '../src/unbound/camera-view/page';
import { UNITS_PER_M } from '../src/unbound/figure';
import { CAMERA_LIMITS, CAMERA_PRESETS, CalmSpring, NEUTRAL_SETUP, cameraShare, dragPan, dragTurn, isNeutral, parseCameraSetup, presetSetup, wheelZoom, type CameraSetup } from '../shared/unbound/camera-view';
import { framingBand, framingGeometry } from '../shared/unbound/framing/floor';
import { HOME_FEET_MARGIN_DIP, eyeHeightFor, resolvePhysicalScreen, type DisplayFacts } from '../shared/unbound/world';
import type { UnboundWorld } from '../shared/unbound/scene';

const USER: DisplayFacts = { bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 912 }, scaleFactor: 1.875, internal: true };
const REPORT = process.env.CAMERA_VIEW_REPORT === '1', W = USER.bounds.width, H = USER.workArea.height, LINE = USER.workArea.height - HOME_FEET_MARGIN_DIP;
function worldOf(xM = 0.9): UnboundWorld {
  const screen = resolvePhysicalScreen(USER, null), distance = 0.55;
  return { screen, display: USER.bounds, workArea: USER.workArea, window: USER.workArea, mapping: 'physical', viewerDistanceM: distance,
    eyeHeightM: eyeHeightFor(screen, USER, distance, 8), placement: { xM, depthM: 8 } };
}
const HEIGHT = 1.597, FACE = 1.468;
class Page {
  readonly lens = new WorldCamera(); readonly view = new WorldCamera(); readonly rig: CameraRig;
  readonly framing = new FloorFraming(this.lens); readonly world: UnboundWorld;
  frustum; private raw;
  body = { rootM: { x: 0.9, z: -8 }, heightM: HEIGHT, walking: false, sense: undefined as never, head: null as { matrixWorld: Matrix4 } | null };
  constructor(x = 0.9, depth = 8, public heightM = HEIGHT, first: (rig: CameraRig) => void = () => {}, alone = () => true) { this.rig = new CameraRig(this.lens, this.view, undefined, alone); first(this.rig); this.world = worldOf(x); this.body.rootM = { x, z: -depth }; this.body.heightM = heightM; this.raw = this.framing.apply(this.world); this.frustum = this.raw; this.step(0); }
  get faceM() { return this.heightM * FACE / HEIGHT; }
  step(dt: number, x = this.body.rootM.x, depth = -this.body.rootM.z, walking = false): void {
    this.body.rootM = { x, z: -depth }; this.body.walking = walking;
    if (this.framing.step(dt, this.world, depth, this.heightM, this.faceM)) this.raw = this.framing.apply(this.world);
    this.frustum = this.rig.frame(dt, this.raw, this.world, this.body, this.faceM);
  }
  /** Another model in her place. */
  become(heightM: number): void { this.heightM = heightM; this.body.heightM = heightM; }
  settle(seconds = 4, fps = 60): void { for (let i = 0; i < seconds * fps; i++) this.step(1 / fps); }
  at(heightM: number, camera = this.view, side = 0): { x: number; y: number } {
    const p = new Vector3(this.body.rootM.x + side, heightM, this.body.rootM.z).multiplyScalar(UNITS_PER_M).project(camera);
    return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H };
  }
  get tall(): number { return this.at(0).y - this.at(this.heightM).y; }
}
const headAt = (y: number) => ({ matrixWorld: new Matrix4().setPosition(0, y * UNITS_PER_M, 0) });
const near = (a: number, b: number, by: number, say: string) => assert.ok(Math.abs(a - b) <= by, `${say}: ${a.toFixed(3)} vs ${b.toFixed(3)}`);
const unexpected = (xs: readonly number[]) => { let worst = 0; for (let i = 2; i < xs.length; i++) worst = Math.max(worst, Math.abs(xs[i] - 2 * xs[i - 1] + xs[i - 2])); return worst; };
const setup = (patch: Partial<CameraSetup>, size: number): CameraSetup => ({ ...NEUTRAL_SETUP, refSize: size, ...patch });

test('off: one camera, nothing of the feature exists on the page', () => {
  const page = new PageCamera({} as HTMLElement, null, { silhouette: () => [], editing: () => {} }, false);
  assert.equal(page.view, page.lens); assert.equal(page.rig, null); assert.equal(page.editor, null);
  const framing = new FloorFraming(page.lens), f = framing.apply(worldOf());
  assert.equal(page.through(f), f); assert.equal(page.frame(1 / 60, null, worldOf(), null, null, true), null); assert.equal(page.frame(1 / 60, f, worldOf(), null, null, true), f);
  assert.equal(page.distance(5, 5), Infinity); assert.equal(page.busy, false); assert.equal(page.pointer({} as MouseEvent), false); assert.equal(page.wheel({} as WheelEvent), false);
  assert.equal(page.world(f).eye, undefined);
  assert.equal(page.near([{ x: 0, y: 0, z: -50 }, { x: 0, y: 10, z: -50 }], [1]), nearPlaneFor([{ z: -50 }, { z: -50 }], [1], page.lens.position.z));
});

test('on with nothing set: the drawn camera is her world\'s, number for number, wherever she stands', () => {
  const page = new Page();
  for (let i = 0; i < 400; i++) {
    page.step(1 / 60, 0.9 - i * 0.004, 8 - i * 0.018, true);
    assert.deepEqual(page.view.matrixWorld.elements, page.lens.matrixWorld.elements); assert.deepEqual(page.view.projectionMatrix.elements, page.lens.projectionMatrix.elements);
  }
  assert.equal(page.rig.moving, false); assert.ok(page.rig.neutral);
});

test('the presets, three heights, five places: feet on the line while she fits, crown under the top when not, her face in the picture', () => {
  const rows: string[] = [];
  for (const heightM of [1.1, HEIGHT, 1.9]) for (const [x, depth] of [[0.9, 8], [-2.2, 8], [2.6, 10], [0, 5], [-0.4, 3.4]] as const) for (const preset of CAMERA_PRESETS) {
    const page = new Page(x, depth, heightM); page.settle(0.2);
    page.rig.set(presetSetup(preset, page.rig.size)); page.settle();
    const feet = page.at(0), crown = page.at(heightM), face = page.at(page.faceM), top = USER.workArea.height * 0.05;
    const want = preset === 'half' ? 1.75 : preset === 'low' ? 1.4 : 0.92, say = `${preset} ${heightM} m at ${x},${depth}`;
    near(page.rig.shownSize, want, 0.02, `${say}: how big she is`);
    if (want < 0.95) near(feet.y, LINE, 14, `${say}: her feet on the floor line`); else { near(crown.y, top, Math.abs(Math.log(page.rig.target.zoom)) < 0.3 ? 60 : 26, `${say}: her crown under the top`); assert.ok(feet.y > LINE, `${say}: her feet below`); }
    assert.ok(face.x > W * 0.055 && face.x < W * 0.945 && face.y > 0 && face.y < H * 0.92, `${say}: her face in the picture (${face.x.toFixed(0)}, ${face.y.toFixed(0)})`);
    if (heightM === HEIGHT) rows.push(`${say}: tall ${page.tall.toFixed(0)}, feet ${feet.y.toFixed(0)}, crown ${crown.y.toFixed(0)}, face ${face.x.toFixed(0)},${face.y.toFixed(0)}`);
  }
  if (REPORT) console.log(rows.join('\n'));
});

test('zoomed out her feet are still on the line, and she never leaves the picture however she is moved', () => {
  const page = new Page(0, 4); page.settle(0.2);
  page.rig.set(setup({ zoom: 0.5 }, page.rig.size)); page.settle(); near(page.at(0).y, LINE, 1, 'half as big, on the floor');
  for (const panX of [-1.6, 1.6]) for (const panY of [-1.6, 1.6]) for (const zoom of [0.4, 3]) for (const yaw of [0, 100]) {
    page.rig.set(setup({ zoom, yaw, panX, panY, pitch: 45 }, page.rig.size)); page.settle();
    const face = page.at(page.faceM); assert.ok(face.x >= W * 0.055 && face.x <= W * 0.945 && face.y >= H * 0.065 && face.y <= H * 0.905, `${JSON.stringify({ panX, panY, zoom, yaw })}: ${face.x.toFixed(0)}, ${face.y.toFixed(0)}`);
  }
});

test('turned round her: what the page measures ahead and in pixels is where the camera draws it', () => {
  const page = new Page(1.2, 6); page.settle(0.2);
  page.rig.set(setup({ yaw: 60, pitch: 25, zoom: 1.6 }, page.rig.size)); page.settle();
  const p = new Vector3(page.body.rootM.x, FACE, page.body.rootM.z).multiplyScalar(UNITS_PER_M), up = new Vector3(0, 1, 0).applyQuaternion(page.view.quaternion);
  const ahead = aheadOf(page.view, p), px = pixelsPerUnit(page.frustum, H, ahead);
  const a = p.clone().project(page.view), b = p.clone().addScaledVector(up, 1).project(page.view);
  near((b.y - a.y) / 2 * H, px, 0.01, 'pixels per unit at her face');
  near(ahead, p.clone().applyMatrix4(page.view.matrixWorldInverse).z * -1, 1e-6, 'how far ahead');
  assert.equal(aheadOf(page.lens, p), page.lens.position.z - p.z, 'the lens: as before');
});

test('she comes nearer by herself: the picture is handed over, she only ever looks bigger, and the end is the picture the close moment was made for', () => {
  const rows: string[] = [];
  for (const start of [10, 8, 5, 3.2]) for (const preset of [...CAMERA_PRESETS, 'strong'] as const) {
    const page = new Page(0.6, start); page.settle(0.2);
    page.rig.set(preset === 'strong' ? setup({ zoom: 3.2, yaw: 70, pitch: 20, panX: 0.2 }, page.rig.size) : presetSetup(preset, page.rig.size)); page.settle();
    let last = page.rig.shownSize, least = Infinity;
    for (let depth = start; depth > 0.9; depth -= 0.005) { page.step(1 / 60, 0.6 * depth / start, depth, true); const now = page.rig.shownSize; least = Math.min(least, now - last); last = now; }
    assert.ok(least > -1e-9, `${preset} from ${start} m: never smaller while she comes (${least})`);
    if (preset === 'strong') { for (let i = 0; i < 60; i++) page.step(1 / 60, 0, 0.6 - i * 0.01, true); } else for (let i = 0; i < 60; i++) page.step(1 / 60, 0, 0.9 - 0.3 * i / 59, true); // how near a kiss comes; the face station
    rows.push(`${preset} from ${start}: her size ${page.rig.size.toFixed(2)}`);
    for (let i = 0; i < 16; i++) { const e = page.view.projectionMatrix.elements[i], l = page.lens.projectionMatrix.elements[i]; near(e, l, 1e-9, `${preset} from ${start} m, close: element ${i}`); }
    assert.deepEqual(page.view.position.toArray(), page.lens.position.toArray());
    rows.push(`${preset} from ${start} m: ok`);
  }
  const g = framingGeometry(worldOf())!, band = framingBand(g, HEIGHT)!; assert.ok(band.closeDepthM > 0.6);
  assert.equal(cameraShare(0.3, 0.4, 2, 3), 1, 'further away than where it was set: all of it'); assert.equal(cameraShare(0.9, null, 2, 3), 1);
});

test('a step nearer of her own is seen whole: with the camera brought near, she grows in the picture as much as she came', () => {
  for (const start of [2.6, 3.4, 5]) for (const preset of CAMERA_PRESETS) for (const scale of [1.06, 1.3]) {
    const page = new Page(0.6, start); page.settle(0.2); page.rig.set(presetSetup(preset, page.rig.size)); page.settle();
    const size = page.rig.size, shown = page.rig.shownSize; for (let i = 0; i < 240; i++) page.step(1 / 60, 0.6, start / (1 + (scale - 1) * Math.min(1, i / 90)), i < 90);
    const came = page.rig.size / size, seen = page.rig.shownSize / shown; if (REPORT) console.log(preset, start, came.toFixed(3), seen.toFixed(3));
    assert.ok(came > 1 + (scale - 1) * 0.7); assert.ok(seen > came - 0.002 && seen < came * 1.1, `${preset} at ${start} m, came ${came.toFixed(2)}×` + `, seen ${seen.toFixed(3)}×`);
  }
});

test('all the way to her close-up at a walk: her face stays in the picture and moves evenly while the camera hands over', () => {
  for (const fps of [60, 30]) for (const start of [2.6, 3.4, 5]) for (const preset of [null, ...CAMERA_PRESETS]) {
    const page = new Page(0.6, start); page.settle(0.2); if (preset) page.rig.set(presetSetup(preset, page.rig.size)); page.settle();
    const ys: number[] = [], xs: number[] = [], r: number[] = [], speed = 0.9 / fps, from = -page.body.rootM.z;
    for (let i = 0, d = from; d > 0.45; i++) { d -= speed * Math.min(1, i / fps, (d - 0.44) / 0.3 + 0.05); page.step(1 / fps, 0.6 * d / start, d, true); const at = page.at(page.faceM); xs.push(at.x); ys.push(at.y); r.push(page.tall); }
    const row = [unexpected(xs), unexpected(ys), unexpected(r) * 0.12]; if (REPORT) console.log('close-up', fps, start, preset ?? 'plain', row.map(v => v.toFixed(2)).join(' '), 'y', Math.min(...ys).toFixed(0), Math.max(...ys).toFixed(0));
    assert.ok(Math.min(...ys) > 40 && Math.max(...ys) < H * 0.75 && Math.min(...xs) > 0 && Math.max(...xs) < W, `${preset} from ${start} m: ${Math.min(...ys)}..${Math.max(...ys)}`);
    const most = fps === 60 ? 1.5 : 6; assert.ok(row.every(v => v < most), `${preset} from ${start} m at ${fps}: ${row.map(v => v.toFixed(2)).join(' ')}`);
  }
});

test('60 and 30 frames a second draw the same glide, with no jump; a hand that lets go and a new preset on the way start from what is seen', () => {
  const run = (fps: number) => {
    const page = new Page(0.9, 7); page.settle(0.2, fps); const xs: number[] = [], ys: number[] = [], talls: number[] = [];
    const go = (seconds: number) => { for (let i = 0; i < Math.round(seconds * fps); i++) { page.step(1 / fps); const f = page.at(page.faceM); xs.push(f.x); ys.push(f.y); talls.push(page.tall); } };
    page.rig.set(presetSetup('half', page.rig.size)); go(0.4);
    page.rig.rebase(); page.rig.set({ ...presetSetup('low', page.rig.size), yaw: 175 }); go(0.4);
    page.rig.rebase(); page.rig.set({ ...NEUTRAL_SETUP, yaw: -175 }); go(0.5); // the short way round
    page.rig.rebase(); page.rig.set({ ...NEUTRAL_SETUP }); go(6);
    return { xs, ys, talls, page };
  };
  const a = run(60), b = run(30);
  for (let i = 0; i < b.xs.length; i++) { near(a.xs[2 * i + 1], b.xs[i], 0.2, `x at ${i}`); near(a.ys[2 * i + 1], b.ys[i], 0.2, `y at ${i}`); }
  const worst = { x60: unexpected(a.xs), y60: unexpected(a.ys), t60: unexpected(a.talls), x30: unexpected(b.xs), y30: unexpected(b.ys), t30: unexpected(b.talls) };
  if (REPORT) { const y = a.ys, top = y.map((_, i) => i < 2 ? 0 : Math.abs(y[i] - 2 * y[i - 1] + y[i - 2])), at = top.indexOf(Math.max(...top)); console.log(worst, at, y.slice(at - 5, at + 5), a.talls.slice(at - 5, at + 5)); }
  assert.ok(worst.x60 < 4 && worst.y60 < 4 && worst.t60 < 9, JSON.stringify(worst)); assert.ok(worst.x30 < 14 && worst.y30 < 14 && worst.t30 < 30, JSON.stringify(worst));
  assert.ok(a.page.rig.neutral, 'back to normal ends exactly at normal');
  assert.deepEqual(a.page.view.projectionMatrix.elements, a.page.lens.projectionMatrix.elements);
});

test('from one preset to another where she stands near: her face goes one way, it does not swing by her own place', () => {
  for (const depth of [2.6, 3.4, 8]) for (const [from, to] of [['half', 'full'], ['full', 'half'], ['low', 'full']] as const) {
    const page = new Page(0.5, depth); page.settle(0.2); page.rig.set(presetSetup(from, page.rig.size)); page.settle();
    const start = page.at(page.faceM).y, ys = [start]; page.rig.rebase(); page.rig.set(presetSetup(to, page.rig.size));
    for (let i = 0; i < 300; i++) { page.step(1 / 60); ys.push(page.at(page.faceM).y); }
    const lo = Math.min(start, ys.at(-1)!), hi = Math.max(start, ys.at(-1)!); if (REPORT) console.log(from, to, depth, Math.min(...ys) - lo, Math.max(...ys) - hi);
    assert.ok(Math.min(...ys) > lo - 70 && Math.max(...ys) < hi + 20, `${from} → ${to} at ${depth} m: ${lo.toFixed(0)}..${hi.toFixed(0)}, went ${Math.min(...ys).toFixed(0)}..${Math.max(...ys).toFixed(0)}`);
  }
});

test('setting off again after she came nearer: the picture does not change in the frame it is said for where she stands now', () => {
  const page = new Page(0.5, 8); page.settle(0.2);
  page.rig.set(setup({ zoom: 2, yaw: 50, panX: 0.1 }, page.rig.size)); page.settle();
  for (let depth = 8; depth > 4.5; depth -= 0.01) page.step(1 / 60, 0.5, depth, true);
  page.settle(2);
  const before = page.at(page.faceM), tall = page.tall;
  page.rig.rebase(); page.step(0);
  const after = page.at(page.faceM);
  near(after.x, before.x, 1e-6, 'x'); near(after.y, before.y, 1e-6, 'y'); near(page.tall, tall, 1e-6, 'size');
  page.settle(2); near(page.at(page.faceM).x, before.x, 0.01, 'and it stays');
});

test('while she walks she is seen from where she faces her way; standing again the turn is back; both eased', () => {
  for (const fps of [60, 30]) {
    const page = new Page(-1.5, 7); page.settle(0.2); page.rig.set(setup({ yaw: 120 }, page.rig.size)); page.settle();
    const turned = () => 2 * Math.asin(page.view.quaternion.y) * 180 / Math.PI, yaws: number[] = [turned()];
    near(yaws[0], 120, 0.01, 'turned');
    for (let i = 0; i < 2.5 * fps; i++) { page.step(1 / fps, -1.5 + 0.7 * i / fps, 7, true); yaws.push(turned()); }
    assert.ok(Math.abs(yaws.at(-1)!) < 1, 'she walks the way she faces');
    for (let i = 0; i < 3 * fps; i++) { page.step(1 / fps); yaws.push(turned()); }
    near(yaws.at(-1)!, 120, 0.5, 'and back'); assert.ok(unexpected(yaws) < (fps === 60 ? 1 : 3.6), `${unexpected(yaws)}`);
  }
});

test('what was chosen is the picture: another model, or coming out somewhere else, and full length is still full length; with others on stage who is taller stays taller', () => {
  for (const preset of CAMERA_PRESETS) for (const [a, b] of [[1.1, 1.9], [1.9, 1.1], [HEIGHT, 1.7]]) {
    const want = preset === 'half' ? 1.75 : preset === 'low' ? 1.4 : 0.92, page = new Page(0.6, 5, a); page.settle(0.2); page.rig.set(presetSetup(preset, page.rig.size)); page.settle();
    page.become(b); page.step(1 / 60); near(page.rig.shownSize, want, 0.02, `${preset}: ${a} m → ${b} m, at once (nobody sees it)`); page.settle(); near(page.rig.shownSize, want, 0.02, 'and it stays');
    const file = parseCameraSetup(JSON.parse(JSON.stringify(page.rig.kept)))!, next = new Page(-0.4, 3, b, r => r.start(file, true)); near(next.rig.shownSize, want, 0.02, `${preset}: comes out at 3 m`); assert.ok(next.rig.rekept, 'the host hears the numbers for here');
    const beside = new Page(-0.4, 9, b, r => r.start(file, false)); near(Math.log(beside.rig.target.zoom), Math.log(file.zoom), 1e-9, 'one more comes out, far back: the camera on stage stays as it is'); assert.ok(!beside.rig.rekept);
    const two = new Page(0.6, 5, a, () => {}, () => false); two.settle(0.2); two.rig.set(presetSetup(preset, two.rig.size)); two.settle(); two.become(b); two.settle(); near(two.rig.shownSize, want * b / a, 0.03, 'two on stage: as tall as she is');
  }
  const turned = new Page(0.6, 5); turned.settle(0.2); turned.rig.set(setup({ yaw: 40 }, turned.rig.size)); turned.settle(); turned.become(1.1); turned.settle(); assert.equal(turned.rig.target.zoom, 1, 'only turned: as big as she is');
});

test('a preset clicked while she walks to a new place of hers is for there: kept as it is seen', () => {
  const page = new Page(0.6, 6); page.settle(0.2); let last = page.tall;
  for (let i = 1; i <= 240; i++) { page.step(1 / 60, 0.6, 6 - 3 * i / 240, true); if (i === 140) { page.rig.rebase(); page.rig.set(presetSetup('full', page.rig.size), 'full'); } }
  page.settle(3); last = page.tall; page.world.placement.depthM = 3; page.step(1 / 60); near(page.tall, last, 0.5, 'nothing moves when she has arrived'); assert.ok(page.rig.rekept);
  page.settle(); last = page.tall; page.rig.cut(); page.step(1 / 60); near(page.tall, last, 0.5, 'what is kept is what is seen');
});

test('she lies down to sleep with the camera near: the picture goes down with her and up again; a bow, or nothing set, moves nothing', () => {
  for (const fps of [60, 30]) for (const preset of CAMERA_PRESETS) {
    const page = new Page(0.6, 4.2); page.settle(0.2); page.rig.set(presetSetup(preset, page.rig.size)); page.settle(); const before = page.at(FACE).y, ys: number[] = [];
    const head = (to: number, from: number) => { for (let i = 1; i <= 7 * fps; i++) { const k = Math.min(1, i / (2 * fps)), y = from + (to - from) * k * k * (3 - 2 * k); page.body.head = headAt(y * HEIGHT); page.step(1 / fps); ys.push(page.at(y * HEIGHT).y); } };
    head(0.68, 0.87); near(page.at(FACE).y, before, 0.01, `${preset}: a deep bow`); head(0.87, 0.68); ys.length = 0;
    head(0.12, 0.87); const lying = page.at(0.12 * HEIGHT).y; assert.ok(lying > H * 0.2 && lying < H * 0.95 && page.at(0).y < H * 1.02, `${preset} ${fps}: her head at ${lying.toFixed(0)}, the floor at ${page.at(0).y.toFixed(0)} of ${H}`);
    head(0.87, 0.12); near(page.at(FACE).y, before, 0.5, `${preset}: up again`); assert.ok(unexpected(ys) < (fps === 60 ? 5 : 20) && Math.min(...ys) > -10, `${preset} ${fps}: ${unexpected(ys).toFixed(2)} px`);
  }
  const plain = new Page(0.6, 4.2); plain.body.head = headAt(0.2); plain.settle(1); assert.deepEqual(plain.view.projectionMatrix.elements, plain.lens.projectionMatrix.elements); assert.ok(!plain.rig.moving);
});

test('the spring is exact at any frame rate, and what a page or a file says is checked whole', () => {
  const a = new CalmSpring(0), b = new CalmSpring(0); for (let i = 0; i < 60; i++) a.step(1, 5, 1 / 60); b.step(1, 5, 1); near(a.value, b.value, 1e-12, 'one second');
  assert.equal(a.step(1, 5, 0), a.value);
  assert.deepEqual(parseCameraSetup({ zoom: 99, yaw: 540, pitch: -90, panX: 9, panY: -9, refSize: 0.4, extra: 'x' }), { zoom: 12, yaw: -180, pitch: -25, panX: 1.6, panY: -1.6, own: 1, refSize: 0.4 });
  for (const bad of [null, [], 'x', {}, { ...NEUTRAL_SETUP, zoom: 0 }, { ...NEUTRAL_SETUP, yaw: NaN }, { ...NEUTRAL_SETUP, panX: '1' }, { ...NEUTRAL_SETUP, refSize: -1 }]) assert.equal(parseCameraSetup(bad), null, JSON.stringify(bad));
  assert.ok(isNeutral(parseCameraSetup(NEUTRAL_SETUP)!));
  const s = { ...NEUTRAL_SETUP };
  assert.ok(dragTurn(s, -40, 0).yaw === 10 && dragTurn(s, 0, 4000).pitch === CAMERA_LIMITS.pitch[1] && dragTurn(s, NaN, 0) === s, 'the small window\'s directions');
  assert.ok(dragPan(s, 100, -50, 1000).panX === 0.1 && dragPan(s, 100, -50, 1000).panY === -0.05);
  assert.ok(wheelZoom(s, -100, 0.4).zoom > 1 && wheelZoom(s, 100, 0.4).zoom < 1 && wheelZoom({ ...s, zoom: 12 }, -9999, 0.4).zoom === 12);
});
