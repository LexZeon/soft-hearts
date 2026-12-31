// I-128: one bundled model in her Unbound body in front of the real full-screen camera, with the real door for her body words (port.ts), run
// frame by frame at a fixed rate; every frame measured from what is drawn. Used by tests/body-acts-*.test.ts and scripts/dev/i128-body/.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Quaternion, Vector3, type AnimationClip, type Bone, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { DEFAULT_MOOD_PARAMETERS, createMoodState, getMoodSnapshot, type MoodValues } from '../../shared/foundation/mood';
import { createFatigue, fatigueSnapshot } from '../../shared/mood/fatigue';
import type { MoodView } from '../../shared/mood';
import type { BodyActReport } from '../../shared/unbound/body-acts';
import { parseVmdWith, type VmdDataTransform } from '../../src/foundation/vmd';
import { withKeyframeInterpolation } from '../../src/stage/keyframe-interpolation';
import { parseVrmModel } from '../../src/stage/model-adapter/vrm';
import { bodyActPort } from '../../src/unbound/body-acts/port';
import { eyeHeightFor, placementAcross } from '../../shared/unbound/world';
import { WorldCamera, applyWorldCamera, placeholderWorld } from '../../src/unbound/camera';
import { UNITS_PER_M, UnboundFigure } from '../../src/unbound/figure';
import { StandardBody } from '../../src/unbound/model/standard-body';
import { measureWindowModel } from '../../src/unbound/window-mode/window-model';
import { loadPmxForTargets, loadPublicGeneForTargets } from '../public-gene-fixture';
import { STAND_VMD } from './unbound-gene';
import { inertTextures } from './unbound-vrm';

export type BodyModel = 'gene' | 'mumi' | 'one';
const ROOT = path.resolve(import.meta.dirname, '../..');
const DEG = 180 / Math.PI;

async function standClip(mesh: SkinnedMesh, transform: VmdDataTransform | undefined): Promise<AnimationClip> {
  const bytes = readFileSync(STAND_VMD);
  const vmd = parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, transform);
  const builder = (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: SkinnedMesh): AnimationClip } }).animationBuilder;
  const clip = builder.build(vmd, mesh);
  clip.duration = Math.max(clip.duration, 4);
  return clip;
}

/** Her mood: levels against her own baseline (0: there; +50: halfway up to 100), her sleep pressure, M and B. */
export function bodyMoodView(over: { baseline?: Partial<MoodValues>; levels?: Partial<MoodValues>; A?: number; longing?: number; boredom?: number } = {}): MoodView {
  const parameters = structuredClone(DEFAULT_MOOD_PARAMETERS);
  Object.assign(parameters.baseline, over.baseline ?? {});
  const values = { ...parameters.baseline };
  for (const c of Object.keys(over.levels ?? {}) as (keyof MoodValues)[]) { const l = over.levels![c]!, b = values[c]; values[c] = l >= 0 ? b + (100 - b) * l / 100 : b + b * l / 100; }
  const snapshot = getMoodSnapshot(createMoodState(0));
  return { characterId: 'body-acts', token: 't', revision: 1, developerMode: false, expressions: true, parameters, gesture: null,
    snapshot: { ...snapshot, values, longing: over.longing ?? 0, boredom: over.boredom ?? 0 },
    ...(over.A === undefined ? {} : { fatigue: { ...fatigueSnapshot(createFatigue({ monotonicMs: 0, localMinute: 900 }, { A: over.A })), sleepEntryReady: true } }) } as unknown as MoodView;
}
/** The three the films show, and the tests compare. */
export const BODY_MOODS = {
  base: () => bodyMoodView({ A: 0.25 }),
  happy: () => bodyMoodView({ A: 0.2, levels: { D: 45, N: 35, O: 40, E: 20 } }),
  sleepy: () => bodyMoodView({ A: 0.85, levels: { D: -10, N: -25 } }),
};

export interface BodyFrame {
  t: number; heading: number; root: { x: number; z: number };
  feet: { planted: boolean; ankle: Vector3; toe: Vector3 | null }[];
  bones: Record<string, Quaternion>; head: Vector3; hips: Vector3;
  wrist: Record<'left' | 'right', Vector3>; tip: Record<'left' | 'right', Vector3>; shoulder: Record<'left' | 'right', Vector3>;
  busy: boolean;
}
const BONES = ['上半身', '首', '頭', '左腕', '右腕', '左ひじ', '右ひじ', '左足', '右足', '左ひざ', '右ひざ'];

/** Your screens by their glass (m) and pixels. */
export const BODY_SCREENS = {
  '13 inch': [0.286, 0.179, 1440, 900], '27 inch': [0.598, 0.336, 2560, 1440], '40 inch': [0.886, 0.498, 3840, 2160], 'ultrawide': [0.80, 0.335, 3440, 1440],
} as const;
/** She stands `across` (0..1) of that screen, `depthM` behind it, seen through it from your eye. */
export async function bodyStageOn(model: BodyModel, name: keyof typeof BODY_SCREENS, across: number, depthM: number) {
  const [widthM, heightM, width, height] = BODY_SCREENS[name], screen = { widthM, heightM, source: 'measured' as const, detail: '' };
  const at = placementAcross({ screen, viewerDistanceM: 0.55 }, across, depthM), display = { x: 0, y: 0, width, height, scaleFactor: 1, internal: false };
  const stage = await bodyStage(model, { xM: at.xM, depthM: at.depthM }), { world } = stage;
  Object.assign(world, { screen, display, workArea: { x: 0, y: 0, width, height }, window: { x: 0, y: 0, width, height }, mapping: 'physical' });
  world.eyeHeightM = eyeHeightFor(screen, { workArea: world.workArea, bounds: display } as never, world.viewerDistanceM, depthM);
  applyWorldCamera(stage.camera, world);
  return stage;
}

export async function bodyStage(model: BodyModel, options: { xM?: number; depthM?: number } = {}) {
  let mesh: SkinnedMesh, standard: StandardBody | null = null, close = () => {};
  if (model === 'gene') { const f = await loadPublicGeneForTargets(); mesh = f.mesh; close = () => f.close(); }
  else if (model === 'mumi') { const f = await loadPmxForTargets(path.join(ROOT, 'assets/bundled/mumi/model.pmx')); mesh = f.mesh; close = () => f.close(); }
  else {
    const bytes = readFileSync(path.join(ROOT, 'assets/bundled/one/one.vrm'));
    standard = StandardBody.of(await parseVrmModel(new Uint8Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)), { textureLoader: inertTextures, relaxArms: false }));
    mesh = standard.mesh;
  }
  const measure = measureWindowModel(mesh, standard, model === 'gene');
  const figure = new UnboundFigure(mesh, { xM: options.xM ?? 0.9, depthM: options.depthM ?? 8 });
  figure.setClips({ pose: await standClip(mesh, measure.transform), gesture: null, expression: null }, false);
  figure.setBreath(0.5);
  const camera = new WorldCamera(), world = placeholderWorld(1440, 900); // a 34 cm wide laptop screen, her usual place 8 m behind it
  world.eyeHeightM = eyeHeightFor(world.screen, { workArea: world.workArea, bounds: world.display } as never, world.viewerDistanceM);
  applyWorldCamera(camera, world);
  figure.faceToward({ x: 0, z: world.viewerDistanceM });
  const reports: BodyActReport[] = [];
  const port = bodyActPort(() => figure, camera, r => reports.push(r));
  const bone = (name: string): Bone => { const b = mesh.skeleton.bones.find(x => x.name === name); if (!b) throw new Error(`no ${name}`); return b; };
  const at = (name: string) => bone(name).getWorldPosition(new Vector3()).divideScalar(UNITS_PER_M);
  const pair = (f: (s: string) => Vector3) => ({ left: f('左'), right: f('右') });
  const tipOf = (s: string) => ['人指３', '人指2', '人指２', '中指３', '手首'].map(n => s + n).find(n => mesh.skeleton.bones.some(b => b.name === n))!;
  let first = true, clock = 0;
  /** Runs her on for `seconds`; `script(t)` before each frame (t from the start of this run). */
  async function run(fps: number, seconds: number, script: (t: number) => void = () => {}): Promise<BodyFrame[]> {
    const frames: BodyFrame[] = [];
    for (let i = 0; i < Math.round(seconds * fps); i++) {
      script(i / fps);
      figure.frame(first ? 0 : 1 / fps); first = false; clock += 1 / fps;
      standard?.present(1 / fps);
      mesh.updateMatrixWorld(true);
      const root = figure.sense!.root;
      frames.push({ t: i / fps, heading: figure.heading, root: { x: root.x, z: root.z }, busy: port.busy,
        feet: figure.report!.feet.map(f => ({ planted: f.planted, ankle: f.ankle.clone().divideScalar(UNITS_PER_M), toe: f.toe?.clone().divideScalar(UNITS_PER_M) ?? null })),
        bones: Object.fromEntries(BONES.filter(n => mesh.skeleton.bones.some(b => b.name === n)).map(n => [n, bone(n).getWorldQuaternion(new Quaternion())])),
        head: at('頭'), hips: at('下半身'), wrist: pair(s => at(`${s}手首`)), tip: pair(s => at(tipOf(s))), shoulder: pair(s => at(`${s}腕`)) });
      await Promise.resolve(); // what she tells the host leaves after the frame
    }
    return frames;
  }
  return { figure, camera, port, reports, run, mesh, standard, world, get clock() { return clock; }, dispose: () => { figure.dispose(); close(); } };
}

/** Whole-body numbers of a run: the biggest step of the head and of an ankle (mm), of a bone (deg), the biggest change of a bone's step between frames (deg), a planted toe's drift (mm). */
export function bodyNumbers(frames: readonly BodyFrame[]) {
  const max = (list: number[]) => list.reduce((a, b) => Math.max(a, b), 0);
  const head = max(frames.slice(1).map((f, i) => f.head.distanceTo(frames[i].head) * 1000));
  const foot = max(frames.slice(1).flatMap((f, i) => f.feet.map((x, k) => x.ankle.distanceTo(frames[i].feet[k].ankle) * 1000)));
  let bone = 0, jolt = 0, joltAt = '';
  for (const name of Object.keys(frames[0].bones)) for (let i = 1; i < frames.length; i++) {
    const step = frames[i].bones[name].clone().multiply(frames[i - 1].bones[name].clone().invert());
    bone = Math.max(bone, frames[i].bones[name].angleTo(frames[i - 1].bones[name]) * DEG);
    if (i < 2) continue;
    const before = frames[i - 1].bones[name].clone().multiply(frames[i - 2].bones[name].clone().invert()), j = step.angleTo(before) * DEG;
    if (j > jolt) { jolt = j; joltAt = `${name} ${frames[i].t.toFixed(2)}s`; }
  }
  let toe = 0;
  for (const k of [0, 1]) {
    let anchor: Vector3 | null = null;
    for (const f of frames) {
      const foot = f.feet[k];
      if (!foot.planted || !foot.toe) { anchor = null; continue; }
      anchor ??= foot.toe.clone();
      toe = Math.max(toe, Math.hypot(foot.toe.x - anchor.x, foot.toe.z - anchor.z) * 1000);
    }
  }
  return { head, foot, bone, jolt, joltAt, toe };
}
