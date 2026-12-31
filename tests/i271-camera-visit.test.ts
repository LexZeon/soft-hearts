// I-271: the user moves the full-screen camera while she is close for a moment (docs/claude/2026-12-23-camera-unbound.md): it obeys at once, and
// when she has walked back it is what it is worth where she stands. Found in the real app: 「全身」 clicked while she peeked at the user left a
// tiny her in the corner once she stood again. `CAMERA_VIEW_REPORT=1` prints the numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { FloorFraming } from '../src/unbound/floor-framing';
import { WorldCamera } from '../src/unbound/camera';
import { CameraRig } from '../src/unbound/camera-view/rig';
import { UNITS_PER_M } from '../src/unbound/figure';
import { CAMERA_PRESETS, NEUTRAL_SETUP, dragPan, dragTurn, isNeutral, parseCameraSetup, presetSetup, settledSetup, wheelZoom, type CameraPreset } from '../shared/unbound/camera-view';
import { eyeHeightFor, resolvePhysicalScreen, type DisplayFacts } from '../shared/unbound/world';
import type { UnboundWorld } from '../shared/unbound/scene';

const USER: DisplayFacts = { bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 912 }, scaleFactor: 1.875, internal: true };
const REPORT = process.env.CAMERA_VIEW_REPORT === '1', W = 1536, H = 912, HEIGHT = 1.597, FACE = 1.468, CLOSE = 0.45;

/** She stands at `depth`; the page as main.ts drives it. */
class Page {
  readonly lens = new WorldCamera(); readonly view = new WorldCamera(); readonly rig = new CameraRig(this.lens, this.view);
  private readonly framing = new FloorFraming(this.lens); private readonly world: UnboundWorld; private raw;
  private readonly body: { rootM: { x: number; z: number }; heightM: number; walking: boolean };
  readonly ys: number[] = []; readonly shown: number[] = [];
  constructor(readonly depth: number, readonly fps = 60) {
    const screen = resolvePhysicalScreen(USER, null);
    this.world = { screen, display: USER.bounds, workArea: USER.workArea, window: USER.workArea, mapping: 'physical', viewerDistanceM: 0.55, eyeHeightM: eyeHeightFor(screen, USER, 0.55, 8), placement: { xM: 0.3, depthM: depth } };
    this.body = { rootM: { x: 0.3, z: -depth }, heightM: HEIGHT, walking: false }; this.raw = this.framing.apply(this.world); this.settle(0.5);
  }
  private step(depth: number, walking: boolean): void {
    this.body.rootM = { x: 0.3 * depth / this.depth, z: -depth }; this.body.walking = walking;
    if (this.framing.step(1 / this.fps, this.world, depth, HEIGHT, FACE)) this.raw = this.framing.apply(this.world);
    this.rig.frame(1 / this.fps, this.raw, this.world, this.body, FACE);
    this.ys.push(this.face().y); this.shown.push(this.rig.shownSize);
  }
  settle(seconds = 4): void { for (let i = 0; i < seconds * this.fps; i++) this.step(-this.body.rootM.z, false); }
  /** A walk with soft ends. */
  walk(to: number, seconds = 2.4): void { const from = -this.body.rootM.z, n = Math.round(seconds * this.fps); for (let i = 1; i <= n; i++) { const u = i / n; this.step(from + (to - from) * u * u * (3 - 2 * u), i < n); } }
  face(): { x: number; y: number } { const p = new Vector3(this.body.rootM.x, FACE, this.body.rootM.z).multiplyScalar(UNITS_PER_M).project(this.view); return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H }; }
  /** As a click in the small panel does (edit.ts pick). */
  pick(what: CameraPreset | 'reset'): void { this.rig.rebase(); this.rig.set(what === 'reset' ? NEUTRAL_SETUP : presetSetup(what, this.rig.size), what === 'reset' ? null : what); }
}
const near = (a: number, b: number, by: number, say: string) => assert.ok(Math.abs(a - b) <= by, `${say}: ${a.toFixed(3)} vs ${b.toFixed(3)}`);
const same = (a: Page, b: Page, say: string) => a.view.projectionMatrix.elements.forEach((v, i) => near(v, b.view.projectionMatrix.elements[i], 2e-3 * Math.max(1, Math.abs(v)), `${say}, element ${i}`));
const unexpected = (xs: readonly number[]) => { let worst = 0; for (let i = 2; i < xs.length; i++) worst = Math.max(worst, Math.abs(xs[i] - 2 * xs[i - 1] + xs[i - 2])); return worst; };

test('a preset chosen while she is close: there at once, and the same preset once she stands again', () => {
  for (const fps of [60, 30]) for (const depth of [2.6, 5]) for (const what of [...CAMERA_PRESETS, 'reset'] as const) {
    const page = new Page(depth, fps), plain = new Page(depth, fps); plain.pick(what); plain.settle();
    page.pick('half'); page.settle(); page.walk(CLOSE); page.settle(0.5); page.pick(what); page.settle();
    if (what !== 'reset') near(page.rig.shownSize, plain.rig.shownSize, 0.03, `${what} at her closest`); else near(page.rig.shownSize, page.rig.size, 1e-6, 'her own picture');
    const from = page.shown.length; page.walk(depth); const back = page.shown.slice(from), ys = page.ys.slice(from); page.settle(3);
    same(page, plain, `${what}, back at ${depth} m`);
    if (what !== 'reset') { const size = plain.rig.shownSize; assert.ok(Math.min(...back) > size * 0.94 && Math.max(...back) < size * 1.06, `${what} from her closest to ${depth} m at ${fps}: the same picture all the way (${Math.min(...back).toFixed(2)}..${Math.max(...back).toFixed(2)}, ${size.toFixed(2)})`); }
    if (REPORT) console.log(what, depth, fps, 'face', unexpected(ys).toFixed(2), 'shown', Math.min(...back).toFixed(2), Math.max(...back).toFixed(2));
    if (what !== 'reset') assert.ok(unexpected(ys) < (fps === 60 ? 0.3 : 1), `${what} ${depth} m ${fps}: ${unexpected(ys)}`);
  }
});

test('opened and closed while she is close, nothing touched: what was set stays what it was', () => {
  const page = new Page(3.4), plain = new Page(3.4); for (const one of [page, plain]) { one.rig.set({ ...presetSetup('half', one.rig.size), yaw: 40 }); one.settle(); }
  page.walk(CLOSE); page.rig.rebase(); const kept = page.rig.kept;
  near(kept.zoom, plain.rig.target.zoom, 1e-9, 'zoom'); near(kept.yaw, 40, 1e-9, 'turn'); assert.equal(kept.own, 0);
  page.settle(1); page.walk(3.4); page.settle(3); same(page, plain, 'she stands again');
  page.walk(CLOSE); const lens = page.lens.projectionMatrix.elements; page.view.projectionMatrix.elements.forEach((v, i) => near(v, lens[i], 1e-6, `her next close moment is her own picture, element ${i}`));
});

test('moved by hand while she is close: turning and moving count where she stands, drawing back never makes a tiny her there', () => {
  const page = new Page(3.4); page.walk(CLOSE); const home = 0.7;
  page.rig.rebase(); page.rig.hold(true); page.rig.set(dragTurn(page.rig.target, -80, 0)); page.rig.set(dragPan(page.rig.target, 91.2, 0, 912));
  near(page.rig.kept.yaw, 20, 1e-9, 'turn'); near(page.rig.kept.panX, 0.1, 1e-9, 'moved'); assert.equal(page.rig.kept.zoom, 1);
  for (let i = 0; i < 40; i++) page.rig.set(wheelZoom(page.rig.target, 100, page.rig.size)); page.rig.hold(false); page.settle();
  const seen = page.rig.shownSize; assert.ok(seen < 0.3, `she is small on the screen as asked (${seen.toFixed(2)})`);
  page.walk(3.4); page.settle(3); assert.ok(page.rig.shownSize >= seen * 0.98, `and not smaller for standing further away (${page.rig.shownSize.toFixed(2)})`);
  assert.deepEqual(parseCameraSetup(page.rig.kept), page.rig.kept, 'what is kept is inside the limits');
  const near2 = settledSetup({ ...NEUTRAL_SETUP, zoom: 2 }, { ...NEUTRAL_SETUP }, { ...NEUTRAL_SETUP, zoom: 0.5 }, 6, home); near(near2.zoom, 2, 1e-9, 'still bigger than her there: what she was there stays');
});

test('another page\'s camera arrives while she is close: it is for where she stands, and nothing jumps', () => {
  const page = new Page(3.4); page.walk(CLOSE); page.pick('full'); page.settle(1);
  const plain = new Page(3.4); plain.pick('low'); plain.settle(); const from = page.ys.length;
  page.rig.adopt(plain.rig.kept); page.settle(3); page.walk(3.4); page.settle(3); same(page, plain, 'as the other page set it');
  assert.ok(unexpected(page.ys.slice(from - 2)) < 6, `${unexpected(page.ys.slice(from - 2))}`);
  page.pick('reset'); page.settle(8); assert.ok(isNeutral(page.rig.kept) && page.rig.neutral);
});
