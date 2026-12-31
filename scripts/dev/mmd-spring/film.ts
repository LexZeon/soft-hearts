// The films of ./scene.ts for someone to look at: the same body side by side (as it stands today | with the guessed springs | with its file's own
// rigid bodies), same camera, same motion. Drawn and encoded in a headless page (./make.mjs).
import * as T from 'three';
import { loadAmmo } from '../../../src/stage/ammo-runtime';
import { addStageLights } from '../../../src/stage/model-loading';
import { fileOrderRenderer } from '../../../src/foundation/draw-order';
import { loadClip, loadModel } from '../../../src/unbound/figure';
import { webm, type Chunk } from '../i292-standing/webm';
import { asleep } from './asleep';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { SCENES, actor, type SceneName, type Way } from './scene';

const TITLES: Readonly<Record<Way, string>> = { stiff: '现在：没带物理，硬的一整块', spring: '改后：软件猜着让它摆', own: '参照：文件自带的物理' };
export interface FilmAsk { url: string; stand: string; ways: Way[]; scenes: SceneName[]; w: number; h: number; fps: number; bitrate: number; yaw: number; close?: boolean; plain?: boolean; stills?: number }
(window as unknown as { springFilm: unknown }).springFilm = async (ask: FilmAsk) => {
  const cast = [];
  for (const way of ask.ways) {
    const { mesh, textures } = await loadModel(ask.url); await textures;
    if (ask.plain) mesh.material = [mesh.material].flat().map((m, i) => new T.MeshStandardMaterial({ color: new T.Color().setHSL((i * 0.37) % 1, 0.18, 0.62), side: T.DoubleSide, transparent: m.transparent && m.opacity < 1, opacity: m.opacity }));
    const her = actor(mesh, way, await loadClip(ask.stand, mesh), way === 'own' ? await loadAmmo() : null), scene = new T.Scene();
    scene.background = new T.Color('#dcd8d0'); addStageLights(scene); scene.add(mesh);
    const grid = new T.GridHelper(400, 80, '#a9a398', '#bdb7ab'); scene.add(grid);
    const seat = new T.Mesh(new T.BoxGeometry(6, 1, 5), new T.MeshStandardMaterial({ color: '#9c8f7c' })); seat.visible = false; scene.add(seat);
    mesh.updateMatrixWorld(true);
    cast.push({ way, her, scene, seat, tall: her.figure.heightUnits, hip: her.slots.get('legLeft')!.getWorldPosition(new T.Vector3()) });
  }
  const renderer = fileOrderRenderer(new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const LABEL = 30, W = ask.w * cast.length, H = ask.h + LABEL, canvas = document.createElement('canvas'), g = canvas.getContext('2d')!; canvas.width = W; canvas.height = H;
  const chunks: Chunk[] = [], encoder = new VideoEncoder({ output: c => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ ms: c.timestamp / 1000, key: c.type === 'key', data }); }, error: e => { throw e; } });
  encoder.configure({ codec: 'vp09.00.31.08', width: W, height: H, bitrate: ask.bitrate, framerate: ask.fps, latencyMode: 'quality' });
  const cam = new T.PerspectiveCamera(24, ask.w / ask.h, 0.1, 600), dt = 1 / ask.fps, stills: { name: string; image: string }[] = [], head = new T.Vector3();
  for (const c of cast) { c.her.begin('stand'); for (let i = 0; i < 2 * ask.fps; i++) c.her.step(i ? dt : 0); }
  let frame = 0;
  for (const scene of ask.scenes) {
    for (const c of cast) { c.her.begin(scene); c.seat.visible = scene === 'sit'; const root = c.her.mesh.skeleton.bones[0].getWorldPosition(new T.Vector3()); c.seat.position.set(root.x, c.hip.y - c.her.thigh - 1.3, root.z - c.her.thigh - 0.8); }
    const count = Math.round(SCENES[scene].seconds * ask.fps);
    for (let i = 0; i < count; i++, frame++) {
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      cast.forEach((c, k) => {
        c.her.step(dt);
        // The camera goes with her when she walks (the floor passes by), and stays when she is dragged.
        c.her.slots.get('head')!.getWorldPosition(head);
        const x = scene === 'walk' || scene === 'stand' ? c.her.figure.sense!.root.x / 0.08 : scene === 'drag' ? c.her.figure.sense!.root.x / 0.08 + 3 : c.her.figure.sense!.root.x / 0.08, y = ask.close ? c.tall * 0.82 : c.tall * 0.5, far = c.tall * (ask.close ? 1.35 : scene === 'drag' ? 3.1 : 2.75), a = ask.yaw * Math.PI / 180;
        cam.position.set(x + Math.sin(a) * far, y + c.tall * 0.08, Math.cos(a) * far); cam.lookAt(x, y, 0); cam.updateMatrixWorld();
        renderer.render(c.scene, cam); g.drawImage(renderer.domElement, k * ask.w, LABEL);
        g.font = `${ask.w < 300 ? 12 : 16}px "Microsoft YaHei", sans-serif`; g.fillStyle = c.way === 'spring' ? '#1c5a3a' : '#555'; g.fillText(ask.w < 300 ? TITLES[c.way].slice(0, 2) : TITLES[c.way], k * ask.w + 8, 20);
      });
      g.font = '14px "Microsoft YaHei", sans-serif'; g.fillStyle = '#555'; g.fillText(SCENES[scene].says, W - 110, 20);
      if (ask.stills && i % Math.round(ask.fps / ask.stills) === 0) stills.push({ name: `${scene}-${(i / ask.fps).toFixed(2)}`, image: canvas.toDataURL('image/jpeg', 0.85) });
      const v = new VideoFrame(canvas, { timestamp: Math.round(frame / ask.fps * 1e6), duration: Math.round(1e6 / ask.fps) }); encoder.encode(v, { keyFrame: frame % ask.fps === 0 }); v.close();
      while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
    }
  }
  await encoder.flush(); encoder.close(); renderer.dispose(); renderer.forceContextLoss();
  const data = webm(chunks, W, H, frame / ask.fps * 1000); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
  return { video: btoa(text), stills };
};

/** The companion window while she falls asleep and wakes, today | with the guessed springs, at the window's own size (./asleep.ts); `from`-`to` seconds are kept. */
(window as unknown as { springSleepFilm: unknown }).springSleepFilm = async (ask: { url: string; w: number; h: number; fps: number; bitrate: number; plain?: boolean; keep: [number, number][]; stills: number[] }) => {
  const idle = await loadBundledIdle(`${location.origin}/src/unbound/index.html`), cast = [];
  for (const way of ['stiff', 'spring'] as const) {
    const { mesh, textures } = await loadModel(ask.url); await textures;
    if (ask.plain) mesh.material = [mesh.material].flat().map((m, i) => new T.MeshStandardMaterial({ color: new T.Color().setHSL((i * 0.37) % 1, 0.18, 0.62), side: T.DoubleSide }));
    const her = await asleep(mesh, way, idle, { width: ask.w, height: ask.h }); her.scene.background = new T.Color('#dcd8d0'); addStageLights(her.scene); cast.push({ way, her });
  }
  const renderer = fileOrderRenderer(new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const LABEL = 30, W = ask.w * 2, H = ask.h + LABEL, canvas = document.createElement('canvas'), g = canvas.getContext('2d')!; canvas.width = W; canvas.height = H;
  const chunks: Chunk[] = [], encoder = new VideoEncoder({ output: c => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ ms: c.timestamp / 1000, key: c.type === 'key', data }); }, error: e => { throw e; } });
  encoder.configure({ codec: 'vp09.00.31.08', width: W, height: H, bitrate: ask.bitrate, framerate: ask.fps, latencyMode: 'quality' });
  const stills: { name: string; image: string }[] = []; let frame = 0;
  for (let i = 0; i <= Math.round(ask.keep.at(-1)![1] * ask.fps); i++) {
    const t = i / ask.fps, shown = ask.keep.some(([a, b]) => t >= a && t <= b), still = ask.stills.some(s => Math.abs(s - t) < 0.5 / ask.fps);
    cast.forEach(({ way, her }, k) => { her.step(i ? 1 / ask.fps : 0); if (!shown && !still) return; renderer.render(her.scene, her.camera); if (!k) { g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); } g.drawImage(renderer.domElement, k * ask.w, LABEL); g.font = '14px "Microsoft YaHei", sans-serif'; g.fillStyle = way === 'spring' ? '#1c5a3a' : '#555'; g.fillText(TITLES[way], k * ask.w + 8, 20); });
    if (still) stills.push({ name: `sleep-${t.toFixed(1)}`, image: canvas.toDataURL('image/jpeg', 0.88) });
    if (!shown) continue;
    const v = new VideoFrame(canvas, { timestamp: Math.round(frame / ask.fps * 1e6), duration: Math.round(1e6 / ask.fps) }); encoder.encode(v, { keyFrame: frame % ask.fps === 0 }); v.close(); frame++;
    while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
  }
  await encoder.flush(); encoder.close(); renderer.dispose(); renderer.forceContextLoss();
  const data = webm(chunks, W, H, frame / ask.fps * 1000); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768));
  return { video: btoa(text), stills };
};
