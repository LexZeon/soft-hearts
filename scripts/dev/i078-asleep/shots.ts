// I-078 step 4: one evening of hers drawn from the companion window's own frame loop (../i292-standing/loop.ts) in a headless page (./run.mjs):
// each column a state of hers or before / after, the window as it is or her face close by. No app, no profile, only bundled models.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { figureBone } from '../../../src/unbound/model/figure-bones';
import { setFallingAsleepOn } from '../../../shared/behaviors/falling-asleep';
import type { BedPose } from '../../../shared/mood';
import type { FatiguePhase } from '../../../shared/mood/fatigue';
import { herView, type Her } from '../../../tests/helpers/mood-body-view';
import { standLoop } from '../i292-standing/loop';
import { webm, type Chunk } from '../i292-standing/webm';

const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => r.arrayBuffer()));
const DISPOSITIONS = { shy: 50, clingy: 50, lively: 50, restrained: 50, soothable: 50, volatile: 50 };
/** [from second, phase, W]: her fatigue by time. */
export type Night = [number, FatiguePhase, number][];
/** `bed`: tonight's order of ways to sleep (I-308). */
export interface Column { on: boolean; her?: Her; seed?: number; bed?: readonly BedPose[] }
export interface Ask { model: string; url: string; night: Night; columns: Column[]; times: number[]; crop: 'window' | 'face' | 'bed' | 'both' | 'bedface'; w: number; h: number; pose?: 'near' | 'full'; film?: { from: number; seconds: number; fps: number; captions?: [number, string][]; names?: string[] } }

async function column(ask: Ask, c: Column) {
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded, scene = new T.Scene();
  scene.background = new T.Color('#8d97a3'); addStageLights(scene);
  scene.traverse(o => { if ((o as T.Light).isLight) (o as T.Light).intensity *= 0.72; });
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); scene.traverse(o => { o.frustumCulled = false; }); (standard?.model as { scene?: T.Object3D } | undefined)?.scene?.traverse(o => { o.frustumCulled = false; }); mesh.updateMatrixWorld(true);
  const at = (o: T.Object3D) => o.getWorldPosition(new T.Vector3()), head = at(figure.head!), h = figure.heightUnits, y0 = at(mesh).y;
  const stage = new T.PerspectiveCamera(32, 420 / 640, 0.1, 3000); stage.position.set(head.x, y0 + h * 0.54, head.z + h * 2.42); stage.lookAt(head.x, y0 + h * 0.5, head.z); stage.updateMatrixWorld();
  const close = new T.PerspectiveCamera(14, 1, 0.01, 400);
  setFallingAsleepOn(c.on);
  const base = herView(c.her ?? {});
  const view = (t: number) => { let now = ask.night[0]; for (const n of ask.night) if (n[0] <= t) now = n; const awake = now[1] === 'awake', f = base.fatigue!;
    return { ...base, fatigue: { ...f, ...(c.bed ? { bed: c.bed } : {}), phase: now[1], W: now[2], A: awake ? Math.max(0.2, f.A) : Math.max(0.75, f.A), F: awake ? 0.2 : 0.85, sleeping: now[1] === 'asleep' || now[1] === 'micro-awake', gazeAllowed: now[1] !== 'asleep' && now[1] !== 'micro-awake' } } as typeof base; };
  const loop = await standLoop({ mesh, figure, body, camera: stage, scene, profile, standard, reviewed }, { seconds: 200, view, fatigue: () => 'awake', pointer: () => ({ x: 0.5, y: 0.05 }) }, { dispositions: DISPOSITIONS, characterId: 'mood-body', ...(c.seed ? { seed: c.seed } : {}) });
  setFallingAsleepOn(null);
  // The close camera watches her face from where you are, wherever her head goes, eased.
  const aim = head.clone(), dir = new T.Vector3();
  const bed = new T.PerspectiveCamera(17, 1, 0.01, 400), mid = new T.Vector3(head.x, y0 + h * 0.5, head.z), hips = figureBone(mesh, ['下半身', 'センター', 'Hips']); // ui-zh-ok: bone names inside the model file
  const follow = () => {
    if (hips) { mid.lerp(at(hips).lerp(at(figure.head!), 0.62), 0.06); bed.position.copy(stage.position); bed.lookAt(mid); bed.updateMatrixWorld(); }
     const p = at(figure.head!); p.y += h * 0.02; aim.lerp(p, 0.2); dir.copy(stage.position).sub(aim).normalize(); close.position.copy(aim).addScaledVector(dir, h * 0.85); close.lookAt(aim); close.updateMatrixWorld(); };
  return { c, scene, stage, close, bed, loop, standard, body, follow };
}

(window as unknown as { shots: unknown }).shots = async (ask: Ask) => {
  const random = Math.random; let x = 19; const seeded = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const crops = ask.crop === 'both' ? ['window', 'face'] : ask.crop === 'bedface' ? ['bed', 'face'] : [ask.crop], views = crops.length, W = ask.w, H = ask.h * views;
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.outputColorSpace = T.SRGBColorSpace; renderer.setSize(W, H); renderer.autoClear = false;
  const columns = [];
  for (const c of ask.columns) { x = c.seed ?? 19; Math.random = seeded; columns.push({ ...await column(ask, c), state: c.seed ?? 19 }); }
  const fps = ask.film?.fps ?? 30, seconds = ask.film ? ask.film.from + ask.film.seconds : Math.max(...ask.times) + 0.1, images: string[][] = ask.times.map(() => []), notes: string[][] = ask.times.map(() => []);
  const TOP = ask.film ? 30 : 0, FOOT = ask.film ? 34 : 0, canvas = new OffscreenCanvas(W * columns.length, H + TOP + FOOT), g = canvas.getContext('2d')!, chunks: Chunk[] = [];
  const encoder = ask.film ? new VideoEncoder({ output: c => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ ms: c.timestamp / 1000, key: c.type === 'key', data }); }, error: e => { throw e; } }) : null;
  encoder?.configure({ codec: 'vp09.00.31.08', width: canvas.width, height: canvas.height, bitrate: 1_000_000, framerate: fps, latencyMode: 'quality' });
  const draw = (col: (typeof columns)[number]) => {
    renderer.setScissorTest(true); let y = H;
    for (const crop of crops) {
      y -= ask.h; const cam = crop === 'face' ? col.close : crop === 'bed' ? col.bed : col.stage; cam.aspect = W / ask.h; cam.updateProjectionMatrix();
      renderer.setViewport(0, y, W, ask.h); renderer.setScissor(0, y, W, ask.h); renderer.clear(); renderer.render(col.scene, cam);
    }
    col.stage.aspect = 420 / 640; col.stage.updateProjectionMatrix();
  };
  let n = 0;
  for (let i = 0; i <= Math.round(seconds * fps); i++) {
    const t = i / fps, shot = ask.times.findIndex(at => Math.abs(at - t) < 0.5 / fps), filming = encoder && t >= ask.film!.from;
    if (filming) { g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); }
    for (const [k, col] of columns.entries()) {
      x = col.state; Math.random = seeded; col.loop.step(t); col.standard?.present(0); col.state = x; col.follow();
      if (shot < 0 && !filming) continue;
      draw(col);
      if (shot >= 0) { images[shot][k] = renderer.domElement.toDataURL('image/png'); const d = col.loop.lively.sleep.driftState, s = col.loop.lively.sleep.getState() as { progress: number; choice: string } | null; notes[shot][k] = `${s?.choice} p${s?.progress.toFixed(2)} ${d ? `${d.stage} 眼${d.lids.toFixed(2)} 看${d.look.toFixed(2)} 笑${d.smile.toFixed(2)}` : ''}`; }
      if (filming) { g.drawImage(renderer.domElement, k * W, TOP); g.fillStyle = '#222'; g.textAlign = 'center'; g.font = 'bold 16px "Microsoft YaHei", sans-serif'; g.fillText(ask.film!.names?.[k] ?? '', (k + 0.5) * W, 21); }
    }
    if (filming) {
      let caption = ''; for (const [at, text] of ask.film!.captions ?? []) if (at <= t) caption = text;
      g.fillStyle = '#222'; g.textAlign = 'center'; g.font = '16px "Microsoft YaHei", sans-serif'; g.fillText(caption, canvas.width / 2, H + TOP + 23);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((t - ask.film!.from) * 1e6), duration: Math.round(1e6 / fps) }); encoder!.encode(frame, { keyFrame: n++ % (2 * fps) === 0 }); frame.close(); while (encoder!.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
    }
    if (i % 60 === 0) await new Promise(r => setTimeout(r, 0));
  }
  let video = '';
  if (encoder) { await encoder.flush(); encoder.close(); const data = webm(chunks, canvas.width, canvas.height, ask.film!.seconds * 1000); for (let i = 0; i < data.length; i += 32768) video += String.fromCharCode(...data.subarray(i, i + 32768)); video = btoa(video); }
  for (const col of columns) { col.loop.close(); col.body.dispose(); }
  renderer.dispose(); renderer.forceContextLoss(); Math.random = random;
  return { images, video, notes };
};

/** Rows of pictures with their names, as one PNG. */
(window as unknown as { sheet: unknown }).sheet = async (ask: { title: string; columns: string[]; rows: { name: string; images: string[] }[]; w: number; h: number }) => {
  const LEFT = 92, TOP = ask.title ? 66 : 34, canvas = new OffscreenCanvas(LEFT + ask.w * ask.columns.length + 4 * (ask.columns.length - 1), TOP + ask.rows.length * (ask.h + 6)), g = canvas.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#222'; g.textAlign = 'left'; g.font = 'bold 19px "Microsoft YaHei", sans-serif'; if (ask.title) g.fillText(ask.title, 10, 26);
  g.font = '15px "Microsoft YaHei", sans-serif'; g.textAlign = 'center'; ask.columns.forEach((name, i) => g.fillText(name, LEFT + i * (ask.w + 4) + ask.w / 2, TOP - 12));
  for (const [r, row] of ask.rows.entries()) {
    const y = TOP + r * (ask.h + 6); g.fillStyle = '#222'; g.font = 'bold 16px "Microsoft YaHei", sans-serif'; g.fillText(row.name, LEFT / 2, y + ask.h / 2);
    for (const [i, url] of row.images.entries()) g.drawImage(await createImageBitmap(await (await fetch(url)).blob()), LEFT + i * (ask.w + 4), y);
  }
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()); let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
};
