// I-128 compare films: columns of the same model side by side, each her own full-screen body (UnboundFigure, the learned idle under it, her
// real hair physics or a VRM's springs) with the real door for her body words (src/unbound/body-acts/port.ts), drawn and encoded in a
// headless page (./capture.mjs). A column without acts is "before": the switch off, she just stands. Numbers are read from the drawn bones.
import * as T from 'three';
import { DEFAULT_MODEL_PHYSICS, normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import { DEFAULT_MOOD_PARAMETERS, createMoodState, getMoodSnapshot, type MoodValues } from '../../../shared/foundation/mood';
import type { MoodView } from '../../../shared/mood';
import { eyeHeightFor } from '../../../shared/unbound/world';
import { fileOrderRenderer } from '../../../src/foundation/draw-order';
import { addStageLights } from '../../../src/stage/model-loading';
import { loadAmmo } from '../../../src/stage/ammo-runtime';
import { LocalModelPhysics } from '../../../src/stage/model-physics';
import { bodyActPort } from '../../../src/unbound/body-acts/port';
import { WorldCamera, applyWorldCamera, placeholderWorld } from '../../../src/unbound/camera';
import { UNITS_PER_M, UnboundFigure, loadClip, loadModel } from '../../../src/unbound/figure';
import { StandardBody } from '../../../src/unbound/model/standard-body';
import { loadFigureBody } from '../../../src/unbound/model/figure-body';
import { createBundledIdle, loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { UnboundIdleLayer, idleWanted } from '../../../src/unbound/motion/unbound-idle';
import { measureWindowModel } from '../../../src/unbound/window-mode/window-model';
import { webm, type Chunk } from '../i292-standing/webm';

const STAND = '/mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd';
const idle = loadBundledIdle(`${location.origin}/src/unbound/index.html`);

export interface FilmMood { levels?: Partial<MoodValues>; A?: number; longing?: number; boredom?: number }
export interface FilmColumn { title: string; mood?: FilmMood; acts: { t: number; spin?: true; point?: [number, number] }[] }
export interface FilmAsk {
  url: string; reviewed: boolean; columns: FilmColumn[]; seconds: number; fps: number; w: number; h: number; bitrate: number;
  /** 'body': the same eye, only the part of the screen she stands in (m across at her place); 'screen': your whole screen. */
  view: 'body' | 'screen'; widthM?: number; aimM?: number; xM?: number; depthM?: number;
  /** Your screen's glass, m (absent: the 34 cm laptop). */
  screen?: [widthM: number, heightM: number]; stills?: number[]; physics?: boolean;
}

function viewOf(over: FilmMood = {}): MoodView {
  const parameters = structuredClone(DEFAULT_MOOD_PARAMETERS), values = { ...parameters.baseline };
  for (const c of Object.keys(over.levels ?? {}) as (keyof MoodValues)[]) { const l = over.levels![c]!, b = values[c]; values[c] = l >= 0 ? b + (100 - b) * l / 100 : b + b * l / 100; }
  return { characterId: 'film', token: 't', revision: 1, developerMode: false, expressions: true, parameters, gesture: null, fatigue: { A: over.A ?? 0.25 },
    snapshot: { ...getMoodSnapshot(createMoodState(0)), values, longing: over.longing ?? 0, boredom: over.boredom ?? 0 } } as unknown as MoodView;
}

async function column(ask: FilmAsk, c: FilmColumn) {
  const { mesh, textures, standard } = await loadFigureBody(ask.url, url => loadModel(url));
  const measured = measureWindowModel(mesh, standard ?? null, ask.reviewed), scene = new T.Scene();
  scene.background = new T.Color('#dfe1dc'); addStageLights(scene);
  const figure = new UnboundFigure(mesh, { xM: ask.xM ?? 0.9, depthM: ask.depthM ?? 8 });
  figure.setBreath(0.5);
  figure.setClips({ pose: await loadClip(STAND, mesh, measured.transform), gesture: null, expression: null }, false);
  await Promise.race([textures, new Promise(r => setTimeout(r, 15_000))]);
  const layer = new UnboundIdleLayer(async (heightM: number) => createBundledIdle(heightM, await idle, 7));
  layer.attach(figure, figure.heightM); scene.add(mesh);
  const camera = new WorldCamera(), world = placeholderWorld(1440, ask.screen ? Math.round(1440 * ask.screen[1] / ask.screen[0]) : 900);
  world.placement = { xM: ask.xM ?? 0.9, depthM: ask.depthM ?? 8 };
  if (ask.screen) world.screen = { ...world.screen, widthM: ask.screen[0], heightM: ask.screen[1] };
  world.eyeHeightM = eyeHeightFor(world.screen, { workArea: world.workArea, bounds: world.display } as never, world.viewerDistanceM);
  applyWorldCamera(camera, world);
  figure.faceToward({ x: 0, z: world.viewerDistanceM });
  const floor = new T.Mesh(new T.CircleGeometry(1.3 * UNITS_PER_M, 64), new T.MeshBasicMaterial({ color: '#d0d3cb' })); floor.rotation.x = -Math.PI / 2; floor.position.set(world.placement.xM * UNITS_PER_M, 0, -world.placement.depthM * UNITS_PER_M); scene.add(floor);
  let cam: T.PerspectiveCamera = camera;
  if (ask.view === 'body') { // the same eye, a narrower look at her
    const eye = camera.position, at = new T.Vector3(world.placement.xM * UNITS_PER_M, (ask.aimM ?? figure.heightM * 0.5) * UNITS_PER_M, -world.placement.depthM * UNITS_PER_M), away = eye.distanceTo(at), wide = (ask.widthM ?? 1.5) * UNITS_PER_M;
    cam = new T.PerspectiveCamera(2 * Math.atan(wide * ask.h / ask.w / 2 / away) * 180 / Math.PI, ask.w / ask.h, 1, 400); cam.position.copy(eye); cam.lookAt(at); cam.updateMatrixWorld(true);
  }
  // Her hair as the settings page turns it on (default strength); a VRM's own springs come with its body.
  const settings = normalizeModelPhysicsSettings({ ...DEFAULT_MODEL_PHYSICS, hair: { ...DEFAULT_MODEL_PHYSICS.hair, enabled: true }, chest: { ...DEFAULT_MODEL_PHYSICS.chest, enabled: true } } as never);
  StandardBody.ofMesh(mesh)?.configurePhysics(settings);
  if (ask.physics !== false && !standard) figure.attachPhysics(new LocalModelPhysics(mesh, await loadAmmo(), settings));
  const port = bodyActPort(() => figure, camera);
  port.mood(viewOf(c.mood));
  const watch = watcher(mesh);
  return { c, scene, cam, camera, figure, port, layer, standard: standard ?? null, mesh, watch, close: () => { figure.dispose(); standard?.dispose(); } };
}

/** What the drawn body did: the biggest step of any bone per frame, the longest any bone got from its parent against its rest, a planted toe's drift. */
function watcher(mesh: T.SkinnedMesh) {
  const bones = mesh.skeleton.bones, now = bones.map(() => new T.Vector3()), was = bones.map(() => new T.Vector3()), rest: number[] = [], anchors: (T.Vector3 | null)[] = [null, null];
  let first = true; const out = { step: 0, stepBone: '', stepAt: 0, stretch: 0, stretchBone: '', toe: 0, low: Infinity };
  return { out, frame(t: number, count: boolean, feet: readonly { planted: boolean; toe: T.Vector3 | null }[]) {
    bones.forEach((b, i) => b.getWorldPosition(now[i]).divideScalar(UNITS_PER_M));
    bones.forEach((b, i) => {
      const p = bones.indexOf(b.parent as T.Bone), d = p >= 0 ? now[i].distanceTo(now[p]) : 0; if (first) rest[i] = d;
      if (first || !count) return;
      const s = now[i].distanceTo(was[i]) * 1000; if (s > out.step && !/IK|ＩＫ|親|グルーブ|錘/.test(b.name)) { out.step = s; out.stepBone = b.name; out.stepAt = t; }
      const e = (d - rest[i]) * 1000; if (p >= 0 && !/IK|ＩＫ|センター|center|下半身|上半身|親/i.test(b.name) && e > out.stretch) { out.stretch = e; out.stretchBone = b.name; }
    });
    if (count) feet.forEach((f, k) => { if (!f.planted || !f.toe) { anchors[k] = null; return; } const toe = f.toe.clone().divideScalar(UNITS_PER_M); const a = anchors[k] ??= toe; out.toe = Math.max(out.toe, Math.hypot(toe.x - a.x, toe.z - a.z) * 1000); });
    now.forEach((v, i) => was[i].copy(v)); first = false;
  } };
}

(window as unknown as { bodyFilm: unknown }).bodyFilm = async (ask: FilmAsk) => {
  const random = Math.random; let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const columns = []; for (const c of ask.columns) columns.push(await column(ask, c));
  const renderer = fileOrderRenderer(new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const TOP = 30, W = ask.w * columns.length, H = ask.h + TOP + (ask.h % 2), canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d')!;
  const chunks: Chunk[] = [], encoder = new VideoEncoder({ output: c => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ ms: c.timestamp / 1000, key: c.type === 'key', data }); }, error: e => { throw e; } });
  encoder.configure({ codec: 'vp09.00.41.08', width: W, height: H, bitrate: ask.bitrate, framerate: ask.fps, latencyMode: 'quality' });
  const LEAD = 3, stills: { t: number; image: string }[] = [], dt = 1 / ask.fps; // she settles, her hair too, before the film begins
  for (let i = -LEAD * ask.fps; i <= Math.round(ask.seconds * ask.fps); i++) {
    const t = i / ask.fps, shown = i >= 0;
    if (shown) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H); }
    for (const [k, col] of columns.entries()) {
      const { figure, port, layer } = col, act = col.c.acts.find(a => Math.abs(a.t - t) < dt / 2);
      if (act?.spin) port.spin(); if (act?.point) port.point(...act.point);
      layer.wrap(figure);
      layer.frame(i === -LEAD * ask.fps ? 0 : dt, idleWanted({ performing: port.busy, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' }), 1);
      figure.frame(i === -LEAD * ask.fps ? 0 : dt, dt); col.standard?.present(dt);
      col.mesh.updateMatrixWorld(true); col.watch.frame(t, shown, figure.report?.feet ?? []);
      if (i % 20 === 0) await new Promise(r => setTimeout(r, 0));
      if (!shown) continue;
      renderer.render(col.scene, col.cam); g.drawImage(renderer.domElement, k * ask.w, TOP);
      if (ask.view === 'screen') { const p = col.c.acts.find(a => a.point && t >= a.t - 0.5 && t < a.t + 4)?.point; if (p) { g.strokeStyle = '#d2452f'; g.lineWidth = 2; g.beginPath(); g.arc((k + p[0] / 100) * ask.w, TOP + p[1] / 100 * ask.h, 11, 0, 7); g.stroke(); } }
      g.font = '15px "Microsoft YaHei", sans-serif'; g.fillStyle = col.c.acts.length ? '#1c5a3a' : '#555'; g.textAlign = 'center'; g.fillText(col.c.title, (k + 0.5) * ask.w, 20);
      if (k) { g.fillStyle = '#fff'; g.fillRect(k * ask.w - 1, 0, 2, H); }
    }
    if (!shown) continue;
    if (ask.stills?.some(s => Math.abs(s - t) < dt / 2)) { const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.88 }); const b = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let j = 0; j < b.length; j += 32768) s += String.fromCharCode(...b.subarray(j, j + 32768)); stills.push({ t, image: btoa(s) }); }
    const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / ask.fps) });
    encoder.encode(frame, { keyFrame: i % (2 * ask.fps) === 0 }); frame.close();
    while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
  }
  await encoder.flush(); encoder.close();
  const numbers = columns.map(col => ({ title: col.c.title, physics: col.figure.hasPhysics || !!col.standard, idle: layerSource(col.layer), ...col.watch.out }));
  for (const col of columns) col.close(); renderer.dispose(); renderer.forceContextLoss(); Math.random = random;
  const data = webm(chunks, W, H, ask.seconds * 1000 + 1000 / ask.fps); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
  return { video: btoa(text), stills, numbers };
};
const layerSource = (layer: UnboundIdleLayer) => `${layer.source}:${layer.weight.toFixed(2)}`;
