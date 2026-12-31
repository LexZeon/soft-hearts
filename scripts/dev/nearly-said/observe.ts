// 话到嘴边, rendered in a headless browser page (bundled by ./capture.mjs): a bundled model in the window's own frame loop (../i292-standing/loop.ts)
// while a drawn box is written in and emptied, with the feature on or off. The same motion the app shows, without the app; the box is a drawing.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { WindowNearlySaid } from '../../../src/unbound/window-mode/window-nearly-said';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import type { NearlyCharacter, NearlyManner } from '../../../shared/behaviors/nearly-said';
import { herView, type Her } from '../../../tests/helpers/mood-body-view';
import { mp4, type AvcChunk } from '../caught-looking/mp4';
import { standLoop } from '../i292-standing/loop';

const scene = new T.Scene(); addStageLights(scene);
const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
let renderer: T.WebGLRenderer | null = null;
const LINE = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
export interface NearlyAsk {
  model: 'gene' | 'mumi' | 'one'; url: string; on: boolean; w: number; h: number; view: 'window' | 'bust'; seconds: number; character?: Partial<NearlyCharacter>; her?: Her; manner?: NearlyManner;
  /** What is written in the box from second 1.5 on, and the second it is taken out again. */
  text: string; emptied: number; /** Pictures at these seconds, or every frame (`film`). */ at?: number[]; film?: boolean; /** She looks once more this long after. */ later?: number; hint?: string;
}
const BAR = 46, FROM = 1.5;
/** The box as it is at `t`: written one character at a time with a stop in the middle, then taken out quickly. */
export function boxAt(ask: Pick<NearlyAsk, 'text' | 'emptied'>, t: number): string {
  const all = [...ask.text], out = 0.9, full = ask.emptied - out - 1.2, n = t < FROM ? 0 : t < full ? all.length * (t - FROM) / (full - FROM) : t < ask.emptied - out ? all.length : t < ask.emptied ? all.length * (ask.emptied - t) / out : 0;
  return all.slice(0, Math.round(n)).join('');
}
(window as unknown as { nearlyRender: unknown }).nearlyRender = async (ask: NearlyAsk) => {
  const real = Math.random; Math.random = LINE(19);
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded, H = ask.h - BAR;
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true); scene.background = new T.Color('#e9e4dd');
  const head = figure.head!.getWorldPosition(new T.Vector3()), h = figure.heightUnits, y0 = mesh.getWorldPosition(new T.Vector3()).y;
  renderer ??= new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.w, H); renderer.outputColorSpace = T.SRGBColorSpace;
  const shot = ask.view === 'bust' ? { fov: 20, d: h * 0.92, y: y0 + h * 0.86 } : { fov: 26, d: h * 2.42, y: y0 + h * 0.5 };
  const camera = new T.PerspectiveCamera(shot.fov, ask.w / H, 0.01, 400); camera.position.set(head.x, shot.y, head.z + shot.d); camera.lookAt(head.x, shot.y, head.z); camera.updateMatrixWorld();
  const view = herView(ask.her), character = { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50, ...ask.character };
  const nearly = new WindowNearlySaid(LINE(7), () => ask.on), script = nearly.script as any, begin = script.begin.bind(script);
  // She chooses again until it is the manner the picture is about, by her own numbers (one she never picks throws).
  script.begin = (...a: unknown[]) => { for (let n = 0; n < 3000; n++) { begin(...a); if (!ask.manner || script.manner === ask.manner) { if (ask.later !== undefined) script.drive.laterS = ask.later; return; } } throw new Error(`never ${ask.manner}`); };
  const loop = await standLoop({ mesh, figure, body, camera, scene, profile, standard, reviewed }, { seconds: ask.seconds, view: () => view, pointer: () => ({ x: 0.75, y: -0.95 }), typing: [[FROM, ask.emptied - 0.1]], cleared: [ask.emptied] }, { dispositions: character, characterId: `nearly-${ask.model}`, width: ask.w, height: H });
  (loop.lively as any).nearly = nearly;
  const images: string[] = [], notes: unknown[] = [], fps = 30, want = [...ask.at ?? []]; let done = false;
  for (let i = 0; i <= ask.seconds * fps; i++) {
    const t = i / fps; if (!done && t >= ask.emptied) { done = true; nearly.cue('emptied', view, true); }
    const f = loop.step(t); standard?.present(0);
    let take = ask.film === true && t >= 0.8; if (want.length && t >= want[0]!) { want.shift(); take = true; notes.push({ t: +t.toFixed(2), beat: script.beat, manner: script.manner, headYaw: Math.round(f.headYaw), eyeYaw: Math.round(f.eyeYaw) }); }
    if (!take) continue;
    renderer.render(scene, camera);
    const c = document.createElement('canvas'); c.width = ask.w; c.height = ask.h; const g = c.getContext('2d')!; g.drawImage(renderer.domElement, 0, 0); bar(g, ask, t);
    images.push(c.toDataURL(ask.film ? 'image/jpeg' : 'image/png', 0.9)); if (ask.film) notes.push([+t.toFixed(3), script.beat]);
  }
  loop.close(); scene.remove(mesh); body.dispose(); Math.random = real;
  return { images, notes };
};
function bar(g: CanvasRenderingContext2D, ask: NearlyAsk, t: number): void {
  const y = ask.h - BAR, text = boxAt(ask, t); g.fillStyle = '#e9e4dd'; g.fillRect(0, y, ask.w, BAR); g.beginPath(); g.roundRect(8, y + 6, ask.w - 16, BAR - 14, 10); g.fillStyle = '#fff'; g.fill(); g.strokeStyle = '#c9cddb'; g.lineWidth = 1; g.stroke();
  g.font = '14px "Microsoft YaHei UI", sans-serif'; g.textBaseline = 'middle'; const mid = y + 6 + (BAR - 14) / 2; g.fillStyle = text ? '#232738' : '#9298ad'; g.fillText(text || (ask.hint ?? ''), 18, mid);
  if (Math.floor(t * 2) % 2 === 0) { g.fillStyle = '#B93A47'; g.fillRect(19 + (text ? g.measureText(text).width : -3), mid - 8, 1.5, 16); }
}
(window as unknown as { nearlyFilm: unknown }).nearlyFilm = async (ask: { images: string[]; w: number; h: number; bitrate: number }) => {
  const chunks: AvcChunk[] = [], canvas = new OffscreenCanvas(ask.w, ask.h), g = canvas.getContext('2d')!; let avcC = new Uint8Array(0);
  const encoder = new VideoEncoder({ error: e => { throw e; }, output: (c, meta) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ key: c.type === 'key', data });
    const d = meta?.decoderConfig?.description; if (d) avcC = new Uint8Array(d instanceof ArrayBuffer ? d.slice(0) : (d as ArrayBufferView).buffer.slice((d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteOffset + (d as ArrayBufferView).byteLength) as ArrayBuffer); } });
  encoder.configure({ codec: 'avc1.42e01f', width: ask.w, height: ask.h, bitrate: ask.bitrate, framerate: 30, latencyMode: 'realtime', avc: { format: 'avc' } });
  for (const [i, src] of ask.images.entries()) {
    const img = new Image(); img.src = src; await img.decode(); g.drawImage(img, 0, 0, ask.w, ask.h);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / 30) }); encoder.encode(frame, { keyFrame: i % 60 === 0 }); frame.close();
    while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
  }
  await encoder.flush(); encoder.close();
  const data = mp4(chunks, avcC, ask.w, ask.h, 30); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
  return btoa(text);
};
