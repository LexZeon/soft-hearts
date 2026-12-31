// "看"是真的看, rendered in a headless page (bundled by ./capture.mjs): a drawn desktop with her small window on it and a close view beside it, a
// bundled model in the window's own frame loop (../i292-standing/loop.ts), the feature on or off. The same motion the app shows, no app, no
// screen of anybody's: the desktop, the window and the words on it are drawn here.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { WindowBlush } from '../../../src/unbound/window-mode/window-blush';
import { RealLooking } from '../../../src/unbound/her/real-looking';
import { addStageLights } from '../../../src/stage';
import { fileOrderRenderer } from '../../../src/foundation/draw-order';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { toUnits, type LookCharacter, type Sight } from '../../../shared/behaviors/real-looking';
import { herView, type Her } from '../../../tests/helpers/mood-body-view';
import { MMD_UNIT_M } from '../../../shared/unbound/world';
import { mp4, type AvcChunk } from './mp4';
import { standLoop } from '../i292-standing/loop';

const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
const LINE = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const scene = new T.Scene(); addStageLights(scene);
let renderer: T.WebGLRenderer | null = null;

/** The drawn screen and where her window is on it (px of the picture); the close view beside it. */
export const SCREEN = { w: 640, h: 360 }, HERS = { x: 300, y: 92, width: 190, height: 262 }, CLOSE = 220;
type P = { x: number; y: number };
export interface LookAsk {
  model: 'gene' | 'mumi' | 'one'; url: string; on: boolean; seconds: number; title: string; character?: Partial<LookCharacter>; her?: Her; peekAt?: number; seed?: number;
  /** The cursor's stops: [second, x, y] on the screen; 'face': on her face. */ mouse: [number, number | 'face', number?][];
  /** Your words, from this second for three: and the place they name. */ says?: { at: number; text: string; place: P };
  /** A window that opens (seconds from, to). */ opens?: { at: number; till: number; x: number; y: number; w: number; h: number };
  /** Which frames to keep (seconds); absent: every one. */ at?: number[];
}
const ease = (k: number) => k * k * (3 - 2 * k);
(window as unknown as { lookRender: unknown }).lookRender = async (ask: LookAsk) => {
  const real = Math.random; Math.random = LINE(19);
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(), textures = new Promise<void>(r => { manager.onLoad = () => r(); }), mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded;
  const painter = new WindowBlush(mesh, figure.head as T.Bone, ['左目', '右目'].map(n => mesh.skeleton.bones.find(b => b.name === n)).filter(b => !!b) as T.Bone[]); // ui-zh-ok: MMD bone names inside the model file, not interface text
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false); body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const head = figure.head!.getWorldPosition(new T.Vector3()), h = figure.heightUnits, y0 = mesh.getWorldPosition(new T.Vector3()).y;
  renderer ??= fileOrderRenderer(new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true })); renderer.setPixelRatio(1); renderer.outputColorSpace = T.SRGBColorSpace; renderer.setClearColor(0, 0);
  const cam = (fov: number, aspect: number, d: number, y: number) => { const c = new T.PerspectiveCamera(fov, aspect, 0.01, 400); c.position.set(head.x, y0 + h * y, head.z + h * d); c.lookAt(head.x, y0 + h * y, head.z); c.updateMatrixWorld(); return c; };
  const camera = cam(24, HERS.width / HERS.height, 2.55, 0.5), close = cam(20, CLOSE / SCREEN.h, 1.12, 0.855);
  const at = figure.face!.eyes, eyesNow = () => { const p = figure.head!.localToWorld(new T.Vector3(at.x, at.y, at.z).divideScalar(MMD_UNIT_M)).project(camera); return { x: p.x, y: p.y }; };
  let eyes = eyesNow(), t = 0;
  const mouse = (): P => { let p: P = { x: 0, y: 0 }; for (const [i, [s, x, y]] of ask.mouse.entries()) { const to = x === 'face' ? { x: HERS.x + (eyes.x + 1) / 2 * HERS.width + 6, y: HERS.y + (1 - eyes.y) / 2 * HERS.height + 5 } : { x, y: y! }; const k = i ? ease(Math.min(1, Math.max(0, (t - s) / 0.45))) : 1; p = { x: p.x + (to.x - p.x) * k, y: p.y + (to.y - p.y) * k }; } return p; };
  const units = (p: P) => toUnits(p, HERS)!, cut = (v: number) => Math.max(-1, Math.min(1, v)), character = { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50, ...ask.character };
  const loop = await standLoop({ mesh, figure, body, camera, scene, profile, standard, reviewed }, { seconds: ask.seconds, view: () => herView(ask.her), pointer: () => { const u = units(mouse()); return { x: cut(u.x), y: cut(u.y) }; }, extra: () => ({ eyes }) },
    { dispositions: character, characterId: `look-${ask.model}`, width: HERS.width, height: HERS.height });
  const looks = new RealLooking(LINE(ask.seed ?? 7), ask.on); (loop.lively as unknown as { real: RealLooking }).real = looks;
  loop.face.setPainted(painter.build(null, true)); let red = 0, size = 50; const frameOf = loop.face.frame.bind(loop.face);
  (loop.face as unknown as { frame: unknown }).frame = (...a: Parameters<typeof frameOf>) => { const f = frameOf(...a); red = f.blushPath === 'painted' ? f.blush : 0; size = f.blushSize; return f; };
  const images: string[] = [], fps = 30, START = 1.2, want = ask.at ? [...ask.at] : null; let next = 0; const kinds: string[] = [];
  for (let i = 0; i <= (ask.seconds + START) * fps; i++) {
    t = i / fps - START; const m = mouse();
    if (i >= next) { next += 3; const sights: Sight[] = [], s = ask.says, o = ask.opens; if (s && t >= s.at && t < s.at + 8) sights.push({ id: 'said:1', kind: 'said', ...units(s.place) });
      if (o && t >= o.at && t < Math.min(o.till, o.at + 4)) sights.push({ id: 'opened:1', kind: 'opened', ...units({ x: o.x + o.w / 2, y: o.y + o.h * 0.42 }) }); looks.set({ pointer: units(m), sights }); }
    if (ask.peekAt !== undefined && Math.abs(t - ask.peekAt) < 0.5 / fps) looks.chooser.peekSoon();
    loop.step(i / fps); standard?.present(0); painter.update(red, size); eyes = eyesNow();
    if (t < 0 || (want && !(want.length && t >= want[0]!))) continue; want?.shift(); kinds.push(String(looks.out.kind));
    const c = document.createElement('canvas'); c.width = SCREEN.w + CLOSE + 8; c.height = SCREEN.h; const g = c.getContext('2d')!; desktop(g);
    if (ask.opens && t >= ask.opens.at && t < ask.opens.till) popup(g, ask.opens, Math.min(1, (t - ask.opens.at) / 0.18));
    shoot(g, camera, HERS.x, HERS.y, HERS.width, HERS.height); g.strokeStyle = 'rgba(90,80,110,.28)'; g.setLineDash([4, 4]); g.strokeRect(HERS.x + .5, HERS.y + .5, HERS.width - 1, HERS.height - 1); g.setLineDash([]);
    if (ask.says && t >= ask.says.at - 0.2 && t < ask.says.at + 3) { words(g, ask.says.text); ring(g, ask.says.place, t); }
    arrow(g, m.x, m.y); g.fillStyle = '#ece4dc'; g.fillRect(SCREEN.w, 0, CLOSE + 8, SCREEN.h); shoot(g, close, SCREEN.w + 8, 0, CLOSE, SCREEN.h); label(g, ask.title);
    images.push(c.toDataURL(want ? 'image/png' : 'image/jpeg', 0.92));
  }
  loop.close(); painter.dispose(); scene.remove(mesh); body.dispose(); Math.random = real;
  return { images, kinds: kinds.filter((k, i) => k !== kinds[i - 1]) };
};
function shoot(g: CanvasRenderingContext2D, camera: T.PerspectiveCamera, x: number, y: number, w: number, h: number): void { renderer!.setSize(w * 2, h * 2); renderer!.render(scene, camera); g.drawImage(renderer!.domElement, x, y, w, h); }
function desktop(g: CanvasRenderingContext2D): void {
  const f = g.createLinearGradient(0, 0, SCREEN.w, SCREEN.h); f.addColorStop(0, '#cfd9ea'); f.addColorStop(1, '#e9dfe9'); g.fillStyle = f; g.fillRect(0, 0, SCREEN.w, SCREEN.h); g.fillStyle = 'rgba(255,255,255,.72)'; g.fillRect(0, SCREEN.h - 16, SCREEN.w, 16);
  g.fillStyle = 'rgba(110,120,150,.5)'; for (let k = 0; k < 5; k++) g.fillRect(SCREEN.w / 2 - 40 + k * 17, SCREEN.h - 12, 8, 8);
}
function popup(g: CanvasRenderingContext2D, o: NonNullable<LookAsk['opens']>, k: number): void { g.save(); g.globalAlpha = k; g.translate(o.x + o.w / 2, o.y + o.h / 2); g.scale(0.94 + 0.06 * k, 0.94 + 0.06 * k); g.translate(-o.w / 2, -o.h / 2); g.shadowColor = 'rgba(40,40,70,.3)'; g.shadowBlur = 14; g.fillStyle = '#fff'; g.fillRect(0, 0, o.w, o.h); g.shadowBlur = 0; g.fillStyle = '#8f86c8'; g.fillRect(0, 0, o.w, 18); g.fillStyle = '#d9d6ea'; for (let y = 34; y < o.h - 12; y += 16) g.fillRect(14, y, o.w * (y % 48 < 20 ? 0.75 : 0.55), 6); g.restore(); }
function words(g: CanvasRenderingContext2D, text: string): void { g.font = '600 17px "Microsoft YaHei", sans-serif'; const w = g.measureText(text).width + 24; g.fillStyle = '#5b51a8'; g.beginPath(); g.roundRect(20, SCREEN.h - 66, w, 34, 12); g.fill(); g.fillStyle = '#fff'; g.fillText(text, 32, SCREEN.h - 43); }
function ring(g: CanvasRenderingContext2D, p: P, t: number): void { g.strokeStyle = 'rgba(217,105,65,.9)'; g.lineWidth = 2.5; g.beginPath(); g.arc(p.x, p.y, 12 + 2 * Math.sin(t * 5), 0, 7); g.stroke(); }
function label(g: CanvasRenderingContext2D, text: string): void { g.font = '600 17px "Microsoft YaHei", sans-serif'; const w = g.measureText(text).width + 20; g.fillStyle = 'rgba(40,36,60,.78)'; g.beginPath(); g.roundRect(8, 8, w, 28, 8); g.fill(); g.fillStyle = '#fff'; g.fillText(text, 18, 28); }
function arrow(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.save(); g.translate(x, y); g.scale(1.5, 1.5); g.beginPath(); for (const [a, b] of [[0, 0], [0, 17], [4, 13.4], [6.6, 19.4], [9.4, 18.2], [6.8, 12.4], [12, 12]]) g.lineTo(a!, b!);
  g.closePath(); g.fillStyle = '#fff'; g.strokeStyle = '#222'; g.lineWidth = 1.3; g.fill(); g.stroke(); g.restore();
}
/** Runs one above the other (or one alone) as an H.264 film. */
(window as unknown as { lookFilm: unknown }).lookFilm = async (runs: string[][], bitrate: number) => {
  const w = SCREEN.w + CLOSE + 8, h = SCREEN.h * runs.length + 4 * (runs.length - 1), W = w - w % 2, H = h - h % 2, chunks: AvcChunk[] = [], canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d')!; let avcC = new Uint8Array(0);
  const encoder = new VideoEncoder({ error: e => { throw e; }, output: (c, meta) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ key: c.type === 'key', data });
    const d = meta?.decoderConfig?.description; if (d) avcC = new Uint8Array(d instanceof ArrayBuffer ? d.slice(0) : (d as ArrayBufferView).buffer.slice((d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteOffset + (d as ArrayBufferView).byteLength) as ArrayBuffer); } });
  encoder.configure({ codec: 'avc1.42e01f', width: W, height: H, bitrate, framerate: 30, latencyMode: 'realtime', avc: { format: 'avc' } });
  for (let i = 0; i < runs[0]!.length; i++) {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); for (const [k, run] of runs.entries()) { const img = new Image(); img.src = run[i]!; await img.decode(); g.drawImage(img, 0, k * (SCREEN.h + 4)); }
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / 30) }); encoder.encode(frame, { keyFrame: i % 60 === 0 }); frame.close(); while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
  }
  await encoder.flush(); encoder.close(); const data = mp4(chunks, avcC, W, H, 30); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768)); return btoa(text);
};
