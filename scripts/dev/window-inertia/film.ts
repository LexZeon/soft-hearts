// I-308 window-inertia: her small window dragged over a plain desktop, with and without her weight, one above the other (or side by side), on
// the window's real frame loop, drawn and encoded in a headless browser page (bundled by ./make.mjs). One's hair and chest run on her own
// springs; Gene's and Mumi's need Ammo, which this page has not: their hair rides on the head here (the real app is where to see it).
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { WindowRide } from '../../../src/unbound/window-mode/window-inertia';
import { WindowPhysics } from '../../../src/unbound/window-mode/window-physics';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import type { Dispositions } from '../../../shared/behaviors/motion-style/knobs';
import { standLoop, type StandScript } from '../i292-standing/loop';
import { webm, type Chunk } from '../i292-standing/webm';
import { createFatigue, fatigueSnapshot } from '../../../shared/mood/fatigue';
import { herView } from '../../../tests/helpers/mood-body-view';

const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
export interface Move { at: number; over: number; dx: number; dy?: number }
export interface Row { title: string; ride: boolean; who?: Partial<Dispositions>; mood?: Record<string, number>; baseline?: Record<string, number>; A?: number }
/** `w`, `h`: her window; `wide`: the piece of desktop shown; `close`: a camera on her face; `grid`: rows side by side, each `wide`. */
export interface InertiaFilmAsk { model: string; url: string; rows: Row[]; path: Move[]; seconds: number; fps: number; w: number; h: number; wide: number; left: number; top?: number; tall?: number; bitrate: number; close?: boolean; across?: boolean; stills?: number[]; slow?: number }
const NEUTRAL: Dispositions = { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50 };
const hand = (path: readonly Move[], t: number) => { let x = 0, y = 0; for (const m of path) { const u = Math.min(1, Math.max(0, (t - m.at) / m.over)), s = u * u * u * (u * (6 * u - 15) + 10); x += m.dx * s; y += (m.dy ?? 0) * s; } return { x, y }; };

async function actor(ask: InertiaFilmAsk, row: Row, clock: { t: number }) {
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures } as never; } } as never)) as unknown as Record<string, any>;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded, scene = new T.Scene(); addStageLights(scene);
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false); body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const head = figure.head.getWorldPosition(new T.Vector3()), h = figure.heightUnits, y0 = mesh.getWorldPosition(new T.Vector3()).y, d = h * 2.42;
  const stage = new T.PerspectiveCamera(26, ask.w / ask.h, 0.01, 400); stage.position.set(head.x, y0 + h * 0.53, head.z + d); stage.lookAt(head.x, y0 + h * 0.51, head.z); stage.updateMatrixWorld();
  const cam = ask.close ? new T.PerspectiveCamera(26, ask.w / ask.h, 0.01, 400) : stage; if (ask.close) { cam.position.set(head.x, head.y + h * 0.03, head.z + h * 0.62); cam.lookAt(head.x, head.y + h * 0.03, head.z); cam.updateMatrixWorld(); }
  const physics = new WindowPhysics({ loadAmmo: async () => { throw new Error('not here'); }, support: () => { throw new Error('not here'); }, make: () => { throw new Error('not here'); }, outputBones: () => ({ hair: [], chest: [] }) } as never);
  if (standard?.springs) { physics.set(normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 1 }, chest: { enabled: true, strength: 1 } } as never)); await physics.attach(figure, standard.springs); }
  const view = row.mood || row.A !== undefined || row.baseline ? () => { const v = herView({ values: row.mood, baseline: row.baseline, A: row.A } as never); return (row.A ?? 0) > 0.6 ? { ...v, fatigue: { ...fatigueSnapshot(createFatigue({ monotonicMs: 0, localMinute: 1380 }, { A: row.A!, F: 0.6, phase: 'drowsy' })), sleepEntryReady: false } } as typeof v : v; } : undefined;
  const loop = await standLoop({ mesh, figure, body, camera: stage, scene, profile, standard, reviewed }, { seconds: ask.seconds, pointer: () => ({ x: 0, y: 0.1 }), ...(view ? { view } : {}) } as StandScript, { dispositions: { ...NEUTRAL, ...row.who }, width: ask.w, height: ask.h });
  const end = Math.max(...ask.path.map(m => m.at + m.over));
  if (row.ride) loop.lively.ride = new WindowRide(() => ({ ...hand(ask.path, clock.t), held: clock.t > 0.2 && clock.t < end + 0.1 }), physics);
  return { row, scene, cam, loop, standard, body };
}

(window as unknown as { inertiaFilm: unknown }).inertiaFilm = async (ask: InertiaFilmAsk) => {
  const random = Math.random, seeded = () => { let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296); };
  const clock = { t: 0 }, actors = []; for (const row of ask.rows) { seeded(); actors.push(await actor(ask, row, clock)); }
  const renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace; renderer.setClearColor(0, 0);
  const LABEL = 26, tall = (ask.tall ?? ask.h) + LABEL, n = actors.length, W = ask.across ? ask.wide * n : ask.wide, H = ask.across ? tall : tall * n, canvas = document.createElement('canvas'), g = canvas.getContext('2d')!; canvas.width = W; canvas.height = H;
  const slow = ask.slow ?? 1, chunks: Chunk[] = [], encoder = new VideoEncoder({ output: c => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ ms: c.timestamp / 1000, key: c.type === 'key', data }); }, error: e => { throw e; } });
  encoder.configure({ codec: 'vp09.00.31.08', width: W, height: H, bitrate: ask.bitrate, framerate: ask.fps, latencyMode: 'quality' });
  const WARM = 2.5, stills: { t: number; image: string }[] = [], dt = 1 / ask.fps / slow, numbers: unknown[] = [];
  for (let i = 0; i <= Math.round((ask.seconds + WARM) / dt); i++) {
    clock.t = i * dt - WARM; const shown = clock.t >= -1e-9, p = hand(ask.path, clock.t);
    if (shown) { g.fillStyle = '#e8e4dd'; g.fillRect(0, 0, W, H); }
    for (const [k, a] of actors.entries()) {
      seeded(); a.loop.step(i * dt); a.standard?.present(dt); if (!shown) continue;
      const ox = ask.across ? k * ask.wide : 0, oy = ask.across ? 0 : k * tall;
      g.save(); g.beginPath(); g.rect(ox, oy, ask.wide, tall); g.clip();
      g.fillStyle = '#d9d3c9'; for (let x = 60; x < ask.wide; x += 120) g.fillRect(ox + x, oy + LABEL, 1, tall); g.fillRect(ox, oy + LABEL - 1, ask.wide, 1);
      renderer.render(a.scene, a.cam); g.drawImage(renderer.domElement, ox + ask.left + (ask.close ? 0 : p.x), oy + LABEL + (ask.top ?? 0) + (ask.close ? 0 : p.y));
      g.font = '15px "Microsoft YaHei", sans-serif'; g.fillStyle = a.row.ride ? '#1c5a3a' : '#666'; g.textAlign = 'left'; g.fillText(a.row.title, ox + 10, oy + 18); g.restore();
      if (k === n - 1) numbers.push({ t: clock.t, ...a.loop.lively.ride?.readout() });
    }
    if (!shown) continue;
    if (ask.stills?.some(s => Math.abs(s - clock.t) < dt / 2)) stills.push({ t: clock.t, image: canvas.toDataURL('image/jpeg', 0.86) });
    const at = clock.t * slow, frame = new VideoFrame(canvas, { timestamp: Math.round(at * 1e6), duration: Math.round(1e6 / ask.fps) });
    encoder.encode(frame, { keyFrame: Math.round(at * ask.fps) % ask.fps === 0 }); frame.close();
    while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
  }
  await encoder.flush(); encoder.close(); for (const a of actors) { a.loop.close(); a.body.dispose(); } renderer.dispose(); renderer.forceContextLoss(); Math.random = random;
  const data = webm(chunks, W, H, ask.seconds * slow * 1000 + 1000 / ask.fps); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
  return { video: btoa(text), width: W, height: H, stills, numbers };
};
