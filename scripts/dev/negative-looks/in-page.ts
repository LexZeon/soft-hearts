// The negative looks and surprise in the window's own frame loop, rendered in a headless page: ./film.mjs starts it. `small`: her as she stands in the
// small window (420 × 640), nothing scaled; `full`: as near as full screen has her. `runs` says what happens to her when; `on`: the new looks or as it was.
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
import { cardOf, dispositionsOf, momentView, type HurtModel } from '../i263-hurt/scenes';
import { setNegativeLooksOn } from '../../../shared/mood';
import { sceneView } from '../../../tests/helpers/mood-show-scene';
import { mp4, type AvcChunk } from '../real-looking/mp4';

export type NegativeMood = 'calm' | 'angry' | 'hurt' | 'cry' | 'sad' | 'surprise' | 'shy' | 'longing' | 'happy';
export interface NegativeAsk { model: HurtModel; url: string; /** The file is not that character's own model. */ outside?: boolean; on: boolean; runs: { t: number; mood: NegativeMood }[]; at?: number[]; film?: { from: number; to: number; fps: number; /** Keep the pictures in the page for pair() instead of an mp4. */ keep?: boolean; line?: { t: number; text: string }[] }; view: 'small' | 'full' | 'face' | 'hands'; seed?: number; /** A chart of face shapes: from the second given on these alone are on her face. */ chart?: { expr?: Record<string, number>; named?: Record<string, number> }[] }
const scene = new T.Scene(); scene.background = new T.Color('#8898a6'); addStageLights(scene);
const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
let renderer: T.WebGLRenderer | null = null;
const pictures: Blob[][] = [];
const SIZE = { small: [420, 640], full: [640, 640], face: [400, 400], hands: [460, 400] } as const;

(window as unknown as { negative: unknown }).negative = async (ask: NegativeAsk) => {
  const random = Math.random; let x = ask.seed ?? 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  setMoodShowOn(true); setStanceOn(true);
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' && !ask.outside } as never, loadMmd: loadModel } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded;
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const deform = defaultDeformSettings(); figure.configureJelly({ deform: { ...deform, enabled: true, tools: { ...deform.tools, puff: { ...deform.tools.puff, enabled: true } } } } as never);
  const h = figure.heightUnits, y0 = mesh.getWorldPosition(new T.Vector3()).y, x0 = figure.head!.getWorldPosition(new T.Vector3()).x, [W, H] = SIZE[ask.view];
  renderer ??= fileOrderRenderer(new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })); renderer.setPixelRatio(1); renderer.outputColorSpace = T.SRGBColorSpace; renderer.setSize(W, H);
  const camera = new T.PerspectiveCamera(26, 0.62, 0.01, 400); camera.position.set(x0, y0 + h * 0.52, h * 2.42); camera.lookAt(x0, y0 + h * 0.5, 0); camera.updateMatrixWorld();
  const mid = ask.view === 'small' ? 0.5 : ask.view === 'full' ? 0.74 : ask.view === 'hands' ? 0.52 : 0.89, tall = ask.view === 'small' ? 1.1 : ask.view === 'full' ? 0.62 : ask.view === 'hands' ? 0.36 : 0.26;
  const lens = new T.PerspectiveCamera(2 * Math.atan(tall / 2 / 2.42) * 180 / Math.PI, W / H, 0.01, 400); lens.position.set(x0, y0 + h * mid, h * 2.42); lens.lookAt(x0, y0 + h * mid, 0); lens.updateMatrixWorld();
  const card = cardOf(ask.model), id = `neg-${ask.model}`, viewOf = (mood: NegativeMood, i: number) => ({ ...(mood === 'hurt' ? momentView(ask.model, 'hurt', true, { parameters: card, characterId: id }) : mood === 'cry' ? momentView(ask.model, 'sad', true, { parameters: card, characterId: id })
    : sceneView(card, mood === 'angry' ? 'upset-plain' : mood === 'surprise' ? 'calm' : mood, id)), revision: 10 + i });
  const runs = ask.runs.map((r, i) => ({ ...r, view: viewOf(r.mood, i) })), at = (t: number) => runs.findLast(r => t >= r.t) ?? runs[0]!;
  setNegativeLooksOn(ask.on);
  const loop = await standLoop({ mesh, figure, body, camera, scene, profile, standard, reviewed }, { seconds: 90, pointer: () => ({ x: 0.1, y: 0.3 }), view: t => at(t).view as never, extra: () => ({ follow: false }),
    before: (t, face) => { for (const r of runs) if (r.mood === 'surprise' && !(r as { done?: boolean }).done && t >= r.t) { (r as { done?: boolean }).done = true; face.show('surprise', { onset: 'quick', intensity: 0.85, holdS: 1.3 }); } } },
    { dispositions: dispositionsOf(ask.model), characterId: id, width: 420, height: 640, seed: ask.seed ?? 41 });
  let shown = -1; if (ask.chart) { const own = loop.face.frame.bind(loop.face); loop.face.frame = (dt, env) => { const f = own(dt, env), c = ask.chart![shown]; return c ? { ...f, expr: c.expr ?? {}, exprNamed: c.named ?? {}, softLids: 0 } as never : f; }; }
  const blush = new WindowBlushState(); blush.attach(loaded.painter); blush.refresh(loop.face, () => {}, ask.url, true);
  const fps = ask.film?.fps ?? 30, end = ask.film?.to ?? Math.max(...ask.at!), shots: string[] = [], notes: unknown[] = [];
  const canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d')!, chunks: AvcChunk[] = []; let avcC = new Uint8Array(0), encoder: VideoEncoder | null = null;
  const kept: Blob[] = [];
  if (ask.film && !ask.film.keep) { encoder = new VideoEncoder({ error: e => { throw e; }, output: (c, meta) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ key: c.type === 'key', data });
      const d = meta?.decoderConfig?.description; if (d) avcC = new Uint8Array(d instanceof ArrayBuffer ? d.slice(0) : (d as ArrayBufferView).buffer.slice((d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteOffset + (d as ArrayBufferView).byteLength) as ArrayBuffer); } });
    encoder.configure({ codec: 'avc1.42e01f', width: W, height: H, bitrate: 2_500_000, framerate: fps, latencyMode: 'realtime', avc: { format: 'avc' } }); }
  const t0 = performance.now(); let steps = 0;
  for (let i = 0; i <= Math.round(end * fps); i++) {
    const t = i / fps; if (ask.chart) shown = Math.floor(t) - 2; const s0 = performance.now(), f = loop.step(t); steps += performance.now() - s0; standard?.present(0);
    const face = loop.face.getState(); blush.painter?.update(face.blushPath === 'painted' ? face.blush : 0, 1000 / fps);
    const still = ask.at?.some(a => Math.round(a * fps) === i), filmed = ask.film && t >= ask.film.from; if (!still && !filmed) continue;
    if (ask.view === 'face') { const p = figure.head!.getWorldPosition(new T.Vector3()); lens.position.x += (p.x - lens.position.x) * 0.1; lens.position.y += (p.y + h * 0.05 - lens.position.y) * 0.1; lens.updateMatrixWorld(); }
    renderer.render(scene, lens);
    if (still) { shots.push(renderer.domElement.toDataURL('image/png').split(',')[1]!); notes.push({ t, headPitch: f.headPitch, headYaw: f.headYaw, headTilt: f.headTilt, chestYaw: f.chestYaw, eyeYaw: f.eyeYaw, eyePitch: f.eyePitch, handL: f.handL, handR: f.handR, expr: (face as { expr: unknown }).expr, morphs: i === 0 ? profile.morphNames : undefined }); }
    if (filmed && ask.film!.keep) { g.drawImage(renderer.domElement, 0, 0); kept.push(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.93 })); }
    else if (filmed) { g.drawImage(renderer.domElement, 0, 0); const n = chunks.length, frame = new VideoFrame(canvas, { timestamp: Math.round((i - Math.round(ask.film!.from * fps)) * 1e6 / fps) }); encoder!.encode(frame, { keyFrame: (i - Math.round(ask.film!.from * fps)) % 30 === 0 }); frame.close(); void n; while (encoder!.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 1)); }
  }
  let film = ''; if (encoder) { await encoder.flush(); encoder.close(); const data = mp4(chunks, avcC, W, H, fps); for (let i = 0; i < data.length; i += 32768) film += String.fromCharCode(...data.subarray(i, i + 32768)); film = btoa(film); }
  const names = profile.morphNames ?? Object.keys(mesh.morphTargetDictionary ?? {});
  blush.clear(); loop.close(); scene.remove(mesh); body.dispose(); Math.random = random;
  if (kept.length) pictures.push(kept);
  return { shots, notes, film, W, H, names, slots: Object.keys((loop as unknown as { face: { rig?: { slots: object } } }).face.rig?.slots ?? {}), ms: { all: performance.now() - t0, stepPerFrame: steps / (end * fps) } };
};

/** The last two runs kept, side by side with what she feels written under them: before left, now right. */
(window as unknown as { pair: unknown }).pair = async (o: { W: number; H: number; fps: number; from: number; heads: [string, string]; says: { t: number; text: string }[] }) => {
  const [left, right] = pictures.splice(0, 2), W = o.W * 2, H = o.H + 56, c = new OffscreenCanvas(W, H), g = c.getContext('2d')!, chunks: AvcChunk[] = []; let avcC = new Uint8Array(0);
  const encoder = new VideoEncoder({ error: e => { throw e; }, output: (k, meta) => { const data = new Uint8Array(k.byteLength); k.copyTo(data); chunks.push({ key: k.type === 'key', data }); const d = meta?.decoderConfig?.description; if (d) avcC = new Uint8Array(d as ArrayBuffer).slice(); } });
  encoder.configure({ codec: 'avc1.420029', width: W, height: H, bitrate: 5_000_000, framerate: o.fps, latencyMode: 'realtime', avc: { format: 'avc' } });
  for (let i = 0; i < Math.min(left!.length, right!.length); i++) {
    const [a, b] = await Promise.all([createImageBitmap(left![i]!), createImageBitmap(right![i]!)]); g.fillStyle = '#26313b'; g.fillRect(0, 0, W, H); g.drawImage(a, 0, 0); g.drawImage(b, o.W, 0); a.close(); b.close();
    g.fillRect(o.W - 1, 0, 2, o.H); g.fillStyle = '#fff'; g.font = '20px "Microsoft YaHei"'; g.textAlign = 'left'; g.fillText(o.heads[0], 14, 30); g.fillText(o.heads[1], o.W + 14, 30);
    g.font = '26px "Microsoft YaHei"'; g.textAlign = 'center'; g.fillText(o.says.findLast(s => o.from + i / o.fps >= s.t)?.text ?? '', W / 2, o.H + 38);
    const f = new VideoFrame(c, { timestamp: Math.round(i * 1e6 / o.fps) }); encoder.encode(f, { keyFrame: i % 30 === 0 }); f.close(); while (encoder.encodeQueueSize > 4) await new Promise(r => setTimeout(r, 2));
  }
  await encoder.flush(); encoder.close(); const data = mp4(chunks, avcC, W, H, o.fps); let film = ''; for (let i = 0; i < data.length; i += 32768) film += String.fromCharCode(...data.subarray(i, i + 32768)); return btoa(film);
};
