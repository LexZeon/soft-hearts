// Her talk moves as drawn: the companion window's own frame loop (../i292-standing/loop.ts) with her clip layer over it (window-clips.ts), in a
// headless page (./page.mjs). One column per way of moving; every column its own body, the same random numbers, the same script. Gives a strip of
// moments (PNG), a film (MP4) and the numbers per frame. What plays is what the window plays; nothing is posed for the picture.
import * as T from 'three';
import { loadModel } from '../../../src/unbound/model-load';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { WindowClips } from '../../../src/unbound/window-mode/window-clips';
import { WindowPhysics } from '../../../src/unbound/window-mode/window-physics';
import { WindowUnderLayer } from '../../../src/unbound/window-mode/window-under-layer';
import { loadLibraryClip } from '../../../src/unbound/window-mode/window-motion-load';
import { addStageLights, isChatGestureTrack } from '../../../src/stage';
import { smoothCapturedClip } from '../../../src/senses';
import { loadClip } from '../../../src/unbound/figure';
import { figureBone } from '../../../src/unbound/model/figure-bones';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { herView, type Her } from '../../../tests/helpers/mood-body-view';
import { mp4, type AvcChunk } from '../real-looking/mp4';
import { TALK_MOVES } from '../../../shared/behaviors/talk-moves';
import { standLoop } from '../i292-standing/loop';

const B = 'https://trial.invalid/', GENE = `${B}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions`;
const CLIPS: Record<string, { url: string; s?: number }> = {
  explain: { url: `${B}genea-2022/genea-2022-gestures/78e7cf914e0679d94fe24410452e4f63e4860ccf/motions/gesture/speaking-gesture-2.vmd`, s: 6 },
  upbeat: { url: `${B}mpi-embm/mpi-embm-gestures/c379688214b270a17f5d7312691a12b7c69312bb/motions/gesture/conversation-joy.vmd`, s: 2.933333 },
  thinking: { url: `${GENE}/reaction/thinking.vmd` }, sleepy: { url: `${GENE}/expression/sleepy.vmd` },
};
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', B)).then(r => r.arrayBuffer()));
export interface Column { title: string; her?: Her; old?: { clip: string; strength: number }; held?: { clip: string; frame: number; weight: number }; move?: { id: string; side?: 'left' | 'right'; size?: number; pace?: number; close?: number }; stopAt?: number;
  /** Several one after another instead of one at `playAt`. */
  script?: { at: number; old?: { clip: string; strength: number }; move?: { id: string; side?: 'left' | 'right' } }[] }
export interface Ask { model: string; url: string; columns: Column[]; seconds: number; playAt: number; speaking?: [number, number][]; view: 'front' | 'three' | 'side'; near?: boolean; w: number; h: number; fps: number;
  strip?: { from: number; to: number; count: number; perRow?: number }; film?: boolean; line?: string; physics?: boolean }
const D = 180 / Math.PI, at = (o: T.Object3D) => o.getWorldPosition(new T.Vector3());

async function column(ask: Ask, c: Column) {
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never, loadMmd: loadModel } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded, scene = new T.Scene();
  scene.background = new T.Color('#c9ccc6'); addStageLights(scene);
  figure.setClips({ pose: await loadClip(`${GENE}/pose/stand.vmd`, mesh, transform), gesture: null, expression: null }, false);
  const clips = new WindowClips(mesh, () => 0), under = new WindowUnderLayer(c.held ? [await heldWriter(mesh, transform, c.held)] : []).over(clips);
  figure.setMotionLayer(under);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const physics = new WindowPhysics();
  if (ask.physics !== false) { await physics.attach(figure, standard?.springs ?? null); await physics.set({ hair: { enabled: true, strength: 1 }, chest: { enabled: true, strength: 0.5 } } as never); }
  const head = at(figure.head!), h = figure.heightUnits, y0 = at(mesh).y, cam = new T.PerspectiveCamera(ask.near ? 17 : 27, ask.w / ask.h, 0.01, 400);
  const a = (ask.view === 'front' ? 4 : ask.view === 'three' ? 34 : 88) / D, mid = y0 + h * (ask.near ? 0.72 : 0.5);
  cam.position.set(head.x + Math.sin(a) * h * 2.42, mid, head.z + Math.cos(a) * h * 2.42); cam.lookAt(head.x, mid, head.z); cam.updateMatrixWorld();
  const stage = new T.PerspectiveCamera(32, 420 / 640, 0.1, 3000); stage.position.set(head.x, y0 + h * 0.54, head.z + h * 2.42); stage.lookAt(head.x, y0 + h * 0.5, head.z); stage.updateMatrixWorld();
  const view = herView(c.her ?? {}), steps = c.script ?? (c.old || c.move ? [{ at: ask.playAt, old: c.old, move: c.move }] : []), clipOf = new Map<string, T.AnimationClip>();
  for (const name of new Set(steps.flatMap(s => s.old ? [s.old.clip] : []))) { const clip = await loadLibraryClip(CLIPS[name].url, mesh, transform); clip.duration = CLIPS[name].s!; smoothCapturedClip(clip, isChatGestureTrack); clipOf.set(name, clip); }
  let next = 0, stopped = false;
  const speakingAt = (t: number) => (ask.speaking ?? []).some(([x, y]) => t >= x && t < y);
  const loop = await standLoop({ mesh, figure, body, camera: stage, scene, profile, standard, reviewed }, { seconds: ask.seconds, view: () => view, pointer: () => ({ x: 0.05, y: 0.2 }), speaking: ask.speaking,
    before: t => {
      while (next < steps.length && t >= steps[next].at) {
        const step = steps[next++] as { old?: { clip: string; strength: number }; move?: NonNullable<Column['move']> }, m = step.move;
        if (step.old) clips.chat.play({ id: `look${next}`, clip: clipOf.get(step.old.clip)!, strength: step.old.strength });
        else if (m) clips.playTalk({ id: `look${next}`, move: TALK_MOVES.find(k => k.id === m.id)!, side: m.side ?? 'right', manner: { size: m.size ?? 1, pace: m.pace ?? 1, close: m.close ?? 0 } });
      }
      if (!stopped && c.stopAt !== undefined && t >= c.stopAt) { stopped = true; clips.yieldChat(); }
      clips.chat.moves.heard = { open: body.mouth?.shownOpen ?? 0, speaking: speakingAt(t) };
    } });
  const bones = ['左手首', '右手首', '左ひじ', '右ひじ', '左腕', '右腕', '頭', '上半身2'].map(n => figureBone(mesh, [n])); // ui-zh-ok: MMD bone names inside the model file
  const turn = bones.map(() => null as T.Quaternion | null), place = bones.map(() => null as T.Vector3 | null), mm = 1600 / h;
  const numbers: { t: number; turn: number[]; move: number[]; weight: number }[] = [];
  /** World turn (deg) and way (mm at 1.6 m) of each tracked joint since the last frame. */
  const measure = (t: number) => { const row = { t, turn: [] as number[], move: [] as number[], weight: clips.chat.getState().weight };
    bones.forEach((b, i) => { if (!b) { row.turn.push(NaN); row.move.push(NaN); return; } const q = b.getWorldQuaternion(new T.Quaternion()).normalize(), p = at(b); row.turn.push(turn[i] ? q.angleTo(turn[i]!) * D : 0); row.move.push(place[i] ? p.distanceTo(place[i]!) * mm : 0); turn[i] = q; place[i] = p; });
    numbers.push(row); };
  return { scene, cam, loop, standard, body, clips, measure, numbers, physics };
}
async function heldWriter(mesh: T.SkinnedMesh, transform: never | undefined, held: NonNullable<Column['held']>) {
  const clip = await loadLibraryClip(CLIPS[held.clip].url, mesh, transform), rows = clip.tracks.filter(t => t.name.endsWith('.quaternion')).flatMap(t => {
    const bone = mesh.skeleton.bones.find(b => t.name === `.bones[${b.name}].quaternion`); if (!bone || /足|ＩＫ|センター|グルーブ/.test(bone.name)) return []; // ui-zh-ok: MMD bone names inside the model file
    const v = t.createInterpolant().evaluate(held.frame / 30); return [{ bone, q: new T.Quaternion(v[0], v[1], v[2], v[3]) }]; });
  let w = 0; return { armsHeld: held.weight, write(port: { blend(b: T.Bone, q: T.Quaternion, w: number): void }, dt: number) { w = Math.min(held.weight, w + dt * 0.4); for (const r of rows) port.blend(r.bone, r.q, w); } };
}

const b64 = (data: Uint8Array) => { let s = ''; for (let i = 0; i < data.length; i += 32768) s += String.fromCharCode(...data.subarray(i, i + 32768)); return btoa(s); };
(window as unknown as { film: unknown }).film = async (ask: Ask) => {
  const random = Math.random; let x = 19; const seeded = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const columns = []; for (const c of ask.columns) { x = 19; Math.random = seeded; columns.push({ ...await column(ask, c), state: 19 }); }
  const n = columns.length, BAR = ask.film ? 44 : 0, W = Math.ceil(ask.w * n / 2) * 2, H = Math.ceil((ask.h + BAR) / 2) * 2;
  const s = ask.strip, per = s?.perRow ?? s?.count ?? 1, rows = s ? Math.ceil(s.count / per) : 0, LAB = 20;
  const strip = s ? new OffscreenCanvas(per * ask.w, n * rows * (ask.h + LAB)) : null, sg = strip?.getContext('2d') ?? null; if (sg) { sg.fillStyle = '#fff'; sg.fillRect(0, 0, strip!.width, strip!.height); }
  const canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d')!, chunks: AvcChunk[] = []; let avcC = new Uint8Array(0);
  const encoder = ask.film ? new VideoEncoder({ error: e => { throw e; }, output: (c, meta) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ key: c.type === 'key', data });
    const d = meta?.decoderConfig?.description as ArrayBuffer | ArrayBufferView | undefined; if (d) avcC = d instanceof ArrayBuffer ? new Uint8Array(d.slice(0)) : new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) as ArrayBuffer); } }) : null;
  encoder?.configure({ codec: 'avc1.640028', width: W, height: H, bitrate: 3_500_000, framerate: ask.fps, latencyMode: 'quality', avc: { format: 'avc' } });
  const times = s ? Array.from({ length: s.count }, (_, i) => s.from + (s.to - s.from) * i / Math.max(1, s.count - 1)) : [], first = encoder ? 0 : Infinity;
  for (let i = 0; i <= Math.round(ask.seconds * ask.fps); i++) {
    const t = i / ask.fps, cells = times.map((w, k) => Math.abs(w - t) < 0.5 / ask.fps ? k : -1).filter(k => k >= 0), filmed = t >= first && encoder;
    if (filmed) { g.fillStyle = '#20262c'; g.fillRect(0, 0, W, H); }
    for (const [k, col] of columns.entries()) {
      x = col.state; Math.random = seeded; col.loop.step(t); col.standard?.present(1 / ask.fps); col.measure(t); col.state = x;
      if (!cells.length && !filmed) continue;
      renderer.render(col.scene, col.cam);
      if (filmed) { g.drawImage(renderer.domElement, k * ask.w, 0); g.fillStyle = '#fff'; g.font = '17px "Microsoft YaHei", sans-serif'; g.fillText(ask.columns[k].title, k * ask.w + 10, ask.h + 28, ask.w - 16); }
      for (const c of cells) { const X = (c % per) * ask.w, Y = (k * rows + Math.floor(c / per)) * (ask.h + LAB); sg!.drawImage(renderer.domElement, X, Y); sg!.fillStyle = '#222'; sg!.font = '13px "Microsoft YaHei", sans-serif'; sg!.fillText(`${c % per ? '' : ask.columns[k].title + ' '}${(t - ask.playAt).toFixed(2)}s`, X + 4, Y + ask.h + 15, ask.w - 6); }
    }
    if (filmed) { const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / ask.fps) }); encoder.encode(frame, { keyFrame: i % 60 === 0 }); frame.close(); while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2)); }
  }
  let video = ''; if (encoder) { await encoder.flush(); encoder.close(); video = b64(mp4(chunks, avcC, W, H, ask.fps)); }
  const image = strip ? b64(new Uint8Array(await (await strip.convertToBlob({ type: 'image/png' })).arrayBuffer())) : '';
  const numbers = columns.map(c => c.numbers);
  for (const c of columns) { c.loop.close(); void c.physics.attach(null); c.clips.dispose(); c.body.dispose(); }
  renderer.dispose(); renderer.forceContextLoss(); Math.random = random;
  return { image, video, numbers };
};
