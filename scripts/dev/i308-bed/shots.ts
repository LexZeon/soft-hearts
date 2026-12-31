// I-308 「她在全屏里怎么去睡」: her way to bed and her sleeping poses in full screen, drawn from the page's own frame loop (HerOut, UnboundFigure,
// the page's camera, as src/unbound/main.ts wires them) in a headless page (./run.mjs). No app, no profile, only bundled models.
import * as T from 'three';
import { UNITS_PER_M, UnboundFigure, loadClip, loadModel } from '../../../src/unbound/figure';
import { loadFigureBody } from '../../../src/unbound/model/figure-body';
import { fileOrderRenderer } from '../../../src/foundation/draw-order';
import { WorldCamera } from '../../../src/unbound/camera';
import { FloorFraming } from '../../../src/unbound/floor-framing';
import { HerOut } from '../../../src/unbound/her/out-page';
import { measureWindowModel } from '../../../src/unbound/window-mode/window-model';
import { addStageLights, loadLivelinessForEngine } from '../../../src/stage';
import { eyeHeightFor } from '../../../shared/unbound/world';
import type { UnboundWorld } from '../../../shared/unbound/scene';
import type { BedPose } from '../../../shared/mood';
import type { FatiguePhase } from '../../../shared/mood/fatigue';
import { setFallingAsleepOn } from '../../../shared/behaviors/falling-asleep';
import { setGoingToBedOn } from '../../../shared/behaviors/going-to-bed';
import { normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import { herView, type Her } from '../../../tests/helpers/mood-body-view';
import { card } from '../../../tests/helpers/window-face-fixture';

const STAND = 'https://trial.invalid/mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd';
/** `phases`: [from second, phase]; `times`: when a still is taken; `hair`: hair physics on; `asleep`: she was asleep before she was shown. */
export interface Ask { model: string; url: string; on: boolean; drift?: boolean; depthM: number; xM?: number; phases: [number, FatiguePhase][]; times: number[]; bed?: readonly BedPose[]; her?: Her; hair?: boolean; fps?: number; seed?: number; w: number; h: number; close?: number; /** The close picture is centred on this bone (ankles: between the two). */ focus?: string; /** The close picture is taken from beside her instead, low down, this many metres off. */ beside?: number }

(window as unknown as { shots: unknown }).shots = async (ask: Ask) => {
  const W = 1706, H = 1013, fps = ask.fps ?? 30;
  Object.assign(document.documentElement.style, { margin: '0' });
  Object.defineProperty(window, 'innerWidth', { value: W, configurable: true }); Object.defineProperty(window, 'innerHeight', { value: H, configurable: true });
  setGoingToBedOn('way', ask.on); setGoingToBedOn('night', ask.on); setFallingAsleepOn(ask.drift ?? true);
  const { mesh, textures, standard } = await loadFigureBody(ask.url, url => loadModel(url)) as { mesh: T.SkinnedMesh; textures: Promise<void>; standard: import('../../../src/unbound/model/standard-body').StandardBody | null };
  await textures;
  const home = { xM: ask.xM ?? 0.3, depthM: ask.depthM }, measured = measureWindowModel(mesh, standard ?? null, ask.model === 'gene');
  const figure = new UnboundFigure(mesh, home);
  figure.setClips({ pose: await loadClip(STAND, mesh, measured.transform), gesture: null, expression: null }, false); figure.setBreath(0.5);
  const size = { widthM: 0.34, heightM: 0.2125, source: 'measured' as const, detail: 'test' }, display = { bounds: { x: 0, y: 0, width: W, height: 1066 }, workArea: { x: 0, y: 0, width: W, height: H }, scaleFactor: 1.5, internal: true };
  const world: UnboundWorld = { screen: size, display: { ...display.bounds }, workArea: { ...display.workArea }, window: { ...display.workArea }, mapping: 'physical', viewerDistanceM: 0.55, eyeHeightM: eyeHeightFor(size, display, 0.55), placement: home };
  figure.faceToward({ x: 0, z: 0.55 });
  const camera = new WorldCamera(), framing = new FloorFraming(camera), scene = new T.Scene();
  framing.apply(world); addStageLights(scene); scene.add(mesh); scene.traverse(o => { o.frustumCulled = false; });
  let seed = ask.seed ?? 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const her = new HerOut(document.createElement('div'), null, { camera, floor: framing, pixels: () => 0, canTouch: () => true, scene, home: () => home } as never, random);
  her.attach(figure, measured, { reviewed: ask.model === 'gene', url: ask.model }, standard ?? null);
  if (ask.hair) standard?.configurePhysics(normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 0.65 } } as never));
  figure.frame(0); standard?.present();
  her.sleep.load(await loadLivelinessForEngine());
  her.face.setCard(card(['closeEyes', 'blush', 'mouth', 'sleepPose', 'drowsyFace']));
  const renderer = fileOrderRenderer(new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true })); renderer.outputColorSpace = T.SRGBColorSpace; renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.setClearColor(0xc3ccd8, 1);
  const base = herView(ask.her ?? {}), view = (t: number) => { let phase: FatiguePhase = ask.phases[0][1]; for (const [at, p] of ask.phases) if (at <= t) phase = p; const awake = phase === 'awake', f = base.fatigue!;
    return { ...base, fatigue: { ...f, ...(ask.bed ? { bed: ask.bed } : {}), phase, A: awake ? 0.3 : Math.max(0.75, f.A), F: awake ? 0.2 : 0.9, sleeping: phase === 'asleep' || phase === 'micro-awake', gazeAllowed: phase !== 'asleep' && phase !== 'micro-awake' } } as typeof base; };
  const images: { full: string; near: string }[] = [], notes: string[] = [], last = Math.max(...ask.times), out = document.createElement('canvas'); out.width = ask.w; out.height = ask.h; const g = out.getContext('2d')!;
  const at = (o: T.Object3D) => o.getWorldPosition(new T.Vector3()), sleepBone = (n: string) => (standard ? standard.model.bone(n as never) : measured.profile?.bone(n as never)) as T.Bone | undefined;
  let slowest = 0;
  for (let i = 0, n = 0; i <= Math.round(last * fps); i++) {
    const t = i / fps, v = view(t), step = i ? 1 / fps : 0, was = performance.now();
    (her as unknown as { view: unknown }).view = v; her.face.setMood(v as never);
    her.frame(step, figure, { shown: true, adjusting: false, voiced: false, speaking: false, walking: figure.walking, breath: 0.5, pointer: null } as never);
    figure.frame(step); framing.follow(step, world, figure); standard?.present(step); slowest = Math.max(slowest, i > 5 ? performance.now() - was : 0);
    while (n < ask.times.length && t >= ask.times[n] - 0.5 / fps) {
      n++; scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
      renderer.render(scene, camera); const shot = renderer.domElement;
      g.drawImage(shot, 0, 0, ask.w, ask.h); const full = out.toDataURL('image/jpeg', 0.88);
      // A closer cut of the same picture: round her joints.
      const pts = (ask.focus === 'ankles' ? ['ankleLeft', 'ankleRight'] : ask.focus ? [ask.focus] : ['head', 'lowerBody', 'ankleLeft', 'ankleRight', 'kneeLeft', 'kneeRight', 'wristLeft', 'wristRight']).map(sleepBone).filter(Boolean).map(b => at(b!).project(camera)).map(p => ({ x: (p.x + 1) / 2, y: (1 - p.y) / 2 }));
      const cx = (Math.min(...pts.map(p => p.x)) + Math.max(...pts.map(p => p.x))) / 2, cy = (Math.min(...pts.map(p => p.y)) + Math.max(...pts.map(p => p.y))) / 2;
      const spanX = Math.max(...pts.map(p => p.x)) - Math.min(...pts.map(p => p.x)), spanY = Math.max(...pts.map(p => p.y)) - Math.min(...pts.map(p => p.y)), aspect = ask.w / ask.h;
      const hh = Math.min(H, ask.close ?? Math.max(spanY * H * 1.45 + 60, (spanX * W * 1.3 + 60) / aspect)), ww = hh * aspect, x0 = Math.max(0, Math.min(W - ww, cx * W - ww / 2)), y0 = Math.max(0, Math.min(H - hh, cy * H - hh / 2));
      const plain = camera.projectionMatrix.clone(), sx = W / ww, sy = H / hh, tx = (W - 2 * x0 - ww) / ww, ty = -(H - 2 * y0 - hh) / hh;
      camera.projectionMatrix.premultiply(new T.Matrix4().set(sx, 0, 0, tx, 0, sy, 0, ty, 0, 0, 1, 0, 0, 0, 0, 1)); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      renderer.render(scene, camera); g.drawImage(renderer.domElement, 0, 0, ask.w, ask.h); camera.projectionMatrix.copy(plain); camera.projectionMatrixInverse.copy(plain).invert();
      if (ask.beside) { const mid = at(sleepBone('ankleLeft')!).add(at(sleepBone('ankleRight')!)).multiplyScalar(0.5), eye = new T.PerspectiveCamera(30, ask.w / ask.h, 1, 1000); eye.position.copy(mid).add(new T.Vector3(-1, 0.32, 0.35).normalize().multiplyScalar(ask.beside * UNITS_PER_M)); eye.lookAt(mid); eye.updateMatrixWorld(true); renderer.render(scene, eye); g.drawImage(renderer.domElement, 0, 0, ask.w, ask.h); }
      images.push({ full, near: out.toDataURL('image/jpeg', 0.9) });
      const s = her.sleep.sleep.getState() as { progress: number; choice: string } | null, d = her.sleep.sleep.driftState as { stage?: string; lids?: number } | null;
      notes.push(`t${t.toFixed(1)} ${s?.choice} p${s?.progress?.toFixed(2)} z${(-figure.rootM.z).toFixed(2)} ${d?.stage ?? ''} lid${d?.lids ?? ''} ${JSON.stringify((her.sleep.sleep as unknown as { sleepyState?: unknown }).sleepyState ?? null, (_, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v)}`);
    }
    if (i % 30 === 0) await new Promise(r => setTimeout(r, i && i <= 90 ? 250 : 0)); // the pictures her cloth waits for are read in real time, and this clock runs far ahead of it
  }
  renderer.dispose(); renderer.forceContextLoss(); her.dispose(); figure.dispose(); standard?.dispose();
  setGoingToBedOn('way', null); setGoingToBedOn('night', null); setFallingAsleepOn(null);
  void UNITS_PER_M;
  return { images, notes, slowest };
};

/** Rows of pictures with their names. */
(window as unknown as { sheet: unknown }).sheet = async (rows: { name: string; images: string[]; heads?: string[] }[], w: number, h: number) => {
  const LEFT = 96, HEAD = 18, cols = Math.max(...rows.map(r => r.images.length)), canvas = document.createElement('canvas'); canvas.width = LEFT + cols * (w + 3); canvas.height = rows.length * (h + HEAD + 3);
  const g = canvas.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); g.fillStyle = '#222';
  for (const [r, row] of rows.entries()) { const y = r * (h + HEAD + 3); g.font = 'bold 14px "Microsoft YaHei", sans-serif'; g.fillText(row.name, 4, y + h / 2);
    for (const [i, url] of row.images.entries()) { g.font = '13px "Microsoft YaHei", sans-serif'; g.fillText(row.heads?.[i] ?? '', LEFT + i * (w + 3) + 4, y + 13); g.drawImage(await createImageBitmap(await (await fetch(url)).blob()), LEFT + i * (w + 3), y + HEAD); } }
  return canvas.toDataURL('image/png').split(',')[1];
};
