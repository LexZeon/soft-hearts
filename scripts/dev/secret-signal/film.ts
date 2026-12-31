// 只有你们懂的暗号 (docs/claude/2026-12-23-secret-signal.md): her answers on real models in a headless page, on the shared window loop of
// I-292 (../i292-standing/loop.ts) with the app's own chooser and performer. Taps, bubble and labels are drawn by this script to explain the
// moment; her body is the window's own. Bundled by ./capture.mjs.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { speechBeatGatesOf } from '../../../src/unbound/speech-beat-player';
import { chooseSignalAnswer, type SignalAct, type SignalNow } from '../../../shared/behaviors/secret-signal';
import { standLoop } from '../i292-standing/loop';
import { webm, type Chunk } from '../i292-standing/webm';

const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
const at = (o: T.Object3D) => o.getWorldPosition(new T.Vector3());
/** `now` absent: the switch is off, she only gets the taps. `mood` levels are what the chooser reads (her own usual is 50). */
export interface SignalColumn { title: string; model: string; url: string; act?: SignalAct; now?: Partial<Omit<SignalNow, 'mood'>> & { levels?: Record<string, number>; A?: number; M?: number }; line?: string }
export interface SignalAsk { columns: SignalColumn[]; tapAt: number; seconds: number; from: number; fps: number; w: number; h: number; zoom: number; aim: number; angle?: number; stills: number[]; bitrate: number }

async function column(ask: SignalAsk, c: SignalColumn) {
  const loaded = (await loadWindowModel(c.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => c.model === 'gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded, scene = new T.Scene();
  scene.background = new T.Color('#e4e3de'); addStageLights(scene);
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const head = at(figure.head!), h = figure.heightUnits, y0 = at(mesh).y, a = (ask.angle ?? 0) * Math.PI / 180, d = h * ask.zoom;
  const cam = new T.PerspectiveCamera(26, ask.w / ask.h, 0.01, 400); cam.position.set(head.x + Math.sin(a) * d, y0 + h * ask.aim, head.z + Math.cos(a) * d); cam.lookAt(head.x, y0 + h * ask.aim, head.z); cam.updateMatrixWorld();
  const stage = new T.PerspectiveCamera(32, 420 / 640, 0.1, 3000); stage.position.set(head.x, y0 + h * 0.54, head.z + h * 2.42); stage.lookAt(head.x, y0 + h * 0.5, head.z); stage.updateMatrixWorld();
  const loop = await standLoop({ mesh, figure, body, camera: stage, scene, profile, standard, reviewed }, { seconds: 60 }, { characterId: 'signal' });
  const n = c.now, mood = n && (n.levels || n.A !== undefined || n.M !== undefined) ? { D: 50, O: 50, E: 50, N: 50, C: 50, ...n.levels, A: n.A ?? 0.1, B: 0, M: n.M ?? 0 } : null;
  const answer = c.act ? chooseSignalAnswer(c.act, { mood, hurt: n?.hurt ?? false, character: n?.character ?? null }, () => 0.5) : null;
  const cheek = at(figure.head!).add(new T.Vector3(h * 0.022, h * 0.035, h * 0.05)).project(cam);
  return { c, scene, cam, loop, standard, body, answer, cheek: { x: (cheek.x + 1) / 2 * ask.w, y: (1 - cheek.y) / 2 * ask.h }, played: null as boolean | null };
}

(window as unknown as { signalFilm: unknown }).signalFilm = async (ask: SignalAsk) => {
  const random = Math.random; let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const columns = []; for (const c of ask.columns) columns.push(await column(ask, c));
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const TOP = 34, W = ask.w * columns.length, H = ask.h + TOP, canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H; const g = canvas.getContext('2d')!;
  const chunks: Chunk[] = [], encoder = new VideoEncoder({ output: c => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ ms: c.timestamp / 1000, key: c.type === 'key', data }); }, error: e => { throw e; } });
  encoder.configure({ codec: 'vp09.00.31.08', width: W, height: H, bitrate: ask.bitrate, framerate: ask.fps, latencyMode: 'quality' });
  const taps = [ask.tapAt, ask.tapAt + 0.28], knownAt = taps[1] + 0.34, stills: { t: number; image: string }[] = [];
  for (let i = 0; i <= Math.round((ask.from + ask.seconds) * ask.fps); i++) {
    const t = i / ask.fps, shown = t >= ask.from - 1e-9; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    for (const [k, col] of columns.entries()) {
      if (col.answer && col.played === null && t >= knownAt) col.played = col.loop.face.beats.playSecret(col.answer.steps, speechBeatGatesOf(null, true, false), { held: [], off: false });
      col.loop.step(t); col.standard?.present(0); if (!shown) continue;
      renderer.render(col.scene, col.cam); const left = k * ask.w; g.drawImage(renderer.domElement, left, TOP);
      g.font = '17px "Microsoft YaHei", sans-serif'; g.fillStyle = '#333'; g.textAlign = 'center'; g.fillText(col.c.title, left + ask.w / 2, 23);
      for (const tap of taps) { const p = (t - tap) / 0.45; if (p < 0 || p > 1) continue; g.strokeStyle = `rgba(214,96,120,${1 - p})`; g.lineWidth = 3; g.beginPath(); g.arc(left + col.cheek.x, TOP + col.cheek.y, 6 + 20 * p, 0, 7); g.stroke(); }
      if (col.answer && col.c.line) {
        const p = Math.min(1, Math.max(0, (t - knownAt - col.answer.lineAt) / 0.25));
        if (p > 0) { g.globalAlpha = p; const bw = 22 + col.c.line.length * 18, bx = left + ask.w / 2 - bw / 2, by = TOP + ask.h - 62; g.fillStyle = 'rgba(255,255,255,.94)'; g.beginPath(); g.roundRect(bx, by, bw, 40, 14); g.fill(); g.fillStyle = '#3a3438'; g.font = '18px "Microsoft YaHei", sans-serif'; g.fillText(col.c.line, left + ask.w / 2, by + 26); g.globalAlpha = 1; }
      }
      if (k) { g.fillStyle = '#fff'; g.fillRect(left - 2, 0, 4, H); }
    }
    if (!shown) continue;
    if (ask.stills.some(s => Math.abs(s - t) < 0.5 / ask.fps)) stills.push({ t, image: canvas.toDataURL('image/jpeg', 0.9).split(',')[1] });
    const frame = new VideoFrame(canvas, { timestamp: Math.round((t - ask.from) * 1e6), duration: Math.round(1e6 / ask.fps) });
    encoder.encode(frame, { keyFrame: Math.round((t - ask.from) * ask.fps) % (2 * ask.fps) === 0 }); frame.close();
    while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
  }
  await encoder.flush(); encoder.close();
  const told = columns.map(col => ({ title: col.c.title, played: col.played, why: col.answer?.why ?? null, steps: col.answer?.steps.map(s => `${s.do}@${s.at}+${s.dur}x${s.size}`) ?? null, lineAt: col.answer?.lineAt ?? null }));
  for (const col of columns) { col.loop.close(); col.body.dispose(); } renderer.dispose(); renderer.forceContextLoss(); Math.random = random;
  const data = webm(chunks, W, H, ask.seconds * 1000 + 1000 / ask.fps); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
  return { video: btoa(text), stills, told };
};
