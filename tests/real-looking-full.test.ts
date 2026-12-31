/**
 * "看"是真的看 in full screen (docs/claude/2026-12-23-real-looking.md): you name a place while she turns to you to answer (E3's address, which
 * holds her look). Found in the real app: she kept looking at you. The place wins, then her eyes come back to you; off, nothing changes.
 * On the page's own frame loop (owner → her face → the idle layer → her frame), the bundled public Gene, 60 and 30 fps.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { UnboundFigure } from '../src/unbound/figure';
import { UnboundIdleLayer, idleWanted } from '../src/unbound/motion/unbound-idle';
import { ProceduralGenerator } from '../src/unbound/motion/procedural';
import { HerOutFace } from '../src/unbound/her/out-face';
import { RealLooking } from '../src/unbound/her/real-looking';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { loadPublicGeneForTargets } from './public-gene-fixture';
import { standClip } from './helpers/unbound-gene';
import { faceView } from './helpers/window-face-fixture';
import { laptopLens } from './helpers/unbound-peek';
import { loadLivelinessForEngine } from '../src/stage';
import { MMD_UNIT_M } from '../shared/unbound/world';

const DEG = 180 / Math.PI, seeded = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
type Shot = { t: number; yaw: number; head: number; blush: number; kind: string | null };
async function run(fps: number, on: boolean, caught = false): Promise<Shot[]> {
  const { mesh, close } = await loadPublicGeneForTargets(), measured = measureWindowModel(mesh, null, true), figure = new UnboundFigure(mesh, { xM: 0, depthM: 3 });
  figure.setClips({ pose: await standClip(mesh), gesture: null, expression: null }, false); figure.setBreath(0.5);
  const idle = new UnboundIdleLayer(async () => null); idle.attach(figure, figure.heightM);
  const her = new HerOutFace(seeded(7)), generator = new ProceduralGenerator(), out: Shot[] = [];
  her.procLife.load(await loadLivelinessForEngine()); // her small motions on, as shipped: without them only a place you name is looked at
  her.attach({ body: figure, mesh, profile: measured.profile, painter: measured.painter, reviewed: true, standard: false, vrm: null, url: 'gene' });
  (her as unknown as { real: RealLooking }).real = new RealLooking(seeded(7), on); her.setMood(faceView({ primary: 'calm', companion: null }));
  const camera = new PerspectiveCamera(24, 16 / 9, 0.1, 400); camera.position.set(0, 1.35 / MMD_UNIT_M, -0.2 / MMD_UNIT_M); camera.lookAt(0, 1.35 / MMD_UNIT_M, -3 / MMD_UNIT_M); camera.updateMatrixWorld(); her.camera = camera;
  const lens = { ...laptopLens(), camera: { x: 0, y: 1.4, z: 0.2 } };
  try {
    for (let k = 0; k <= 8 * fps; k++) {
      const t = k / fps, dt = k ? 1 / fps : 0;
      if (caught && k === fps) her.real.chooser.peekSoon();
      her.realScreen.character = { shy: 98 };
      her.real.set(caught ? { pointer: t > 1.6 ? eyesOf(figure, camera) : { x: 0.9, y: 0.9 }, sights: [] } : { pointer: null, sights: t >= 2 ? [{ id: 'said:1', kind: 'said', x: 0.9, y: 0.7 }] : [] });
      if (figure.sense && !caught) her.wrap(idle.wrap(figure)).setPoseTargets(generator.generate({ intent: { kind: 'address', lens, look: { eyes: 1, head: 1, torso: 1 }, nod: { head: 0.05, neck: 0.02, torso: 0 }, tempo: 'calm' }, t, dt, sense: figure.sense }));
      const faced = her.frame(dt, idle.wrap(figure), { shown: true, adjusting: false, voiced: false, speaking: !caught && t > 2, talking: !caught, walking: figure.walking, nowMs: 1e6 + t * 1000 });
      idle.frame(dt, idleWanted({ performing: true || faced.performing, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' })); figure.frame(dt); mesh.updateMatrixWorld(true);
      const shown = figure.gazeShown; out.push({ t, blush: faced.face?.blush ?? 0, kind: her.real.out.kind, head: shown.head.yaw * DEG, yaw: (shown.head.yaw + shown.eyes.yaw) * DEG });
    }
  } finally { her.attach(null); measured.painter?.dispose(); figure.dispose(); close(); }
  return out;
}

/** Her eyes on the screen (-1..1), where a cursor on her face is. */
function eyesOf(figure: UnboundFigure, camera: PerspectiveCamera): { x: number; y: number } {
  const h = figure.sense?.head; if (!h) return { x: 0.9, y: 0.9 };
  const v = new Vector3(h.x, h.y, h.z).divideScalar(MMD_UNIT_M).project(camera); return { x: v.x, y: v.y };
}

test('full screen: a shy one caught stealing a look goes red there too, not only in the small window', async () => {
  const [now, before] = [await run(30, true, true), await run(30, false, true)], most = (r: Shot[]) => Math.max(...r.map(x => x.blush));
  assert.ok(now.some(x => x.kind === 'aside'), 'caught'); assert.ok(most(now) > most(before) + 0.3, `${most(now)} ${most(before)}`);
});

for (const fps of [60, 30]) test(`full screen, ${fps} fps: a place you name wins over her turning to you to answer, then she comes back to you`, async () => {
  const [now, before] = [await run(fps, true), await run(fps, false)], at = (r: typeof now, a: number, b: number) => { const part = r.filter(x => x.t >= a && x.t < b); return part.reduce((s, x) => s + x.yaw, 0) / part.length; };
  if (process.env.REAL_LOOKING_REPORT === '1') console.log(fps, [1.8, 3.4, 4, 7].map(s => `${s}s ${at(now, s, s + 0.2).toFixed(1)} (was ${at(before, s, s + 0.2).toFixed(1)})`).join(' | '));
  const rest = at(before, 1.5, 2);
  assert.ok(Math.abs(at(now, 3.4, 4) - rest) > 15, 'she looks over there'); assert.ok(Math.abs(at(before, 3.4, 4) - rest) < 4, 'off: she stays on you, as before');
  assert.ok(Math.abs(at(now, 7.4, 8) - at(before, 7.4, 8)) < 4, 'and comes back');
  let step = 0; for (let i = 1; i < now.length; i++) step = Math.max(step, Math.abs(now[i]!.head - now[i - 1]!.head) * fps / 60); assert.ok(step < 2.5, `head ${step.toFixed(2)}° a frame (60 fps)`);
  assert.ok(now.filter(x => x.t < 2).every((x, i) => Math.abs(x.yaw - before[i]!.yaw) < 1e-6), 'nothing named: exactly as before');
});

test('full screen: her page is hidden: no place of the screen stays in it', () => {
  const her = new HerOutFace(seeded(7)), real = new RealLooking(seeded(7), true); (her as unknown as { real: RealLooking }).real = real; (her as unknown as { wasShown: boolean }).wasShown = true;
  real.set({ pointer: null, sights: [{ id: 'theirs:1', kind: 'said', x: -7.31, y: 3.17 }] }); assert.match(JSON.stringify(real), /7\.31/);
  her.frame(1 / 60, { setPoseTargets() {} } as never, { shown: false } as never); assert.doesNotMatch(JSON.stringify(real), /7\.31|3\.17/);
});
