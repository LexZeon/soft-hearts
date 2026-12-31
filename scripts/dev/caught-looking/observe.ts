// 偷看你，被你抓到了, rendered in a headless browser page (bundled by ./capture.mjs): a bundled model in the window's own frame loop
// (../i292-standing/loop.ts) with the feature on or off, your cursor moved by a script. The same motion the app shows, without the app.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { WindowCaughtLooking, cursorOnHer } from '../../../src/unbound/window-mode/window-caught-looking';
import { WindowBlush } from '../../../src/unbound/window-mode/window-blush';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { type CaughtCharacter, type CaughtManner, type Pretend } from '../../../shared/behaviors/caught-looking';
import { herView, type Her } from '../../../tests/helpers/mood-body-view';
import { MMD_UNIT_M } from '../../../shared/unbound/world';
import { mp4, type AvcChunk } from './mp4';
import { standLoop } from '../i292-standing/loop';

const scene = new T.Scene(); addStageLights(scene);
const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
let renderer: T.WebGLRenderer | null = null;
const LINE = (s: number) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

export interface CaughtAsk {
  model: 'gene' | 'mumi' | 'one'; url: string; on: boolean; w: number; h: number; view: 'window' | 'bust'; seconds: number; background?: string;
  character?: Partial<CaughtCharacter>; her?: Her; manner?: CaughtManner; pretend?: Pretend; second?: boolean;
  /** Seconds into her look when your cursor comes to her face; null: it never does. `leaves`: it goes away again this long after. */
  comes: number | null; leaves?: number;
  /** Without the feature: the second your cursor comes to her face. */
  comesAt?: number;
  /** Pictures: "beat+seconds". Or every frame (`film`). */
  at?: string[]; film?: boolean;
}
(window as unknown as { caughtRender: unknown }).caughtRender = async (ask: CaughtAsk) => {
  const real = Math.random; Math.random = LINE(19);
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded;
  const painter = new WindowBlush(mesh, figure.head as T.Bone, eyeBones(mesh)); // while she is still at rest: the painted blush, as the stage makes it
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true); scene.background = new T.Color(ask.background ?? '#ece4dc');
  const head = figure.head!.getWorldPosition(new T.Vector3()), h = figure.heightUnits, y0 = mesh.getWorldPosition(new T.Vector3()).y;
  renderer ??= new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const shot = ask.view === 'bust' ? { fov: 20, d: h * 0.86, y: y0 + h * 0.875 } : { fov: 26, d: h * 2.42, y: y0 + h * 0.5 };
  const camera = new T.PerspectiveCamera(shot.fov, ask.w / ask.h, 0.01, 400); camera.position.set(head.x, shot.y, head.z + shot.d); camera.lookAt(head.x, shot.y, head.z); camera.updateMatrixWorld();
  const view = herView(ask.her); (view as any).herLife = { activity: 'company', since: 0, until: 0, source: 'rule', lookUp: null, userFocus: 0.8 };
  const character = { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50, ...ask.character };
  const caught = new WindowCaughtLooking(LINE(7), () => ask.on), events: string[] = []; until(ask, caught.script); caught.onEvent = e => events.push(e);
  let pointer = { x: 0.96, y: -0.7 }; const from = { ...pointer }; let was = 'idle', since = 0, arrived: number | null = null;
  const eyes = figure.face!.eyes, face = () => { const p = figure.head!.localToWorld(new T.Vector3(eyes.x, eyes.y, eyes.z).divideScalar(MMD_UNIT_M)).project(camera); return { x: p.x + 0.06, y: p.y - 0.07 }; };
  const loop = await standLoop({ mesh, figure, body, camera, scene, profile, standard, reviewed }, { seconds: ask.seconds, view: () => view, pointer: () => pointer }, { dispositions: character, characterId: `caught-${ask.model}`, width: ask.w, height: ask.h });
  (loop.lively as any).caught = caught; loop.face.setPainted(painter.build(null, true));
  const frameOf = loop.face.frame.bind(loop.face); let red = 0, redSize = 50; (loop.face as any).frame = (...a: Parameters<typeof frameOf>) => { const f = frameOf(...a); red = f.blushPath === 'painted' ? f.blush : 0; redSize = f.blushSize; return f; };
  const images: string[] = [], notes: unknown[] = [], fps = 30, want = new Map((ask.at ?? []).map(a => [a, a.split('+') as [string, string]]));
  for (let i = 0; i <= ask.seconds * fps; i++) {
    const t = i / fps, beat = caught.script.beat; if (beat !== was) { was = beat; since = t; }
    if (i === fps * 1.5) caught.soon();
    if (ask.comes !== null && arrived === null && beat === 'peek' && t - since >= ask.comes) arrived = t;
    if (ask.comesAt !== undefined && arrived === null && t >= ask.comesAt) arrived = t;
    if (arrived !== null) { const go = ask.leaves !== undefined && t > arrived + ask.leaves, k = Math.min(1, go ? 1 - (t - arrived - ask.leaves!) / 0.3 : (t - arrived) / 0.35), e = Math.max(0, k) ** 2 * (3 - 2 * Math.max(0, k)), to = face(); pointer = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e }; }
    const f = loop.step(t); standard?.present(0); painter.update(red, redSize);
    let take = ask.film === true && t >= 1.2;
    for (const [a, [b, s]] of want) if ((b === 't' ? t : caught.script.beat === b ? t - (caught.script.beat === was ? since : t) : -1) >= Number(s)) { take = true; want.delete(a); notes.push({ at: a, t, headYaw: Math.round(f.headYaw), eyeYaw: Math.round(f.eyeYaw), pretending: caught.script.pretending, manner: caught.script.manner, red: +red.toFixed(2) }); break; }
    if (!take) continue;
    renderer.render(scene, camera);
    const c = document.createElement('canvas'); c.width = ask.w; c.height = ask.h; const g = c.getContext('2d')!; g.drawImage(renderer.domElement, 0, 0); arrow(g, (pointer.x + 1) / 2 * ask.w, (1 - pointer.y) / 2 * ask.h);
    images.push(c.toDataURL(ask.film ? 'image/jpeg' : 'image/png', 0.9)); if (ask.film) notes.push([+t.toFixed(3), caught.script.beat]);
  }
  loop.close(); painter.dispose(); scene.remove(mesh); body.dispose(); Math.random = real;
  return { images, notes, events, spot: cursorOnHer(pointer, { camera, width: ask.w, height: ask.h }, figure) };
};
/** She chooses again until it is the manner and the pretence the picture is about (still by her own numbers: one she never picks throws). */
function until(ask: CaughtAsk, script: any): void {
  const meet = script.meet.bind(script);
  script.meet = (s: unknown) => { if (script.drive) return; for (let n = 0; n < 3000; n++) { meet(s); if ((!ask.manner || script.manner === ask.manner) && (!ask.pretend || script.pretending === ask.pretend) && (ask.second === undefined || script.drive.second === ask.second)) return; script.drive = null; script.manners = []; script.pretends = []; script.times.pop(); } throw new Error(`she never picks ${ask.manner} ${ask.pretend}`); };
}
const eyeBones = (mesh: T.SkinnedMesh): T.Bone[] => ['左目', '右目'].map(n => mesh.skeleton.bones.find(b => b.name === n)).filter(b => !!b) as T.Bone[]; // ui-zh-ok: MMD bone names inside the model file, not interface text
/** Your cursor, drawn as the system draws it. */
function arrow(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.save(); g.translate(x, y); g.scale(1.25, 1.25); g.beginPath(); for (const [a, b] of [[0, 0], [0, 17], [4, 13.4], [6.6, 19.4], [9.4, 18.2], [6.8, 12.4], [12, 12]]) g.lineTo(a!, b!);
  g.closePath(); g.fillStyle = '#fff'; g.strokeStyle = '#222'; g.lineWidth = 1.3; g.fill(); g.stroke(); g.restore();
}
(window as unknown as { caughtFilm: unknown }).caughtFilm = async (ask: { images: string[]; w: number; h: number; bitrate: number }) => {
  const chunks: AvcChunk[] = [], canvas = new OffscreenCanvas(ask.w, ask.h), g = canvas.getContext('2d')!; let avcC = new Uint8Array(0);
  const encoder = new VideoEncoder({ error: e => { throw e; }, output: (c, meta) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ key: c.type === 'key', data });
    const d = meta?.decoderConfig?.description; if (d) avcC = new Uint8Array(d instanceof ArrayBuffer ? d.slice(0) : (d as ArrayBufferView).buffer.slice((d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteOffset + (d as ArrayBufferView).byteLength) as ArrayBuffer); } });
  encoder.configure({ codec: 'avc1.42e01f', width: ask.w, height: ask.h, bitrate: ask.bitrate, framerate: 30, latencyMode: 'realtime', avc: { format: 'avc' } }); // realtime: no frame is reordered
  for (const [i, src] of ask.images.entries()) {
    const img = new Image(); img.src = src; await img.decode(); g.drawImage(img, 0, 0, ask.w, ask.h);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / 30) }); encoder.encode(frame, { keyFrame: i % 60 === 0 }); frame.close();
    while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
  }
  await encoder.flush(); encoder.close();
  const data = mp4(chunks, avcC, ask.w, ask.h, 30); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
  return btoa(text);
};
