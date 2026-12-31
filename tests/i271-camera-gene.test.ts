// I-271 (docs/claude/2026-12-23-camera-unbound.md): the bundled public Gene walks in the real frame loop (figure.ts, floor-framing.ts, rig.ts) with the
// user's camera set: her head bone's place in the picture has no jump the camera adds, at 60 and 30 frames a second; she looks at where the
// camera is; her body in the world is where it would be without it. `CAMERA_VIEW_REPORT=1` prints the numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { geneFigure } from './helpers/unbound-gene';
import { FloorFraming } from '../src/unbound/floor-framing';
import { PageCamera } from '../src/unbound/camera-view/page';
import { CameraRig } from '../src/unbound/camera-view/rig';
import { WorldCamera } from '../src/unbound/camera';
import { ProceduralGenerator } from '../src/unbound/motion/procedural';
import { lensView } from '../src/unbound/motion/lens-align';
import { NEUTRAL_SETUP, presetSetup, type CameraSetup } from '../shared/unbound/camera-view';
import { eyeHeightFor, resolvePhysicalScreen, type DisplayFacts } from '../shared/unbound/world';
import type { UnboundWorld } from '../shared/unbound/scene';

const USER: DisplayFacts = { bounds: { x: 0, y: 0, width: 1536, height: 960 }, workArea: { x: 0, y: 0, width: 1536, height: 912 }, scaleFactor: 2.5, internal: true };
const screen = resolvePhysicalScreen(USER, null);
const world: UnboundWorld = { screen, display: USER.bounds, workArea: USER.workArea, window: USER.workArea, mapping: 'physical', viewerDistanceM: 0.55, eyeHeightM: eyeHeightFor(screen, USER, 0.55), placement: { xM: 0.9, depthM: 8 } };

async function walk(fps: number, setup: ((size: number) => CameraSetup) | null) {
  const { figure, fixture } = await geneFigure({ xM: 0.9, depthM: 8 }), lens = new WorldCamera(), view = new WorldCamera(), rig = new CameraRig(lens, view), framing = new FloorFraming(lens);
  try {
    figure.setGait({ speedMps: 1.2, stepLengthM: 0.4 });
    let raw = framing.apply(world); const head = fixture.mesh.skeleton.bones.find(b => b.name === '頭')!, at = new Vector3(), xs: number[] = [], ys: number[] = [], roots: number[] = [];
    for (let i = 0, dt = 1 / fps; i < fps * 9; i++) {
      if (i === fps) { if (setup) rig.set(setup(rig.size)); }
      if (i === 4 * fps) figure.followTo({ x: 0.2, z: -4.5 });
      figure.frame(i ? dt : 0); raw = framing.follow(i ? dt : 0, world, figure) ?? raw; rig.frame(i ? dt : 0, raw, world, figure, framing.faceHeightM);
      head.getWorldPosition(at).project(view); xs.push((at.x + 1) / 2 * 1536); ys.push((1 - at.y) / 2 * 912); roots.push(figure.rootM.z);
    }
    return { xs, ys, roots, size: rig.shownSize };
  } finally { figure.dispose(); fixture.close(); }
}
const unexpected = (xs: readonly number[], from: number) => { let worst = 0; for (let i = from + 2; i < xs.length; i++) worst = Math.max(worst, Math.abs(xs[i] - 2 * xs[i - 1] + xs[i - 2])); return worst; };

test('Gene walks nearer with the camera set: what the camera adds to her head\'s steps in the picture is what its own size makes of them', async () => {
  for (const fps of [60, 30]) {
    const plain = await walk(fps, null), half = await walk(fps, size => presetSetup('half', size)), side = await walk(fps, size => ({ ...NEUTRAL_SETUP, yaw: 60, refSize: size }));
    assert.deepEqual(half.roots, plain.roots, 'her walk in the world is her own'); assert.deepEqual(side.roots, plain.roots);
    const from = Math.round(3.9 * fps), row = (r: typeof plain) => ({ x: +unexpected(r.xs, from).toFixed(2), y: +unexpected(r.ys, from).toFixed(2) }), rows = { plain: row(plain), half: row(half), side: row(side) };
    if (process.env.CAMERA_VIEW_REPORT === '1') console.log(fps, JSON.stringify(rows), plain.size.toFixed(2), half.size.toFixed(2));
    const most = 1.75 / 0.5 * 1.35; // half: she is drawn that much bigger than by herself at 8 m, and so are her own steps
    assert.ok(rows.half.x <= rows.plain.x * most + 0.3 && rows.half.y <= rows.plain.y * most + 0.3, `half ${fps}: ${JSON.stringify(rows)}`);
    assert.ok(rows.side.x <= rows.plain.x * 2 + (fps === 60 ? 1 : 4) && rows.side.y <= rows.plain.y * 1.3 + 0.3, `side ${fps}: ${JSON.stringify(rows)}`);
  }
});

test('she looks at where the camera is: turned to her side, her eyes go that way; not set, exactly as before', () => {
  const page = new PageCamera({ ownerDocument: { createElement: () => ({ append() {}, classList: { add() {}, remove() {} }, style: {} }) }, append() {} } as unknown as HTMLElement, null, { silhouette: () => [], editing: () => {} }, true);
  const framing = new FloorFraming(page.lens), raw = framing.apply(world), figure = { rootM: { x: 0.9, z: -8 }, heightM: 1.6, walking: false }, look = (lens: ReturnType<PageCamera['world']>) =>
    (new ProceduralGenerator() as unknown as { look(lens: unknown, sense: unknown): { eyes: { yaw: number } } }).look(lens, { head: { x: 0.9, y: 1.45, z: -8 }, root: { heading: 0 } }).eyes.yaw;
  let f = page.frame(0, raw, world, figure, 1.45, true)!;
  const k = 10, plain = lensView({ x: page.lens.position.x / k, y: page.lens.position.y / k, z: page.lens.position.z / k }, raw);
  assert.equal(page.world(f).eye, undefined); assert.equal(look(page.world(f)), look(page.world(raw))); assert.deepEqual(page.world(f).axis, plain.axis);
  page.rig!.start({ ...NEUTRAL_SETUP, yaw: 40, refSize: page.rig!.size }, false); f = page.frame(1 / 60, null, world, figure, 1.45, true)!;
  assert.ok(Math.abs(look(page.world(f)) - look({ ...page.world(f), eye: undefined })) > 0.5, 'her eyes come round'); assert.deepEqual(page.world(f).axis, plain.axis, 'where she walks: unchanged');
});
