/**
 * Gaze follows the head she really has (docs/claude/2026-12-15-gaze-follows-real-head.md): the full-screen frame loop (speech beats → the
 * showcase performer → the generator → the figure's springs and eye-head coordinator) on synthetic rigs and the bundled models, at any
 * frame rate, read per eye.
 *
 * Every frame, each eye that exists is read on its own (never an average of two): its axis (the eye bone's turn from rest applied to her
 * front) against the direction from that eye's own pivot to the lens, plus the performer's own look offset. Synthetic rigs also give the
 * iris ray (the centroid of the eye's skinned iris points from its pivot), so an eye whose iris sits off its bone's axis is judged by what
 * is drawn. Missing eyes stay null, never zero. The lid closure of the frame is kept beside it (an eye aimed right under a closed lid is
 * not "looking at you": T-1303).
 */
import { Bone, Euler, Float32BufferAttribute, Quaternion, Skeleton, SkinnedMesh, SphereGeometry, Vector3 } from 'three';
import { readFile } from 'node:fs/promises';
import { armBody, boneOf } from './arm-body';
import { UNITS_PER_M, UnboundFigure } from '../../src/unbound/figure';
import { EYE_HEAD_DEFAULTS, eyeLimitsAlong } from '../../src/stage/eye-head';
import { ProceduralGenerator } from '../../src/unbound/motion/procedural';
import type { MotionIntent } from '../../src/unbound/motion/generator';
import { UnboundSpeechBeats } from '../../src/unbound/speech-beat-player';
import { geneFigure } from './unbound-gene';
import { loadPmxForTargets } from '../public-gene-fixture';
import { syntheticStandardBody } from './unbound-vrm';
import { syntheticVrm, type SyntheticVrmOptions } from './synthetic-vrm';
import type { StandardBody } from '../../src/unbound/model/standard-body';

export const LENS = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } };
export const HOME = { x: 0, z: -0.85 };
const DEG = 180 / Math.PI;

/** A synthetic rig: which eye bones it has, a neck or not, and its eye sockets. */
export interface RigSpec {
  eyes: 'both' | 'left' | 'right' | 'none';
  neck: boolean;
  /** wide: the iris has room (gain 1); narrow: the lid sits low over a deep eye (gain < 1); offaxis: the two eyes differ, irises off their bones' axes. */
  sockets: 'wide' | 'narrow' | 'offaxis';
}
export const SYNTHETIC_RIGS: Readonly<Record<string, RigSpec>> = Object.freeze({
  'two eyes, no neck, wide': { eyes: 'both', neck: false, sockets: 'wide' },
  'two eyes, neck, wide': { eyes: 'both', neck: true, sockets: 'wide' },
  'right eye only, no neck': { eyes: 'right', neck: false, sockets: 'wide' },
  'right eye only, neck': { eyes: 'right', neck: true, sockets: 'wide' },
  'left eye only, neck': { eyes: 'left', neck: true, sockets: 'wide' },
  'no eyes, neck': { eyes: 'none', neck: true, sockets: 'wide' },
  'two eyes, narrow sockets': { eyes: 'both', neck: false, sockets: 'narrow' },
  'two eyes, off-axis': { eyes: 'both', neck: false, sockets: 'offaxis' },
});

interface Ring { side: 'left' | 'right'; bone: Bone; start: number; count: number; /** The upper lid's edge above it (13 points on the head). */ lid: number }
export interface BuiltRig { mesh: SkinnedMesh; rings: Ring[] }

/**
 * armBody (tests/helpers/arm-body.ts) with a head sphere, each eye an iris ring skinned to its eye bone in front of its pivot, and the upper
 * lid's edge above it moved down by a blink morph (so the model's own eye room, eye-turn-gain.ts, can be measured).
 */
export function syntheticRig(spec: RigSpec): BuiltRig {
  const mesh = armBody(), head = boneOf(mesh, '頭');
  let bones = mesh.skeleton.bones.slice();
  if (spec.neck) {
    const chest = head.parent!, neck = new Bone(); neck.name = '首'; neck.position.set(0, 4, 0);
    chest.add(neck); head.position.set(0, 1, 0); neck.add(head); bones.push(neck);
  }
  for (const [name, keep] of [['左目', spec.eyes === 'both' || spec.eyes === 'left'], ['右目', spec.eyes === 'both' || spec.eyes === 'right']] as const) {
    if (keep) continue;
    const eye = boneOf(mesh, name); head.remove(eye); bones = bones.filter(b => b !== eye);
  }
  mesh.updateMatrixWorld(true);
  const headY = head.getWorldPosition(new Vector3()).y;
  const sphere = new SphereGeometry(0.95, 16, 12).translate(0, headY, 0), headIndex = bones.indexOf(head);
  const position = [...sphere.getAttribute('position').array, 0, 0, 0], owner: number[] = [...Array(sphere.getAttribute('position').count).fill(headIndex), 0];
  const lift: number[] = Array(position.length).fill(0);
  const point = (x: number, y: number, z: number, index: number, dy = 0) => { position.push(x, y, z); owner.push(index); lift.push(0, dy, 0); };
  const rings: Ring[] = [];
  for (const [side, name, s] of [['left', '左目', 1], ['right', '右目', -1]] as const) {
    const eye = bones.find(b => b.name === name);
    const x = 0.3 * s, y = headY + 0.5, front = 0.8;
    // Sockets: the pivot's depth behind the iris (the lever) and the lid edge's height above the iris centre; off-axis: per eye, the iris off its bone's axis.
    const lever = spec.sockets === 'narrow' ? 0.245 : spec.sockets === 'offaxis' ? (side === 'left' ? 0.166 : 0.235) : 0.15;
    const edge = spec.sockets === 'narrow' ? 0.058 : spec.sockets === 'offaxis' && side === 'left' ? 0.084 : spec.sockets === 'offaxis' ? 0.058 : 0.084;
    const across = spec.sockets === 'offaxis' ? (side === 'left' ? -0.012 : 0.004) : 0;
    if (eye) {
      eye.position.set(x, 0.5, front - lever);
      const start = owner.length, index = bones.indexOf(eye);
      for (let i = 0; i < 64; i++) { const a = i * Math.PI / 32; point(x + across + 0.066 * Math.cos(a), y + 0.075 * Math.sin(a), front, index); }
      rings.push({ side, bone: eye, start, count: 64, lid: start + 64 });
    }
    for (let i = -6; i <= 6; i++) point(x + 0.009 * i, y + edge, front + 0.01, headIndex, -0.128);
  }
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  const geometry = sphere.clone();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('skinIndex', new Float32BufferAttribute(owner.flatMap(i => [i, 0, 0, 0]), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(owner.flatMap(() => [1, 0, 0, 0]), 4));
  geometry.setIndex(null);
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = [new Float32BufferAttribute(lift, 3)];
  geometry.userData.MMD = { iks: [], grants: [], rigidBodies: [], constraints: [], format: 'pmx', bones: bones.map((b, index) => ({ index, name: b.name, transformationClass: 0 })) };
  mesh.geometry.dispose(); mesh.geometry = geometry;
  mesh.morphTargetDictionary = { 'まばたき': 0, '口角上げ': 1, 'mouthPucker': 2, 'う': 3, '笑い': 4 }; mesh.morphTargetInfluences = [0, 0, 0, 0, 0];
  return { mesh, rings };
}

/** A beat word sent at a 60 Hz frame (text appended with it, so the schedule shows it). */
export interface Cue { f: number; words: string[]; text: string }
export const POUT_SMILE: readonly Cue[] = [{ f: 0, words: ['pout'], text: '哼。' }, { f: 90, words: ['smile-warm'], text: '好啦。' }];
/** T-1299's sentence: a glance aside, then looking back with a sly smile (its nod). */
export const SLY_NOD: readonly Cue[] = [{ f: 0, words: ['look-away-left'], text: '窗外……' }, { f: 90, words: ['look-you', 'sly'], text: '咦，' }, { f: 120, words: [], text: '被你发现了。' }];

export interface EyeRead {
  /** Axis yaw / pitch minus the wanted direction's (deg; yaw + = her left, pitch + = down), and the angle between them; null: no wanted look this frame. */
  yaw: number | null; pitch: number | null; angle: number | null;
  /** The iris ray's (synthetic rigs only; null elsewhere). */
  irisAngle: number | null;
  /**
   * The same two against the direction she means (from her head to the lens, as the generator aims; both eyes turn the same way, so this
   * leaves out the eyes' own convergence, which nothing in the engine models): what a change to her gaze moves.
   */
  intended: number | null; irisIntended: number | null;
  /**
   * How far the eye bone is turned in the head past the model's eye room along that direction (deg; 0 inside it): the room is the
   * coordinator's soft limit times the model's eye turn gain (eye-turn-gain.ts sizes the gain so that is how far its iris can go before
   * the lid covers it); `pastHard` the same past the hard limit times the gain.
   */
  pastRoom: number; pastHard: number;
  /** How much of the iris the upper lid leaves showing (0..1; the share of its ring below the lid's edge, in the head; synthetic rigs only, null elsewhere). */
  visible: number | null;
}
export interface GazeFrame {
  f: number;
  eyes: { left: EyeRead | null; right: EyeRead | null };
  /** Head bone yaw / pitch against her body (deg), the blink morph (0..1, null: none). */
  headYaw: number; headPitch: number; lid: number | null;
}
export interface GazeRun { name: string; fps: number; frames: GazeFrame[]; gain: number; sides: { left: boolean; right: boolean } }

/** 'one drawn': the bundled VRM read on its own drawn eye bones (after its range maps: docs/claude/2026-12-15-vrm-eye-reach-plan.md), not the look it is given. */
export type ModelName = 'gene' | 'gene+stand' | 'mumi' | 'one' | 'one drawn';
/** A synthetic VRM made to order, read on its own drawn eye bones like 'one drawn' (follow-up 6: a VRM without lookAt and a narrow socket). */
export interface DrawnVrm { name: string; vrm: SyntheticVrmOptions }
export interface Subject { figure: UnboundFigure; mesh: SkinnedMesh; eyes: { left: Bone | null; right: Bone | null }; rings: Ring[]; standard: StandardBody | null; dispose(): void }

/** A rig or model at the full-screen place, its eyes by side (a VRM: the standard eyes it is given). */
export async function subjectOf(what: RigSpec | ModelName | DrawnVrm): Promise<Subject> {
  if (typeof what !== 'string' && 'vrm' in what) {
    const standard = await syntheticStandardBody('1.0', syntheticVrm(what.vrm));
    const figure = new UnboundFigure(standard.mesh, { xM: 0, depthM: 0.85 });
    const eyes = { left: standard.model.bone('eyeLeft') ?? null, right: standard.model.bone('eyeRight') ?? null };
    return { figure, mesh: standard.mesh, rings: [], standard, eyes, dispose: () => figure.dispose() };
  }
  if (typeof what !== 'string') {
    const { mesh, rings } = syntheticRig(what);
    const figure = new UnboundFigure(mesh, { xM: 0, depthM: 0.85 });
    const find = (name: string) => mesh.skeleton.bones.find(b => b.name === name) ?? null;
    return { figure, mesh, rings, standard: null, eyes: { left: find('左目'), right: find('右目') }, dispose: () => { figure.dispose(); } };
  }
  if (what === 'one' || what === 'one drawn') {
    const standard = await syntheticStandardBody('1.0', new Uint8Array(await readFile(new URL('../../assets/bundled/one/one.vrm', import.meta.url))));
    const figure = new UnboundFigure(standard.mesh, { xM: 0, depthM: 0.85 });
    // A VRM's eyes are read as the look they are given (the standard eyes): its own range maps then turn its eye bones by what its author tuned
    // to show that look, so the VRM bones' axis is not where it looks.
    const find = (name: string) => standard.mesh.skeleton.bones.find(b => b.name === name) ?? null;
    const eyes = what === 'one drawn' ? { left: standard.model.bone('eyeLeft') ?? null, right: standard.model.bone('eyeRight') ?? null } : { left: find('左目'), right: find('右目') };
    return { figure, mesh: standard.mesh, rings: [], standard, eyes, dispose: () => figure.dispose() };
  }
  let mesh: SkinnedMesh, figure: UnboundFigure;
  if (what === 'mumi') { mesh = (await loadPmxForTargets(new URL('../../assets/bundled/mumi/model.pmx', import.meta.url))).mesh; figure = new UnboundFigure(mesh, { xM: 0, depthM: 0.85 }); }
  else {
    ({ figure } = await geneFigure({ xM: 0, depthM: 0.85 })); mesh = figure.mesh;
    if (what === 'gene') figure.setClips({ pose: null, gesture: null, expression: null }, false); // no stance: the posture alone
  }
  const find = (name: string) => mesh.skeleton.bones.find(b => b.name === name) ?? null;
  return { figure, mesh, rings: [], standard: null, eyes: { left: find('左目'), right: find('右目') }, dispose: () => figure.dispose() };
}

/** Run a cue list on a rig or model at `fps`, F0 to `toF` (60 Hz frame numbers; 30 fps reads every other one). */
export async function gazeRun(name: string, what: RigSpec | ModelName | DrawnVrm, fps: 60 | 30, cues: readonly Cue[] = POUT_SMILE, options: { toF?: number; doneF?: number } = {}): Promise<GazeRun> {
  const subject = await subjectOf(what), { figure, mesh, standard } = subject;
  const generator = new ProceduralGenerator(), player = new UnboundSpeechBeats(generator);
  let intent: MotionIntent | null = null;
  const generate = generator.generate.bind(generator);
  generator.generate = request => { intent = request.intent; return generate(request); };
  // The eyes' rest (world, against her mesh): an eye's turn is its rotation from there; her front is the mesh's +z.
  mesh.updateMatrixWorld(true);
  const meshQ = new Quaternion(), q = new Quaternion(), restOf = new Map<Bone, Quaternion>();
  const rest = (bone: Bone) => restOf.get(bone)!;
  const restLocal = new Map<Bone, Quaternion>();
  for (const bone of [subject.eyes.left, subject.eyes.right]) if (bone) { restOf.set(bone, mesh.getWorldQuaternion(new Quaternion()).invert().multiply(bone.getWorldQuaternion(new Quaternion()))); restLocal.set(bone, bone.quaternion.clone()); }
  const blink = mesh.morphTargetDictionary?.['まばたき'];
  const frames: GazeFrame[] = [], step = 60 / fps, toF = options.toF ?? 300, doneF = options.doneF ?? 180;
  let text = '';
  figure.frame(0, 0);
  for (let f = 0; f <= toF; f += step) {
    for (const cue of cues) if (cue.f === f) {
      const at = text.length;
      if (cue.words.length) player.receive({ type: 'beats', id: 'a', text: '', speechBeats: { beats: cue.words.map(word => ({ word, at })) } } as never);
      text += cue.text; player.receive({ type: 'delta', id: 'a', text: cue.text });
    }
    if (f === doneF) player.receive({ type: 'done', id: 'a', text: '' });
    intent = null;
    player.frame(1 / fps, LENS, HOME, figure, true, { shown: true, armsHeld: false, asleep: false });
    figure.frame(1 / fps, 0);
    standard?.present(0);
    mesh.updateMatrixWorld(true);
    mesh.getWorldQuaternion(meshQ);
    const inv = meshQ.clone().invert();
    const look = intent as MotionIntent | null;
    const offset = look && look.kind === 'showcase' && look.gaze.mode === 'lens' ? { yaw: look.gaze.yaw, pitch: look.gaze.pitch } : null;
    const head = figure.head, e = new Euler();
    const read = (bone: Bone | null, side: 'left' | 'right'): EyeRead | null => {
      if (!bone) return null;
      const pivot = bone.getWorldPosition(new Vector3());
      const turn = inv.clone().multiply(bone.getWorldQuaternion(q)).multiply(rest(bone).clone().invert());
      const axis = new Vector3(0, 0, 1).applyQuaternion(turn);
      const toLens = new Vector3(LENS.camera.x, LENS.camera.y, LENS.camera.z).multiplyScalar(UNITS_PER_M).sub(pivot).applyQuaternion(inv).normalize();
      const inHead = new Euler().setFromQuaternion(restLocal.get(bone)!.clone().invert().multiply(bone.quaternion), 'YXZ'), turned = Math.hypot(inHead.y, inHead.x);
      const limits = eyeLimitsAlong(EYE_HEAD_DEFAULTS, inHead.y, inHead.x), pastRoom = Math.max(0, turned - limits.soft * figure.eyeTurnGain) * DEG, pastHard = Math.max(0, turned - limits.hard * figure.eyeTurnGain) * DEG;
      if (!offset) return { yaw: null, pitch: null, angle: null, irisAngle: null, intended: null, irisIntended: null, pastRoom, pastHard, visible: null };
      const yawOf = (v: Vector3) => Math.atan2(v.x, v.z), pitchOf = (v: Vector3) => Math.atan2(-v.y, Math.hypot(v.x, v.z));
      const wantYaw = yawOf(toLens) + offset.yaw, wantPitch = pitchOf(toLens) + offset.pitch;
      const dir = (y: number, p: number) => new Vector3(Math.sin(y) * Math.cos(p), -Math.sin(p), Math.cos(y) * Math.cos(p));
      const want = dir(wantYaw, wantPitch);
      const fromHead = head ? new Vector3(LENS.camera.x, LENS.camera.y, LENS.camera.z).multiplyScalar(UNITS_PER_M).sub(head.getWorldPosition(new Vector3())).applyQuaternion(inv).normalize() : toLens;
      const meant = dir(yawOf(fromHead) + offset.yaw, pitchOf(fromHead) + offset.pitch);
      const ring = subject.rings.find(r => r.side === side);
      let irisAngle: number | null = null, irisIntended: number | null = null, visible: number | null = null;
      if (ring && head) {
        const v = new Vector3(), inHead = (i: number) => head.worldToLocal(mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld));
        let edge = 0; for (let i = 0; i < 13; i++) edge += inHead(ring.lid + i).y / 13;
        let below = 0; for (let i = 0; i < ring.count; i++) if (inHead(ring.start + i).y < edge) below++;
        visible = below / ring.count;
      }
      if (ring) {
        const c = new Vector3(), v = new Vector3();
        for (let i = 0; i < ring.count; i++) c.add(mesh.getVertexPosition(ring.start + i, v).applyMatrix4(mesh.matrixWorld));
        c.multiplyScalar(1 / ring.count).sub(pivot).applyQuaternion(inv).normalize();
        irisAngle = c.angleTo(want) * DEG; irisIntended = c.angleTo(meant) * DEG;
      }
      return { yaw: (yawOf(axis) - wantYaw) * DEG, pitch: (pitchOf(axis) - wantPitch) * DEG, angle: axis.angleTo(want) * DEG, irisAngle, intended: axis.angleTo(meant) * DEG, irisIntended, pastRoom, pastHard, visible };
    };
    if (head) e.setFromQuaternion(inv.clone().multiply(head.getWorldQuaternion(q)), 'YXZ');
    frames.push({ f, eyes: { left: read(subject.eyes.left, 'left'), right: read(subject.eyes.right, 'right') }, headYaw: e.y * DEG, headPitch: e.x * DEG,
      lid: blink !== undefined ? mesh.morphTargetInfluences?.[blink] ?? 0 : null });
  }
  const run: GazeRun = { name, fps, frames, gain: figure.eyeTurnGain, sides: { left: !!subject.eyes.left, right: !!subject.eyes.right } };
  subject.dispose();
  return run;
}

/** Per eye over frames [from, to): the largest |error| (axis yaw, axis angle, iris angle) with its signed value and frame. */
export function peaks(run: GazeRun, from: number, to: number) {
  const out: Record<'left' | 'right', { yaw: [number, number] | null; angle: [number, number] | null; iris: [number, number] | null } | null> = { left: null, right: null };
  for (const side of ['left', 'right'] as const) {
    if (!run.sides[side]) continue;
    const pick = (value: (r: EyeRead) => number | null) => {
      let best: [number, number] | null = null;
      for (const frame of run.frames) {
        const r = frame.eyes[side]; if (frame.f < from || frame.f >= to || !r) continue;
        const v = value(r); if (v === null) continue;
        if (!best || Math.abs(v) > Math.abs(best[1])) best = [frame.f, v];
      }
      return best;
    };
    out[side] = { yaw: pick(r => r.yaw), angle: pick(r => r.angle), iris: pick(r => r.irisAngle) };
  }
  return out;
}

/** The windows a run is read in (60 Hz frame numbers): her look settling on the first beat, the second beat and its settling, the rest. */
export const WINDOWS = [[30, 90], [90, 180], [180, 301]] as const;
/** Frames right after a cue moves the look (F90): no eye is on a new target the instant it moves (the eye's own move takes ≥ 35 ms), so the peaks leave these 50 ms out and `onset` reports them. */
export const ONSET = [90, 93] as const;
/** "Looking at you" (T-1303): an eye within this many degrees of where she means to look (its iris where drawn), its lid less than half closed. */
export const LOOKING_DEG = 2;

export interface EyeReadings {
  /** Per window: the axis's largest angle from where she means to look (deg), and the iris's (synthetic rigs; null elsewhere). */
  axis: number[]; iris: (number | null)[];
  /** The largest in the onset frames (left out of the windows). */
  onset: number;
  /** Per window, the least of the iris the lid left showing (0..1; null: not drawn). */
  shown: (number | null)[];
  /** Frames from F30 she is looking at you with this eye (LOOKING_DEG, and at least half the iris showing; the lid less than half closed where no iris is drawn), and frames aimed right but covered (not counted). */
  looking: number; aimedShut: number;
  /** Frames the eye bone was turned past the model's eye room (by more than 0.1°), and the furthest past the hard limit (deg), the whole run. */
  pastRoom: number; pastHard: number;
}
/** Per eye (null: no such eye). */
export function readings(run: GazeRun): Record<'left' | 'right', EyeReadings | null> {
  const per = (side: 'left' | 'right'): EyeReadings | null => {
    if (!run.sides[side]) return null;
    const axis = WINDOWS.map(() => 0), iris: (number | null)[] = WINDOWS.map(() => null), shown: (number | null)[] = WINDOWS.map(() => null);
    let onset = 0, looking = 0, aimedShut = 0, pastRoom = 0, pastHard = 0;
    for (const frame of run.frames) {
      const r = frame.eyes[side];
      if (r) { if (r.pastRoom > 0.1) pastRoom++; pastHard = Math.max(pastHard, r.pastHard); }
      if (!r || r.intended === null || frame.f < WINDOWS[0][0]) continue;
      const seen = r.irisIntended ?? r.intended;
      if (seen <= LOOKING_DEG) { if (r.visible !== null ? r.visible >= 0.5 : (frame.lid ?? 0) < 0.5) looking++; else aimedShut++; }
      if (frame.f >= ONSET[0] && frame.f < ONSET[1]) { onset = Math.max(onset, r.intended); continue; }
      const w = WINDOWS.findIndex(([a, b]) => frame.f >= a && frame.f < b);
      axis[w] = Math.max(axis[w], r.intended);
      if (r.irisIntended !== null) iris[w] = Math.max(iris[w] ?? 0, r.irisIntended);
      if (r.visible !== null) shown[w] = Math.min(shown[w] ?? 1, r.visible);
    }
    return { axis, iris, shown, onset, looking, aimedShut, pastRoom, pastHard };
  };
  return { left: per('left'), right: per('right') };
}
