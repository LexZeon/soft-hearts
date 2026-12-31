/**
 * Asleep in full screen as the page shows it (docs/claude/2026-12-24-asleep-fullscreen.md): any bundled model on any screen, her whole page set
 * (HerOut), her figure, and the page's own camera, whose eye height follows how far back she stands (src/unbound/floor-framing.ts, as main.ts
 * wires it). What is measured is what you see: her head's drawn vertices on the window (how tall her head is as a share of the window, whether
 * all of it is inside), her chest's way to you, her place, her lids.
 */
import { Quaternion, Scene, Vector3, type Bone, type SkinnedMesh } from 'three';
import { readFile } from 'node:fs/promises';
import { UNITS_PER_M, UnboundFigure } from '../../src/unbound/figure';
import { WorldCamera } from '../../src/unbound/camera';
import { FloorFraming } from '../../src/unbound/floor-framing';
import { HerOut } from '../../src/unbound/her/out-page';
import { StandardBody } from '../../src/unbound/model/standard-body';
import { measureWindowModel } from '../../src/unbound/window-mode/window-model';
import { loadLivelinessForEngine } from '../../src/stage';
import { parseVrmModel } from '../../src/stage/model-adapter/vrm';
import { depthForSize } from '../../shared/unbound/screen-terms';
import { eyeHeightFor, type DisplayFacts } from '../../shared/unbound/world';
import type { UnboundWorld } from '../../shared/unbound/scene';
import type { BedPose } from '../../shared/mood';
import type { ModelPhysicsSettings } from '../../shared/stage/model-physics';
import type { FatiguePhase } from '../../shared/mood/fatigue';
import { geneFigure } from './unbound-gene';
import { inertTextures, syntheticStandardBody } from './unbound-vrm';
import { syntheticVrm } from './synthetic-vrm';
import { card, faceView } from './window-face-fixture';

export type AsleepModel = 'Gene' | 'Mumi' | 'One' | 'VRM';
export interface AsleepScreen { display: DisplayFacts; widthM: number; heightM: number }
const screen = (width: number, height: number, scaleFactor: number, widthM: number, heightM: number, bar = 48): AsleepScreen => ({ widthM, heightM,
  display: { bounds: { x: 0, y: 0, width, height }, workArea: { x: 0, y: 0, width, height: height - bar }, scaleFactor, internal: widthM < 0.4 } });
/** DIP and metres. */
export const ASLEEP_SCREENS = Object.freeze({
  laptop: screen(1706, 1066, 1.5, 0.34, 0.2125, 53),
  '24in': screen(1920, 1080, 1, 0.531, 0.299),
  '27in4K': screen(2560, 1440, 1.5, 0.597, 0.336),
  portrait: screen(1080, 1920, 1, 0.299, 0.531),
  ultrawide: screen(3440, 1440, 1, 0.8, 0.335),
});
export type AsleepScreenName = keyof typeof ASLEEP_SCREENS;

const file = (name: string) => new URL(`../../assets/bundled/${name}`, import.meta.url);
async function modelOf(kind: AsleepModel | Uint8Array, home: { xM: number; depthM: number }, dress?: (mesh: SkinnedMesh) => void) {
  if (kind === 'Gene' || kind === 'Mumi') {
    const { fixture, figure } = await geneFigure({ ...home, dress, ...(kind === 'Mumi' ? { modelPath: file('mumi/model.pmx') as unknown as string } : {}) });
    return { figure, mesh: fixture.mesh, standard: null as StandardBody | null, meshes: [fixture.mesh] as readonly SkinnedMesh[], present: (_dt: number) => {}, close: () => { figure.dispose(); fixture.close(); } };
  }
  const standard = kind instanceof Uint8Array ? StandardBody.of(await parseVrmModel(kind, { textureLoader: inertTextures, relaxArms: false })) : kind === 'VRM' ? await syntheticStandardBody('1.0', syntheticVrm({ face: 'full', lips: true, body: 'full' }))
    : StandardBody.of(await parseVrmModel(new Uint8Array(await readFile(file('one/one.vrm'))), { textureLoader: inertTextures, relaxArms: false }));
  const figure = new UnboundFigure(standard.mesh, home);
  return { figure, mesh: standard.mesh, standard: standard as StandardBody | null, meshes: standard.model.meshes as readonly SkinnedMesh[], present: (dt: number) => standard.present(dt), close: () => { figure.dispose(); standard.dispose(); } };
}

/** Up to ~900 drawn vertices whose strongest bone is her head or under it. */
function headVertices(meshes: readonly SkinnedMesh[], head: Bone): { mesh: SkinnedMesh; at: number[] }[] {
  const under = new Set<Bone>(); head.traverse(n => { if ((n as Bone).isBone) under.add(n as Bone); });
  return meshes.map(mesh => {
    const si = mesh.geometry.getAttribute('skinIndex'), sw = mesh.geometry.getAttribute('skinWeight'), all: number[] = [];
    if (si && sw && mesh.skeleton) for (let i = 0; i < si.count; i++) {
      let best = 0, w = -1;
      for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > w) { w = sw.getComponent(i, k); best = si.getComponent(i, k); }
      if (under.has(mesh.skeleton.bones[best])) all.push(i);
    }
    const every = Math.max(1, Math.floor(all.length / 900));
    return { mesh, at: all.filter((_, i) => i % every === 0) };
  });
}

/** Her head on the window: its height as a share of the window, and the smallest gap to an edge (share of the window; negative: cut). */
export interface HeadSeen { height: number; gap: number }
export interface AsleepFrame { t: number; depth: number; x: number; walking: boolean; progress: number; choice: string; off: number; lids: number; eyeM: number }

/** `kind`: a bundled one, or the bytes of any other VRM. */
export async function asleepPage(kind: AsleepModel | Uint8Array, on: AsleepScreenName, options: { depthM?: number; xM?: number; viewerDistanceM?: number;
  /** Development: another sleep for her (an older version, to measure the same thing on it). */
  sleep?: (random: () => number) => unknown;
  /** Gene or Mumi with other clothes or another head (wide-skirt.ts, doll-head.ts). */
  dress?: (mesh: SkinnedMesh) => void;
  /** I-308: tonight's order of ways to sleep, as the host hands it. */
  bed?: readonly BedPose[];
  /** A VRM's own springs run with the page's frames, with these switches (absent: they get no time, and her hair keeps to her head). */
  springs?: ModelPhysicsSettings;
  /** Her numbers tonight (absent: the usual calm ones). */
  values?: { D: number; O: number; E: number; N: number; C: number } } = {}) {
  const { display, widthM, heightM } = ASLEEP_SCREENS[on], viewerDistanceM = options.viewerDistanceM ?? 0.55;
  const size = { widthM, heightM, source: 'measured' as const, detail: 'test' };
  const world: UnboundWorld = { screen: size, display: { ...display.bounds }, workArea: { ...display.workArea }, window: { ...display.workArea }, mapping: 'physical',
    viewerDistanceM, eyeHeightM: eyeHeightFor(size, display, viewerDistanceM), placement: { xM: 0, depthM: 8 } };
  const home = { xM: options.xM ?? 0.3, depthM: options.depthM ?? 8 }, m = await modelOf(kind, home, options.dress), { figure, mesh } = m;
  if (options.springs) m.standard?.configurePhysics(options.springs);
  // Her usual first place on this screen: half the usable height (I-212).
  if (options.depthM === undefined) { home.depthM = depthForSize(world, figure.heightM, 0.5)!; figure.changeFloor(home); }
  world.placement = home;
  Object.assign(globalThis, { innerWidth: display.workArea.width, innerHeight: display.workArea.height });
  const measured = measureWindowModel(mesh, m.standard, kind === 'Gene');
  figure.faceToward({ x: 0, z: viewerDistanceM });
  const camera = new WorldCamera(), framing = new FloorFraming(camera), scene = new Scene();
  framing.apply(world); scene.add(mesh);
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const her = new HerOut({} as HTMLElement, null, { camera, floor: framing, pixels: () => 0, canTouch: () => true, scene, home: () => home } as never, random);
  if (options.sleep) (her as unknown as { sleep: unknown }).sleep = options.sleep(random);
  her.attach(figure, measured, { reviewed: kind === 'Gene', url: typeof kind === 'string' ? kind : 'other' }, m.standard);
  figure.frame(0); m.present(0); // the page's load draws her once, unseen (main.ts loadFigure)
  her.sleep.load(await loadLivelinessForEngine());
  her.face.setCard(card(['closeEyes', 'blush', 'mouth', 'sleepPose', 'drowsyFace']));
  const head = figure.head!, chest = m.standard?.model.bone('upperBody') ?? mesh.skeleton.bones.find(b => b.name === '上半身')!;
  const blink = (() => { const d = mesh.morphTargetDictionary ?? {}; return d['まばたき'] ?? d.blink ?? Object.entries(d).find(([k]) => /blink|まばたき/i.test(k))?.[1] ?? -1; })();
  const drawnHead = m.standard?.model.bone('head') as Bone | undefined ?? head, watched = headVertices(m.meshes, drawnHead), point = new Vector3();
  let t = 0, frames = 0;
  const seen = (): HeadSeen => {
    let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity;
    scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
    for (const w of watched) { w.mesh.updateMatrixWorld(true); w.mesh.skeleton?.update(); for (const i of w.at) {
      w.mesh.getVertexPosition(i, point); w.mesh.localToWorld(point); point.project(camera);
      left = Math.min(left, point.x); right = Math.max(right, point.x); low = Math.min(low, point.y); high = Math.max(high, point.y);
    } }
    return { height: (high - low) / 2, gap: Math.min(left + 1, 1 - right, low + 1, 1 - high) / 2 };
  };
  /** One frame in the page's order: her, her body, then the camera for where she stands now. */
  const frame = (phase: FatiguePhase, dt = 1 / 30): AsleepFrame => {
    const step = frames++ ? dt : 0; t += step;
    const plain = faceView({ primary: 'calm', companion: null, phase, F: phase === 'awake' ? 0.2 : 0.9, ...(options.values ? { values: options.values } : {}) }), view = options.bed && plain.fatigue ? { ...plain, fatigue: { ...plain.fatigue, bed: options.bed } } : plain;
    (her as unknown as { view: unknown }).view = view; her.face.setMood(view);
    her.frame(step, figure, { shown: true, adjusting: false, voiced: false, speaking: false, walking: figure.walking, breath: 0.5, pointer: null });
    figure.frame(step); framing.follow(step, world, figure); m.present(options.springs ? step : 0);
    const state = her.sleep.sleep.getState() as { progress?: number; weight?: number; choice?: string } | null;
    const front = new Vector3(0, 0, 1).applyQuaternion(chest.getWorldQuaternion(new Quaternion())), to = camera.position.clone().sub(chest.getWorldPosition(new Vector3()));
    const a = Math.atan2(front.x, front.z) - Math.atan2(to.x, to.z);
    return { t, depth: -figure.rootM.z, x: figure.rootM.x, walking: figure.walking, progress: (state?.progress ?? 0) * (state?.weight ?? 0), choice: state?.choice ?? 'stand',
      off: Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * 180 / Math.PI, lids: blink >= 0 ? mesh.morphTargetInfluences?.[blink] ?? 0 : NaN, eyeM: camera.position.y / UNITS_PER_M };
  };
  const hips = m.standard?.model.bone('lowerBody') as Bone | undefined ?? mesh.skeleton.bones.find(b => b.name === '下半身') ?? chest;
  /** The bone that is drawn for a standard slot. */
  const drawn = (name: string): Bone | null => (m.standard ? m.standard.model.bone(name as never) as Bone | undefined : measured.profile?.bone(name as never)) ?? null;
  return { drawn, world, home, her, figure, camera, scene, standard: m.standard, meshes: m.meshes, hips, frame, seen, close: () => { her.dispose(); m.close(); } };
}
