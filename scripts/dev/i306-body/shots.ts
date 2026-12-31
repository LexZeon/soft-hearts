// I-306 package 2: one trigger, several states of hers, one column each, drawn from the companion window's own frame loop
// (../i292-standing/loop.ts) in a headless page (bundled by ./run.mjs). The view of each column is what the host would send
// (tests/helpers/mood-body-view.ts): A, B and M where the app keeps them.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { tapSpotOn } from '../../../src/unbound/window-mode/window-tap-move';
import { EMPTY_CONTACT } from '../../../src/mood/mood-feedback';
import { faceValues, setFaceCentre } from '../../../src/mood/mood-face/centred-reading';
import { setStanceOn } from '../../../shared/behaviors/stance';
import { chooseTasteFace } from '../../../shared/behaviors/taste-face';
import { herMoodNow } from '../../../shared/mood/reading';
import { MMD_UNIT_M } from '../../../shared/unbound/world';
import { herView, type Her } from '../../../tests/helpers/mood-body-view';
import { standLoop } from '../i292-standing/loop';
import { webm, type Chunk } from '../i292-standing/webm';

const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => r.arrayBuffer()));
const DISPOSITIONS = { shy: 50, clingy: 50, lively: 50, restrained: 50, soothable: 50, volatile: 50 };
export type Trigger = 'quiet' | 'pat' | 'tap' | 'loved' | 'disliked' | 'speaking';
export interface Ask { model: string; url: string; trigger: Trigger; columns: { her: Her; candidate?: boolean }[]; times: number[]; crop: 'body' | 'side' | 'head' | 'face'; w: number; h: number; film?: { seconds: number; fps: number } }

async function column(ask: Ask, c: Ask['columns'][number]) {
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded, scene = new T.Scene();
  scene.background = new T.Color('#c9ccc6'); addStageLights(scene);
  scene.traverse(o => { if ((o as T.Light).isLight) (o as T.Light).intensity *= 0.72; }); // the pictures only: pale faces stay readable when shrunk
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const at = (o: T.Object3D) => o.getWorldPosition(new T.Vector3()), head = at(figure.head!), h = figure.heightUnits, y0 = at(mesh).y;
  const cam = new T.PerspectiveCamera(ask.crop === 'head' ? 11 : ask.crop === 'face' ? 9.5 : ask.crop === 'side' ? 17 : 26, ask.w / ask.h, 0.01, 400);
  if (ask.crop === 'side') { // from her side, hips to the top of her head: a slump and a lowered chin show as they are
    cam.position.set(head.x + h * 2.42, head.y - h * 0.16, head.z); cam.lookAt(head.x, head.y - h * 0.16, head.z);
  } else if (ask.crop === 'head' || ask.crop === 'face') { cam.position.set(head.x, head.y + h * 0.045, head.z + h * 1.15); cam.lookAt(head.x, head.y + h * 0.03, head.z); }
  else { const a = 32 * Math.PI / 180; cam.position.set(head.x + Math.sin(a) * h * 2.42, y0 + h * 0.54, head.z + Math.cos(a) * h * 2.42); cam.lookAt(head.x, y0 + h * 0.5, head.z); } // three quarters: a slump shows
  cam.updateMatrixWorld();
  const stage = new T.PerspectiveCamera(32, 420 / 640, 0.1, 3000); stage.position.set(head.x, y0 + h * 0.54, head.z + h * 2.42); stage.lookAt(head.x, y0 + h * 0.5, head.z); stage.updateMatrixWorld();
  const view = herView(c.her), mood = herMoodNow(view)!, pat = { ...EMPTY_CONTACT, contact: true, x: 0.2, y: 0.3 };
  let now = 0, patting = false, tapped = false, tasted = false, strength = 0, way = '';
  const turned = { from: null as T.Quaternion | null, deg: 0 };
  setFaceCentre(c.candidate ? 'between' : 'fixed');
  const loop = await standLoop({ mesh, figure, body, camera: stage, scene, profile, standard, reviewed }, {
    seconds: 60, view: () => view, pointer: () => ({ x: 0.1, y: 0.15 }),
    ...(ask.trigger === 'speaking' ? { speaking: [[4, 60]] as const } : {}),
    extra: () => ({ pat: patting }),
    before: (t, face) => {
      now = t; patting = ask.trigger === 'pat' && t >= 5;
      if (ask.trigger === 'pat') face.setContact(patting ? pat : null);
      if (ask.trigger === 'tap' && t >= 6 && !tapped) {
        tapped = true;
        const eyes = figure.face?.eyes, px = (y: number) => { const v = figure.head!.localToWorld(new T.Vector3(eyes?.x ?? 0, y, eyes?.z ?? 0.09).divideScalar(MMD_UNIT_M)).project(stage); return { x: (v.x + 1) / 2 * 420, y: (1 - v.y) / 2 * 640 }; };
        const a = px(eyes?.y ?? 0.08), up = px((eyes?.y ?? 0.08) + 0.2), size = Math.hypot(up.x - a.x, up.y - a.y);
        const spot = tapSpotOn({ camera: stage, width: 420, height: 640 }, figure, a.x + size * 0.3, a.y + size * 0.12, { part: 'face', side: null });
        if (spot) { face.tapMove.measure(figure); face.tapMove.start(spot, DISPOSITIONS, mood); }
      }
      if ((ask.trigger === 'loved' || ask.trigger === 'disliked') && t >= 6 && !tasted) {
        let s = 7; const random = () => ((s = (s * 16807) % 2147483647) / 2147483647);
        const cue = chooseTasteFace('taste-shot', ask.trigger, { dispositions: DISPOSITIONS, intensity: view.snapshot.intensity.expression, sleepy: false, mood }, null, random)!;
        strength = cue.strength; way = cue.way; tasted = face.taste.play(cue);
      }
    },
  }, { dispositions: DISPOSITIONS, characterId: 'mood-body' });
  const blinkAt = ['まばたき', 'blink'].map(name => mesh.morphTargetDictionary?.[name]).find(i => i !== undefined); // ui-zh-ok: MMD morph names inside the model file
  const lids = () => blinkAt === undefined ? 0 : mesh.morphTargetInfluences![blinkAt] ?? 0;
  /** How far her head has turned from where it was at 6 s (the tap). */
  const watch = (t: number) => { if (t < 6 - 1e-9) return; const q = figure.head!.getWorldQuaternion(new T.Quaternion()); turned.from ??= q.clone(); turned.deg = Math.max(turned.deg, q.angleTo(turned.from) * 180 / Math.PI); };
  /** What the picture may not show at this size, in numbers. */
  const numbers = () => {
    if (ask.crop === 'face') { const v = faceValues(view, c.candidate ? 'between' : 'fixed'); return `脸读 D ${((v.D - 50) / 50).toFixed(2)} C ${((v.C - 50) / 50).toFixed(2)}`; }
    const manner = (loop.lively.stance.rules as unknown as { manner?: { speed: number; slump: number; headDown: number } } | null)?.manner;
    if (ask.trigger === 'tap') return `头最多转 ${turned.deg.toFixed(1)}°`;
    if (ask.trigger === 'loved' || ask.trigger === 'disliked') return `${way} 力度 ${strength.toFixed(2)}`;
    if (ask.trigger === 'pat' && ask.crop === 'head') return `眼闭 ${Math.round(lids() * 100)}%`;
    return manner ? `快慢${manner.speed.toFixed(2)} 塌${manner.slump.toFixed(1)}° 低头${manner.headDown.toFixed(1)}° 弹簧${loop.lively.performance.motion.hz.toFixed(2)}` : '';
  };
  return { c, scene, cam, loop, standard, body, lids, watch, numbers };
}

(window as unknown as { shots: unknown }).shots = async (ask: Ask) => {
  const random = Math.random; let x = 19; const seeded = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  setStanceOn(true);
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const columns = [];
  for (const c of ask.columns) { x = 19; Math.random = seeded; columns.push({ ...await column(ask, c), state: 19 }); }
  // stills: the most open of three moments a fifth of a second apart, so a blink is not what a column shows
  const seconds = ask.film?.seconds ?? Math.max(...ask.times) + 0.4, fps = ask.film?.fps ?? 30, images: string[][] = ask.times.map(() => []), labels: string[][] = ask.times.map(() => []);
  const canvas = new OffscreenCanvas(ask.w * columns.length, ask.h), g = canvas.getContext('2d')!, chunks: Chunk[] = [];
  const best = columns.map(() => ask.times.map(() => ({ lids: Infinity, image: '', label: '' })));
  const encoder = ask.film ? new VideoEncoder({ output: c => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ ms: c.timestamp / 1000, key: c.type === 'key', data }); }, error: e => { throw e; } }) : null;
  encoder?.configure({ codec: 'vp09.00.31.08', width: canvas.width, height: canvas.height, bitrate: 1_600_000, framerate: fps, latencyMode: 'quality' });
  for (let i = 0; i <= Math.round(seconds * fps); i++) {
    const t = i / fps, stills = ask.times.map((at, k) => [0, 0.2, 0.4].some(d => Math.abs(at + d - t) < 0.5 / fps) ? k : -1).filter(k => k >= 0);
    for (const [k, col] of columns.entries()) {
      // every column draws the same random numbers: what differs is her state alone
      x = col.state; Math.random = seeded; setFaceCentre(col.c.candidate ? 'between' : 'fixed');
      col.loop.step(t); col.standard?.present(0); col.watch(t); col.state = x;
      if (!stills.length && !encoder) continue;
      renderer.render(col.scene, col.cam); g.drawImage(renderer.domElement, k * ask.w, 0);
      for (const n of stills) if (col.lids() < best[k][n].lids) best[k][n] = { lids: col.lids(), image: renderer.domElement.toDataURL('image/png'), label: col.numbers() };
    }
    if (encoder) { const frame = new VideoFrame(canvas, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / fps) }); encoder.encode(frame, { keyFrame: i % (2 * fps) === 0 }); frame.close(); while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2)); }
  }
  for (const [k] of columns.entries()) for (const n of ask.times.keys()) { images[n][k] = best[k][n].image; labels[n][k] = ask.trigger === 'tap' ? columns[k].numbers() : best[k][n].label; }
  let video = '';
  if (encoder) { await encoder.flush(); encoder.close(); const data = webm(chunks, canvas.width, canvas.height, seconds * 1000); for (let i = 0; i < data.length; i += 32768) video += String.fromCharCode(...data.subarray(i, i + 32768)); video = btoa(video); }
  for (const col of columns) { col.loop.close(); col.body.dispose(); }
  renderer.dispose(); renderer.forceContextLoss(); setStanceOn(null); setFaceCentre(); Math.random = random;
  return { images, video, labels };
};

/** Labelled rows: a title over each column, a name at the left of each row. */
(window as unknown as { sheet: unknown }).sheet = async (ask: { title: string; columns: string[]; rows: { name: string; images: string[]; labels?: string[] }[]; w: number; h: number; ghost?: boolean }) => {
  const LEFT = 74, TOP = 58, FOOT = 24, canvas = new OffscreenCanvas(LEFT + ask.w * ask.columns.length, TOP + ask.rows.length * (ask.h + FOOT)), g = canvas.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#222'; g.font = 'bold 17px "Microsoft YaHei", sans-serif'; g.textAlign = 'left'; g.fillText(ask.title, 8, 22);
  g.font = '15px "Microsoft YaHei", sans-serif'; g.textAlign = 'center'; ask.columns.forEach((name, i) => g.fillText(name, LEFT + (i + 0.5) * ask.w, 48));
  for (const [r, row] of ask.rows.entries()) {
    g.fillStyle = '#222'; g.textAlign = 'center'; const y = TOP + r * (ask.h + FOOT);
    g.font = '15px "Microsoft YaHei", sans-serif'; g.fillText(row.name, LEFT / 2, y + ask.h / 2);
    for (const [i, url] of row.images.entries()) { g.drawImage(await createImageBitmap(await (await fetch(url)).blob()), LEFT + i * ask.w, y);
      // the first column (her baseline) laid over the others, faint: what moved shows as a second outline
      if (ask.ghost && i) { g.globalAlpha = 0.4; g.drawImage(await createImageBitmap(await (await fetch(row.images[0])).blob()), LEFT + i * ask.w, y); g.globalAlpha = 1; }
    }
    g.font = '12px "Microsoft YaHei", sans-serif'; g.fillStyle = '#222'; for (const [i, text] of (row.labels ?? []).entries()) g.fillText(text, LEFT + (i + 0.5) * ask.w, y + ask.h + 16, ask.w - 6);
    g.strokeStyle = '#999'; g.beginPath(); g.moveTo(0, y); g.lineTo(canvas.width, y); g.stroke();
  }
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()); let text = '';
  for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(text);
};
