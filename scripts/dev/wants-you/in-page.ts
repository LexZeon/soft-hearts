// I-312: a bundled model in the window's own frame loop (../i292-standing/loop.ts) in a headless browser page, playing one moment of the look from the
// real mood engine (her word, a pat, warm words) or one of the looks it must not be taken for. Not the real window: the app is what counts.
import * as T from 'three';
import { loadModel } from '../../../src/unbound/model-load';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { WindowBlushState } from '../../../src/unbound/window-mode/window-blush';
import { fileOrderRenderer } from '../../../src/foundation/draw-order';
import { setMoodShowOn } from '../../../src/unbound/window-mode/window-mood-show';
import { setStanceOn } from '../../../shared/behaviors/stance';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { defaultDeformSettings } from '../../../shared/stage';
import { standLoop } from '../i292-standing/loop';
import type { HurtModel } from '../i263-hurt/scenes';
import { webm, type Chunk } from '../i292-standing/webm';
import { wantsScene, type WantsSceneName } from './scenes';

const scene = new T.Scene(); scene.background = new T.Color('#8898a6'); addStageLights(scene);
const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED))
  .then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
let renderer: T.WebGLRenderer | null = null;
/** `film`: every frame of [from, to] at this many a second, one wide picture (body and face) each; else the moments of `at`. */
export interface WantsAsk { model: HurtModel; url: string; state: WantsSceneName; way?: 'direct' | 'stubborn' | 'quiet'; at: number[]; film?: { from: number; to: number; fps: number };
  /** To choose shapes by eye: this many of the model's own shapes at these amounts on top, one set a moment. */
  shapes?: Record<string, number>[] }
(window as unknown as { wantsStill: unknown }).wantsStill = async (ask: WantsAsk) => {
  const random = Math.random; let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  setMoodShowOn(true); setStanceOn(true);
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never, loadMmd: loadModel } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded, play = wantsScene(ask.model, ask.state, ask.way);
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const deform = defaultDeformSettings(); figure.configureJelly({ deform: { ...deform, enabled: true, tools: { ...deform.tools, puff: { ...deform.tools.puff, enabled: true } } } } as never); // as the edition the user lives with has it
  const h = figure.heightUnits, y0 = mesh.getWorldPosition(new T.Vector3()).y, x0 = figure.head!.getWorldPosition(new T.Vector3()).x;
  renderer ??= fileOrderRenderer(new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })); renderer.setPixelRatio(1); renderer.outputColorSpace = T.SRGBColorSpace;
  const camera = new T.PerspectiveCamera(26, 0.62, h, h * 8); camera.position.set(x0, y0 + h * 0.52, h * 2.42); camera.lookAt(x0, y0 + h * 0.5, 0); camera.updateMatrixWorld();
  const near = new T.PerspectiveCamera(6, 1, h, h * 8); // near and far close round her: with 0.01 and 400 the layers of her face fought for the same depth (white flecks under her eyes)
  const loop = await standLoop({ mesh, figure, body, camera, scene, profile, standard, reviewed }, { seconds: 60, pointer: () => ({ x: 0.1, y: 0.3 }), view: play.view, extra: t => ({ follow: false, pat: play.pat(t) }), ...play.script },
    { dispositions: play.dispositions, characterId: play.id, width: 420, height: 640 });
  const blush = new WindowBlushState(); blush.attach(loaded.painter); blush.refresh(loop.face, () => {}, ask.url, true);
  const shots: { w: number; h: number; body: string; face: string }[] = [], notes: unknown[] = [], fps = 30, film = ask.film, at = film ? Array.from({ length: Math.round((film.to - film.from) * film.fps) }, (_, i) => film.from + i / film.fps) : ask.at;
  const take = (cam: T.Camera, w: number, height: number) => { renderer!.setSize(w, height); renderer!.render(scene, cam); return renderer!.domElement.toDataURL('image/png').split(',')[1]; };
  const frames = new Set(at.map(a => Math.round(a * fps))), head = new T.Vector3(); let eased = false;
  for (let i = 0; i <= Math.max(...frames); i++) {
    const t = i / fps, f = loop.step(t); standard?.present(0);
    const face = loop.face.getState(); blush.painter?.update(face.blushPath === 'painted' ? face.blush : 0, 50);
    const to = figure.head!.getWorldPosition(new T.Vector3()); to.y += h * 0.045; if (!eased) { head.copy(to); eased = true; } else head.lerp(to, 0.06);
    if (!frames.has(i)) continue;
    const set = ask.shapes?.[shots.length], was = mesh.morphTargetInfluences?.slice(); if (set) for (const [name, v] of Object.entries(set)) { const k = mesh.morphTargetDictionary?.[name]; if (k !== undefined) mesh.morphTargetInfluences![k] = v; }
    if (set) standard?.present(0);
    near.position.copy(camera.position); near.lookAt(head); near.fov = 2 * Math.atan(h * 0.11 / near.position.distanceTo(head)) * 180 / Math.PI; near.updateProjectionMatrix(); near.updateMatrixWorld();
    shots.push({ w: 397, h: 640, body: take(camera, 397, 640), face: take(near, 320, 320) }); if (set && was) was.forEach((v, k) => { mesh.morphTargetInfluences![k] = v; });
    notes.push({ t, headPitch: f.headPitch, headYaw: f.headYaw, headTilt: f.headTilt, chestYaw: f.chestYaw, lean: f.lean, hipX: f.hipX, hipZ: f.hipZ, eyeYaw: f.eyeYaw, eyePitch: f.eyePitch, wants: loop.face.held.wants.state, now: { ...(loop.face.held.wants as unknown as { now: object }).now }, around: (loop.face.held.wants as unknown as { around: unknown }).around, handL: f.handL, handR: f.handR, expr: (loop.face.getState() as { expr: unknown }).expr, soft: figure.softState });
  }
  blush.clear(); loop.close(); scene.remove(mesh); body.dispose(); Math.random = random;
  return { shots, notes, morphs: Object.keys(mesh.morphTargetDictionary ?? {}) };
};
/** The shots as one film, body and face side by side, a key frame a second: every moment can be sought (a recorded mp4 showed its first frame where a seek met a fragment's edge). */
(window as unknown as { wantsFilm: unknown }).wantsFilm = async ({ shots, fps }: { shots: { body: string; face: string }[]; fps: number }) => {
  const W = 960, H = 640, canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d', { willReadFrequently: true })!, chunks: Chunk[] = [], small: Uint8ClampedArray[] = [];
  const load = async (data: string) => createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob());
  const encoder = new VideoEncoder({ output: c => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ ms: c.timestamp / 1000, key: c.type === 'key', data }); }, error: e => { throw e; } });
  encoder.configure({ codec: 'vp09.00.31.08', width: W, height: H, bitrate: 2_600_000, framerate: fps });
  const tiny = new OffscreenCanvas(96, 64), t = tiny.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < shots.length; i++) {
    const [body, face] = await Promise.all([load(shots[i].body), load(shots[i].face)]); g.fillStyle = '#8898a6'; g.fillRect(0, 0, W, H); g.drawImage(body, 0, 0); g.drawImage(face, 400, 40, 560, 560);
    t.drawImage(canvas, 0, 0, 96, 64); small.push(t.getImageData(0, 0, 96, 64).data);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps) }); encoder.encode(frame, { keyFrame: i % fps === 0 }); frame.close(); body.close(); face.close(); if (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 5));
  }
  await encoder.flush(); encoder.close();
  // A frame unlike both its neighbours, which are like each other: a flash.
  const unlike = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let s = 0; for (let i = 0; i < a.length; i += 4) s += Math.abs(a[i] - b[i]); return s / (a.length / 4); }, flashes: number[] = []; let most = 0;
  for (let i = 1; i < small.length - 1; i++) { const step = unlike(small[i], small[i - 1]); most = Math.max(most, step); if (step > 1.5 && unlike(small[i - 1], small[i + 1]) < 0.5 * step) flashes.push(i / fps); }
  const data = webm(chunks, W, H, shots.length * 1000 / fps); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
  return { video: btoa(text), flashes, most };
};
