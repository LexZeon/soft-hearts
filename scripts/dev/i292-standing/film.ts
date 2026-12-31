// I-292 compare page: several standings of one model side by side in one film (so the same moment is the same frame), drawn and encoded in
// a headless browser page (bundled by ./compare.mjs). Every column is its own body on the shared loop (./loop.ts).
import * as T from 'three';
import { loadModel } from '../../../src/unbound/model-load'; // the app's own loader: a copy here once kept showing her veiled in white
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { standLoop, type StandFrame, type StandScript } from './loop';
import { CHARACTERS, STAND_SCENES, type CharacterId } from './cases';
import { setStancePlay } from './switch';
import { straight, weightChanges } from './stats';
import { webm, type Chunk } from './webm';

const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
const at = (o: T.Object3D) => o.getWorldPosition(new T.Vector3());
export interface FilmColumn { title: string; proposal: boolean; character: CharacterId; scene: string; angle?: number }
export interface FilmAsk { model: string; url: string; columns: FilmColumn[]; seconds: number; from?: number; fps: number; w: number; h: number; bitrate: number; stills?: { t: number; label: string }[] }
const WHY: Record<string, string> = { start: '她平时的站法', tired: '这条腿站累了，换一条', listening: '你在跟她说：站稳，歪头听', thinking: '在想怎么答：重心挪开，往后靠', speaking: '开口了：往你这边来', sentence: '一句说完，挪一下', settle: '说完了：松一口气', mood: '心情变了' };
const inside = (spans: readonly (readonly [number, number])[] | undefined, t: number) => (spans ?? []).some(([a, b]) => t >= a && t < b);

async function column(ask: FilmAsk, c: FilmColumn) {
  setStancePlay(c.proposal);
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: loadModel } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded, scene = new T.Scene();
  scene.background = new T.Color('#dfe1dc'); addStageLights(scene);
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const head = at(figure.head!), h = figure.heightUnits, y0 = at(mesh).y;
  const floor = new T.Mesh(new T.CircleGeometry(h * 0.55, 64), new T.MeshBasicMaterial({ color: '#d0d3cb' })); floor.rotation.x = -Math.PI / 2; floor.position.set(head.x, y0, head.z); scene.add(floor);
  const cam = new T.PerspectiveCamera(26, ask.w / ask.h, 0.01, 400), a = (c.angle ?? 0) * Math.PI / 180, d = h * 2.42;
  cam.position.set(head.x + Math.sin(a) * d, y0 + h * 0.54, head.z + Math.cos(a) * d); cam.lookAt(head.x, y0 + h * 0.5, head.z); cam.updateMatrixWorld();
  const stage = new T.PerspectiveCamera(32, 420 / 640, 0.1, 3000); stage.position.set(head.x, y0 + h * 0.54, head.z + d); stage.lookAt(head.x, y0 + h * 0.5, head.z); stage.updateMatrixWorld();
  const script = STAND_SCENES[c.scene] as StandScript;
  const loop = await standLoop({ mesh, figure, body, camera: stage, scene, profile, standard, reviewed }, script, { dispositions: CHARACTERS[c.character].dispositions, characterId: `i292-${c.character}` });
  return { c, scene, cam, script, loop, standard, body, frames: [] as StandFrame[] };
}

(window as unknown as { standFilm: unknown }).standFilm = async (ask: FilmAsk) => {
  const random = Math.random; let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const columns = []; for (const c of ask.columns) columns.push(await column(ask, c));
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const TOP = 30, FOOT = 26, W = ask.w * columns.length, H = ask.h + TOP + FOOT, canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d')!;
  const chunks: Chunk[] = [], encoder = new VideoEncoder({ output: c => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ ms: c.timestamp / 1000, key: c.type === 'key', data }); }, error: e => { throw e; } });
  encoder.configure({ codec: 'vp09.00.31.08', width: W, height: H, bitrate: ask.bitrate, framerate: ask.fps, latencyMode: 'quality' });
  const from = ask.from ?? 0, stills: { t: number; label: string; images: string[] }[] = [];
  for (let i = 0; i <= Math.round((from + ask.seconds) * ask.fps); i++) {
    const t = i / ask.fps, shown = t >= from - 1e-9;
    if (shown) { g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H); }
    const still = shown ? ask.stills?.find(s => Math.abs(s.t - t) < 0.5 / ask.fps) : undefined, images: string[] = [];
    for (const [k, col] of columns.entries()) {
      setStancePlay(col.c.proposal);
      const f = col.loop.step(t); col.standard?.present(0); if (!shown) continue;
      col.frames.push(f); renderer.render(col.scene, col.cam); g.drawImage(renderer.domElement, k * ask.w, TOP);
      if (still) images.push(renderer.domElement.toDataURL('image/jpeg', 0.8));
      g.font = '15px "Microsoft YaHei", sans-serif'; g.fillStyle = col.c.proposal ? '#1c5a3a' : '#555'; g.textAlign = 'center'; g.fillText(col.c.title, (k + 0.5) * ask.w, 20);
      const why = col.c.proposal && f.why && t - f.why.t < 3.2 ? WHY[f.why.why] : '';
      if (why) { g.font = '14px "Microsoft YaHei", sans-serif'; g.fillStyle = '#1c5a3a'; g.fillText(why, (k + 0.5) * ask.w, TOP + ask.h + 18); }
    }
    if (!shown) continue;
    if (still) stills.push({ t, label: still.label, images });
    const s = columns[0].script, now = inside(s.speaking, t) ? '她在说' : inside(s.waiting, t) || inside(s.preparing, t) ? '她在想' : inside(s.typing, t) ? '你在打字' : s.speaking ? '安静' : '';
    if (now) { g.font = 'bold 13px "Microsoft YaHei", sans-serif'; const w = g.measureText(now).width + 16; g.fillStyle = 'rgba(40,40,40,.72)'; g.fillRect(6, TOP + 6, w, 22); g.fillStyle = '#fff'; g.textAlign = 'left'; g.fillText(now, 14, TOP + 22); }
    const frame = new VideoFrame(canvas, { timestamp: Math.round((t - from) * 1e6), duration: Math.round(1e6 / ask.fps) });
    encoder.encode(frame, { keyFrame: Math.round((t - from) * ask.fps) % (2 * ask.fps) === 0 }); frame.close();
    while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
  }
  await encoder.flush(); encoder.close();
  const numbers = columns.map(({ c, frames }) => { const f = frames.filter(v => v.t > 2.5), far = (get: (v: StandFrame) => number) => { const s = f.map(v => Math.abs(get(v))).sort((a, b) => a - b); return s[Math.floor(s.length * 0.95)]; };
    return { title: c.title, straight: 100 * f.filter(straight).length / f.length, tilt: far(v => v.pelvisTilt), shoulders: far(v => v.shoulderTilt), knees: far(v => v.kneeL - v.kneeR), changes: weightChanges(f, 15).length, reasons: new Set(f.map(v => v.why?.t)).size }; });
  for (const col of columns) { col.loop.close(); col.body.dispose(); } renderer.dispose(); renderer.forceContextLoss(); setStancePlay(null); Math.random = random;
  const data = webm(chunks, W, H, ask.seconds * 1000 + 1000 / ask.fps); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
  return { video: btoa(text), width: W, height: H, stills, numbers };
};
