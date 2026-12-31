/**
 * Her mouth and cheeks while she pouts and talks (docs/claude/2026-12-01-pout-talk.md): the real window frame loop (window-face.ts →
 * window-body.ts → figure → mouth) on a bundled model, streamed reading (250 ms on, 100 ms off) and / or an expression held, at any frame rate.
 * Each frame reads the face as drawn: the vertices the morphs move plus the soft layer's puff the way its shader adds it, in the head's bind
 * space. Shared by the pout-talk test, the numbers of the record and the pictures (scripts/dev/pout-talk-look.ts).
 */
import { readFile } from 'node:fs/promises';
import { Vector3, type SkinnedMesh, type Texture } from 'three';
import { ACTED_LIMIT } from '../../shared/stage/deform-tuning';
import { defaultDeformSettings } from '../../shared/stage/deform-settings';
import { normalizeModelPhysicsSettings } from '../../shared/stage/model-physics';
import type { LipGapMeter } from '../../shared/behaviors/part-mix/mouth-gap';
import { StageModelProfile } from '../../src/stage/model-profile';
import { findSoftParts } from '../../src/stage/deform/find';
import type { PartSource } from '../../src/stage/deform/parts/types';
import type { PuffTool } from '../../src/stage/deform/puff/puff-tool';
import { UnboundFigure } from '../../src/unbound/figure';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { vowelIndices } from '../../src/unbound/mouth';
import { mmdLipGapInput, mouthGapOf, standardFaceBlock, standardLipGapInput } from '../../src/unbound/mouth-geometry';
import type { StandardBody } from '../../src/unbound/model/standard-body';
import { standardMorphBinds } from '../../src/unbound/model/body-transfer';
import { WindowBody } from '../../src/unbound/window-mode/window-body';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { geneFigure } from './unbound-gene';
import { shippedIdle } from './unbound-idle-stream';
import { textureSeen, windowVrm } from './unbound-vrm';
import { faceView } from './window-face-fixture';

export const POUT_MODELS = ['Gene', 'Mumi', 'One'] as const;
export type PoutModel = typeof POUT_MODELS[number];
export const MUMI_PMX = 'assets/bundled/mumi/model.pmx', ONE_VRM = 'assets/bundled/one/one.vrm';
/** Her face on the user's small window (716 × 912, camera distance 47.3, target 31.8 behind her): about this many pixels wide. */
export const FACE_PX = 200;

export interface PoutRig {
  readonly model: PoutModel;
  readonly body: WindowBody;
  readonly face: WindowFace;
  readonly source: PartSource;
  /** Head width and what one of it is in pixels on the user's window. */
  readonly width: number;
  readonly meter: LipGapMeter;
  readonly lips: SkinnedMesh;
  readonly drawn: readonly SkinnedMesh[];
  readonly standard: StandardBody | null;
  puff(): PuffTool | null;
  close(): void;
}

/**
 * A model in its window body; `soft`: the soft layer on with the puff (default: on, as on the user's window); `idle`: the shipped idle
 * (default) or the procedural one the app falls back to when the files are missing (Codex T-1371).
 */
export async function poutRig(model: PoutModel, soft = true, idleSource: 'shipped' | 'procedural' = 'shipped'): Promise<PoutRig> {
  let body: WindowBody, mesh: SkinnedMesh, close: () => void, standard: StandardBody | null = null, rig, lips: SkinnedMesh, meter: LipGapMeter;
  if (model === 'One') {
    const w = await windowVrm(new Uint8Array(await readFile(ONE_VRM)), 7, idleSource);
    ({ body, close } = w); standard = w.standard; mesh = w.standard.mesh;
    rig = windowFaceRig(mesh, null, false, w.figure.head, standard);
    lips = standardFaceBlock(standard.model)!.mesh; meter = mouthGapOf(standardLipGapInput(standard.model))!.meter;
  } else {
    const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0, ...(model === 'Mumi' ? { modelPath: MUMI_PMX } : {}) });
    const idle = idleSource === 'shipped' ? await shippedIdle() : null;
    let s = 7; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), random);
    await new Promise(resolve => setImmediate(resolve)); // the idle is made
    body.settle(); mesh = lips = fixture.mesh; close = () => { body.dispose(); fixture.close(); };
    rig = windowFaceRig(mesh, new StageModelProfile(mesh, { reviewed: model === 'Gene' }), model === 'Gene', figure.head);
    meter = mouthGapOf(mmdLipGapInput(mesh, vowelIndices(mesh.morphTargetDictionary)))!.meter;
  }
  const figure: UnboundFigure = body.figure, found = findSoftParts(mesh)!, deform = defaultDeformSettings();
  if (soft) figure.configureJelly(normalizeModelPhysicsSettings({ deform: { ...deform, enabled: true, tools: { ...deform.tools, puff: { ...deform.tools.puff, enabled: true } } } }));
  const face = new WindowFace(); face.attach(rig); face.setMood(faceView({ primary: 'calm', companion: null }));
  body.bindFace(slotBindings(rig, face.blushMorph()));
  const layer = () => (figure as unknown as { soft: { layer: { tools: readonly { name: string }[] } | null } }).soft.layer;
  return { model, body, face, source: found.source, width: found.parts.head.part!.frame.size, meter, lips, drawn: found.source.meshes.map(m => m.mesh), standard,
    puff: () => layer()?.tools.find(tool => tool.name === 'puff') as PuffTool | undefined ?? null, close };
}

/** Every drawn vertex of her face this frame: the morphs on rest plus the puff's move (head's bind space, model units), one array per source mesh. */
export function drawnFace(rig: PoutRig): Float32Array[] {
  const puff = rig.puff(), side = puff?.uniforms.shDeformPuffSide.value, limit = ACTED_LIMIT * rig.width;
  return rig.source.meshes.map((part, m) => {
    const out = Float32Array.from(part.rest), influences = part.mesh.morphTargetInfluences ?? [], dictionary = part.mesh.morphTargetDictionary ?? {};
    for (const name of part.morphNames) {
      const w = influences[dictionary[name]] ?? 0, offsets = w ? part.morph(name) : null;
      if (offsets) for (let k = 0; k < out.length; k++) out[k] += w * offsets[k];
    }
    const values = puff?.attribute.values[m];
    if (values && side && (side.x || side.y)) for (let v = 0; v < values.length / 4; v++) {
      const amount = side.y + (side.x - side.y) * values[v * 4 + 3], x = values[v * 4] * amount, y = values[v * 4 + 1] * amount, z = values[v * 4 + 2] * amount, len = Math.hypot(x, y, z);
      if (!(len > 0)) continue;
      const k = limit * Math.tanh(len / limit) / len; // the shader's soft limit of what she acts
      out[v * 3] += x * k; out[v * 3 + 1] += y * k; out[v * 3 + 2] += z * k;
    }
    return out;
  });
}

/** What the mouth and the cheeks look like, pixels on the user's window. */
export interface FaceShape { mouthWidth: number; lipForward: number; lipGap: number; /** How far her cheeks' outline (seen from the front) is outside the still one, the most at any height. */ cheekOutline: number }
interface Marks { lipMesh: number; left: number; right: number; mid: number[]; cheek: number[][] }
const marksOf = new WeakMap<PoutRig, Marks>();

/** The mouth's corners (the outermost vertices the mouth's shapes move at the lip line), the lips' middle and the cheeks' outline, once per model. */
function marks(rig: PoutRig): Marks {
  const known = marksOf.get(rig);
  if (known) return known;
  const lipMesh = rig.source.meshes.findIndex(p => p.mesh === rig.lips || p.mesh.geometry.getAttribute('position') === rig.lips.geometry.getAttribute('position')), part = rig.source.meshes[lipMesh], rest = part.rest;
  const at = (v: number) => [rest[v * 3], rest[v * 3 + 1], rest[v * 3 + 2]] as const;
  const [ux, uy, uz] = at(rig.meter.upper), y0 = (uy + at(rig.meter.lower)[1]) / 2;
  // The open shape's seam: points at one place at rest that it pulls apart are lip edges; the outermost still on the skin's front are the corners.
  const open = openOffsets(rig, lipMesh), moves = (v: number) => Math.hypot(open[v * 3], open[v * 3 + 1], open[v * 3 + 2]);
  let most = 0; for (let v = 0; v < rest.length / 3; v++) most = Math.max(most, moves(v));
  const cells = new Map<string, number[]>(), q = rig.width * 1e-4;
  for (let v = 0; v < rest.length / 3; v++) {
    const [x, y, z] = at(v);
    if (Math.abs(y - y0) > 0.08 * rig.width || Math.abs(x - ux) > 0.25 * rig.width || z < uz - 0.12 * rig.width) continue;
    const key = `${Math.round(x / q)},${Math.round(y / q)},${Math.round(z / q)}`;
    cells.set(key, [...cells.get(key) ?? [], v]);
  }
  let left = -1, right = -1, outL = -Infinity, outR = Infinity;
  const mid: number[] = [];
  for (const same of cells.values()) for (const v of same) {
    if (moves(v) < 0.12 * most) continue;
    const [x, y, z] = at(v);
    if (Math.abs(x - ux) < 0.02 * rig.width && z > uz - 0.03 * rig.width) mid.push(v);
    if (Math.abs(y - y0) > 0.035 * rig.width) continue;
    if (x > outL) { outL = x; left = v; }
    if (x < outR) { outR = x; right = v; }
  }
  // The cheeks' outline: at the mouth's height to a little above it, everything the puff may move and everything of the skin beside it.
  const cheek = rig.source.meshes.map(() => [] as number[]), parts = findSoftParts(rig.body.figure.mesh)!.parts.cheeks.part!;
  for (const c of parts) c.weights.forEach((w, m) => { if (w) for (let v = 0; v < w.length; v++) if (w[v] > 0.05) cheek[m].push(v); });
  const out = { lipMesh, left, right, mid, cheek };
  marksOf.set(rig, out);
  return out;
}
/** The model's own open mouth (あ) on a source mesh's vertices. */
function openOffsets(rig: PoutRig, m: number): Float32Array {
  const part = rig.source.meshes[m], mesh = part.mesh, out = new Float32Array(part.rest.length), names = Object.keys(mesh.morphTargetDictionary ?? {});
  if (rig.standard) {
    for (const bind of standardMorphBinds(rig.standard.model, { name: 'a', slot: 'a' })) if (bind.mesh === mesh) {
      const name = names.find(n => mesh.morphTargetDictionary![n] === bind.index), o = name ? part.morph(name) : null;
      if (o) for (let k = 0; k < out.length; k++) out[k] += o[k] * bind.weight;
    }
  } else { const index = vowelIndices(mesh.morphTargetDictionary).a, name = names.find(n => mesh.morphTargetDictionary![n] === index), o = name ? part.morph(name) : null; if (o) out.set(o); }
  return out;
}

export function faceShape(rig: PoutRig): FaceShape {
  const k = marks(rig), drawn = drawnFace(rig), lips = drawn[k.lipMesh], px = FACE_PX / rig.width, rest = rig.source.meshes[k.lipMesh].rest;
  let forward = 0; for (const v of k.mid) forward += lips[v * 3 + 2] - rest[v * 3 + 2];
  // The outline by height (bands of 4% of her head's width): the widest cheek point there, against the still face's.
  const still = new Map<number, number>(), now = new Map<number, number>(), mouthY = rest[rig.meter.lower * 3 + 1], put = (map: Map<number, number>, y: number, x: number) => { const band = Math.round((y - mouthY) / (0.04 * rig.width)); map.set(band, Math.max(map.get(band) ?? 0, Math.abs(x))); };
  k.cheek.forEach((list, m) => { const r = rig.source.meshes[m].rest; for (const v of list) { put(still, r[v * 3 + 1], r[v * 3]); put(now, r[v * 3 + 1], drawn[m][v * 3]); } });
  const outline = Math.max(0, ...[...still].map(([band, x]) => (now.get(band) ?? x) - x));
  return { mouthWidth: Math.abs(lips[k.left * 3] - lips[k.right * 3]) * px, lipForward: forward / Math.max(1, k.mid.length) * px,
    lipGap: Math.max(0, lips[rig.meter.upper * 3 + 1] - lips[rig.meter.lower * 3 + 1]) * px, cheekOutline: outline * px };
}

/** Streamed reading's raw flag: on 250 ms, off 100 ms. */
export const reading = (t: number, from: number, long: number) => t >= from && t < from + long && ((t - from) * 1000) % 350 < 250;
export interface PoutFrame { t: number; gap: number; shape: FaceShape | null; influences: Record<string, number>; puff: { left: number; right: number } | null; open: number; aa: number; speaking: boolean }
export interface PoutScene { talk: boolean; expression: string | null; seconds?: number; showAt?: number; holdS?: number; talkFrom?: number; talkFor?: number; /** false: none; a number: every this many frames (default every frame). */ shapes?: false | number; each?: (t: number, k: number, rig: PoutRig) => void }

/** The lips' gap as drawn (eye-to-mouth units). */
export function lipGap(rig: PoutRig): number {
  const part = rig.source.meshes[marks(rig).lipMesh], influences = part.mesh.morphTargetInfluences ?? [], dictionary = part.mesh.morphTargetDictionary ?? {};
  let u = part.rest[rig.meter.upper * 3 + 1], l = part.rest[rig.meter.lower * 3 + 1];
  for (const name of part.morphNames) { const w = influences[dictionary[name]] ?? 0, o = w ? part.morph(name) : null; if (o) { u += w * o[rig.meter.upper * 3 + 1]; l += w * o[rig.meter.lower * 3 + 1]; } }
  return Math.max(0, (u - l) / rig.meter.unit);
}

/** Where her mouth is drawn and what one head's width is there (world). */
export function view(rig: PoutRig): { mouth: Vector3; unit: number } {
  const mesh = rig.source.meshes[marks(rig).lipMesh].mesh;
  rig.body.figure.mesh.updateMatrixWorld(true); mesh.updateMatrixWorld(true);
  return { mouth: mesh.localToWorld(mesh.getVertexPosition(rig.meter.lower, new Vector3())), unit: rig.width * rig.source.root.getWorldScale(new Vector3()).x };
}

export async function poutRun(make: () => Promise<PoutRig>, fps: number, scene: PoutScene): Promise<PoutFrame[]> {
  const rig = await make(), frames: PoutFrame[] = [], seconds = scene.seconds ?? 6, showAt = scene.showAt ?? 0.6;
  try {
    for (let k = 0; k <= Math.round(fps * seconds); k++) {
      const t = k / fps, dt = k ? 1 / fps : 0, raw = scene.talk && reading(t, scene.talkFrom ?? 1, scene.talkFor ?? seconds - 2);
      rig.body.setSpeaking(raw);
      if (scene.expression && k === Math.round(showAt * fps)) { const r = rig.face.show(scene.expression, { holdS: scene.holdS ?? 8 }); if (!r.ok) throw new Error(`${scene.expression}: ${r.reason}`); }
      const f = rig.face.frame(dt, { shown: true, adjusting: false, voiced: rig.body.mouth?.voiced === true, speaking: raw });
      rig.body.frame(dt, { pointer: { x: 0, y: 0.1 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: false, face: f });
      const influences: Record<string, number> = {};
      for (const mesh of rig.drawn) { const d = mesh.morphTargetDictionary ?? {}; for (const name of Object.keys(d)) { const w = mesh.morphTargetInfluences?.[d[name]] ?? 0; if (w) influences[name] = w; } }
      const s = rig.puff()?.state();
      frames.push({ t, gap: lipGap(rig), shape: scene.shapes === false || k % (scene.shapes ?? 1) ? null : faceShape(rig), influences, puff: s ? { left: s.left, right: s.right } : null, open: rig.body.mouth?.shownOpen ?? 0, aa: rig.body.mouth?.lastReading.aa ?? 0, speaking: rig.body.mouth?.voiced === true });
      scene.each?.(t, k, rig);
    }
  } finally { rig.close(); }
  return frames;
}

/** Development pictures only: told each texture of a VRM as it is loaded. */
export const setVrmTextures = (hook: (url: string, texture: Texture) => void): void => { textureSeen.hook = hook; };
export const mean = (v: readonly number[]) => v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
export const max = (v: readonly number[]) => v.reduce((a, b) => Math.max(a, b), -Infinity);
export const min = (v: readonly number[]) => v.reduce((a, b) => Math.min(a, b), Infinity);
