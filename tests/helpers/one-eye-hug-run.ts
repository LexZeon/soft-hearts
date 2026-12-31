// T-1265 follow-up (docs/claude/2026-12-15-gaze-follows-real-head.md "后续"): a full-screen hug or kiss on a small synthetic body with two
// eyes, one (left or right) or none, through the real frame loop: the director with the peek and close-moment actions, the procedural
// generator, her face (HerOutFace, as the page wraps her body), the figure, the floor framing and the near plane following her. Two body
// proportions after Codex's T-1265 re-test: A (1.60 m, eyes 56.5 mm apart) and B (1.42 m, eyes 71 mm apart, set higher and further forward).
// `hide` takes eyes out of what the director reads on some frames (an eye that cannot be read then), as a sense that lost it would.
import { Bone, Float32BufferAttribute, Quaternion, Scene, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3, type Object3D } from 'three';
import { Director } from '../../src/unbound/director/director';
import { closeMomentAction } from '../../src/unbound/director/close-moment';
import { PEEK_LENS } from '../../src/unbound/director/peek-lens';
import { ProceduralGenerator } from '../../src/unbound/motion/procedural';
import { UnboundFigure, UNITS_PER_M as U } from '../../src/unbound/figure';
import { WorldCamera, nearPlaneFor } from '../../src/unbound/camera';
import { FloorFraming } from '../../src/unbound/floor-framing';
import { nearBodyOf, nearStations } from '../../src/unbound/pull-near';
import { lensView, type LensView, type V3 } from '../../src/unbound/motion/lens-align';
import type { BodySense } from '../../src/unbound/motion/generator';
import { planCloseMoment } from '../../shared/unbound/close-moments';
import { NEUTRAL_MOOD, planPeek } from '../../shared/unbound/director';
import { eyeHeightFor, resolvePhysicalScreen } from '../../shared/unbound/world';
import { capsuleEnds, measureBodyCapsules } from '../../src/foundation/body-capsules';
import { HerOutFace } from '../../src/unbound/her/out-face';
import { ProceduralLife, lifeRig } from '../../src/stage/procedural-life';
import { MORPH_ALIASES } from '../../shared/actions';
import { faceView } from './window-face-fixture';

export type OneEyeRig = 'A' | 'B';
/** DeepSeek c601 #3: 'middle' is one eye (named left) on her middle; 'left on right' one named left that sits on her right. */
export type EyeSet = 'both' | 'left' | 'right' | 'none' | 'middle' | 'left on right';
export interface CloseRunFrame { t: number; phase: string | null; cancelled: string | null; head: V3 | null; headTurn: Quaternion; eyes: { left: V3 | null; right: V3 | null }; lens: LensView }
export interface CloseRun { frames: CloseRunFrame[]; holdAt: number | null; cancelled: string | null; cancelAt: number | null }

function body(rig: OneEyeRig, eyes: EyeSet): SkinnedMesh {
  const small = rig === 'B', s = (small ? 1.42 : 1.6) * U / 3.4, mesh = new SkinnedMesh(), bones: Bone[] = [];
  const add = (name: string, x: number, y: number, z: number, parent: Object3D = mesh) => {
    const b = new Bone(); b.name = name; b.position.set(x * s, y * s, z * s); parent.add(b); bones.push(b); return b;
  };
  const center = add('センター', 0, 1, 0), chest = add('上半身', 0, 1, 0, center), neck = add('首', 0, 1, 0, chest), head = add('頭', 0, 0.22, 0, neck);
  for (const [side, q] of [['左', 1], ['右', -1]] as const) {
    const arm = add(`${side}腕`, q * 0.31, 0.8, 0, chest), elbow = add(`${side}ひじ`, q * 0.58, -0.1, 0.03, arm), wrist = add(`${side}手首`, q * 0.6, -0.12, 0.02, elbow);
    add(`${side}中指１`, q * 0.16, 0, 0, wrist); add(`${side}人指１`, q * 0.16, 0, 0.055, wrist); add(`${side}小指１`, q * 0.16, 0, -0.055, wrist);
    const hip = add(`${side}足`, q * 0.12, 0, 0, center), knee = add(`${side}ひざ`, 0, -0.48, 0.02, hip); add(`${side}足首`, 0, -0.47, -0.02, knee);
  }
  for (const [q, name, side] of [[1, '左目', 'left'], [-1, '右目', 'right']] as const)
    if (eyes === 'both' || eyes === side) add(name, q * (small ? 0.085 : 0.06), small ? 0.04 : 0, small ? 0.16 : 0.13, head);
  if (eyes === 'middle' || eyes === 'left on right') add('左目', eyes === 'middle' ? 0 : -(small ? 0.085 : 0.06), small ? 0.04 : 0, small ? 0.16 : 0.13, head); // ui-zh-ok: MMD bone name
  // A floor triangle and a hand (for the reach), and a head ellipsoid skinned to the head bone (her measured face).
  const wrist = bones.findIndex(b => b.name === '右手首'), headIndex = bones.indexOf(head);
  const vertices = [-1, 0, 0, 1, 0, 1, 0, 3.4, 0, -1.65, 2.565, 0.09, -1.65, 2.565, 0.01, -1.75, 2.565, 0.05], owners = [0, 0, 0, wrist, wrist, wrist];
  for (let i = 0; i < 9; i++) for (let j = 0; j < 12; j++) {
    const h = (i - 4) * Math.PI / 8, a = j * Math.PI / 6;
    vertices.push(0.16 * Math.cos(h) * Math.cos(a), 3.18 + 0.22 * Math.sin(h), 0.19 * Math.cos(h) * Math.sin(a)); owners.push(headIndex);
  }
  mesh.geometry.setAttribute('position', new Float32BufferAttribute(vertices.map(v => v * s), 3));
  mesh.geometry.setAttribute('skinIndex', new Uint16BufferAttribute(owners.flatMap(i => [i, 0, 0, 0]), 4));
  mesh.geometry.setAttribute('skinWeight', new Float32BufferAttribute(owners.flatMap(() => [1, 0, 0, 0]), 4));
  mesh.geometry.userData.MMD = { iks: [], grants: [], bones: bones.map(() => ({})) };
  new Scene().add(mesh); mesh.bind(new Skeleton(bones));
  mesh.morphTargetInfluences = Array(15).fill(0);
  mesh.morphTargetDictionary = { [MORPH_ALIASES.smileEyes[0]]: 2, [MORPH_ALIASES.mouthSmile[0]]: 3, 'あ': 1, 'まばたき': 4 };
  return mesh;
}

/** One close moment from F0 (after 30 frames to settle), for `seconds`; `hide(t)` says which eyes the director cannot read at `t`. */
export function runOneEyeClose(rig: OneEyeRig, eyes: EyeSet, fps: number, options: { kind?: 'hug' | 'kiss' | 'look'; seconds?: number; hide?: (t: number) => ('left' | 'right')[] } = {}): CloseRun {
  const height = 864, display = { bounds: { x: 0, y: 0, width: 1536, height }, workArea: { x: 0, y: 0, width: 1536, height: height - 48 }, scaleFactor: 2.5, internal: true };
  const screen = resolvePhysicalScreen(display, null), placement = { xM: 0.25, depthM: 2 };
  const world = { screen, display: display.bounds, workArea: display.workArea, window: display.workArea, mapping: 'physical' as const, viewerDistanceM: 0.55, eyeHeightM: eyeHeightFor(screen, display, 0.55), placement };
  const camera = new WorldCamera(), framing = new FloorFraming(camera), mesh = body(rig, eyes);
  const figure = new UnboundFigure(mesh, placement), face = new HerOutFace(() => 0.5);
  face.camera = camera;
  face.attach({ body: figure, mesh, profile: null, painter: null, reviewed: false, standard: false, url: 'synthetic' } as never);
  face.loadLife({ ProceduralLife, lifeRig } as never);
  face.setMood(faceView({ characterId: 'one-eye', primary: 'calm', companion: null }));
  const caps = measureBodyCapsules(mesh), ends: Vector3[] = [];
  let lens: LensView | null = null, near = 0.05, frustum = framing.apply(world), t = 0;
  const director = new Director([PEEK_LENS, closeMomentAction({
    near: () => { const b = nearBodyOf(figure); return b && lens ? nearStations(lens, b) : null; },
    mouth: () => ({ mayStart: true, speaking: false }), armsFree: () => true, armsCan: () => figure.armsCan,
  })], new ProceduralGenerator(), () => {});
  const kind = options.kind ?? 'hug';
  const plan = kind === 'look' ? planPeek(NEUTRAL_MOOD, () => 0.5) : planCloseMoment({ kind, after: 'grin', via: 'own', mood: { ...NEUTRAL_MOOD, O: 78, E: 65, D: 60 }, label: 'close' }, () => 0.5);
  const home = { x: placement.xM, z: -placement.depthM };
  const sensed = (): BodySense | null => {
    const s = figure.sense, gone = options.hide?.(t) ?? [];
    return s && gone.length ? { ...s, eyes: { left: gone.includes('left') ? null : s.eyes.left, right: gone.includes('right') ? null : s.eyes.right } } : s;
  };
  const inner = { get intentIdle() { return figure.intentIdle; }, get sense() { return sensed(); }, setPoseTargets: (g: never) => figure.setPoseTargets(g) } as never;
  const owners = face.wrap(inner);
  const headBone = mesh.skeleton.bones.find(b => b.name === '頭')!;
  const frames: CloseRunFrame[] = [];
  const random = Math.random; Math.random = () => 0.5;
  try {
    const last = Math.round(fps * (options.seconds ?? 13));
    for (let f = -30; f <= last; f++) {
      const dt = f === -30 ? 0 : 1 / fps; t = Math.max(0, f) / fps;
      lens = lensView({ x: camera.position.x / U, y: camera.position.y / U, z: camera.position.z / U }, frustum);
      if (f === 0) director.command({ type: 'start', id: 'one-eye', plan, trial: false, armAfterMs: 0 } as never, { lens, home });
      director.frame(dt, { lens, home }, owners);
      face.frame(dt, inner, { shown: true, adjusting: director.active, voiced: false, speaking: false, walking: figure.walking, nowMs: 1e6 + f * 1000 / fps });
      figure.frame(dt);
      frustum = framing.follow(dt, world, figure, near, director.cameraDipM) ?? frustum;
      mesh.updateMatrixWorld(true); capsuleEnds(mesh, caps, ends);
      const next = nearPlaneFor(ends, caps.map(c => c.r), camera.position.z);
      if (Math.abs(next - near) > 1e-5) { near = next; frustum = framing.apply(world, near); }
      camera.updateMatrixWorld(true);
      if (f < 0) continue;
      const s = figure.sense!;
      frames.push({ t, phase: director.phase, cancelled: director.cancelled, head: s.head, headTurn: headBone.getWorldQuaternion(new Quaternion()), eyes: { ...s.eyes }, lens });
    }
  } finally { Math.random = random; figure.dispose(); }
  const hold = frames.find(r => r.phase === 'hold'), cancel = frames.find(r => r.cancelled);
  return { frames, holdAt: hold?.t ?? null, cancelled: cancel?.cancelled ?? null, cancelAt: cancel?.t ?? null };
}

/**
 * The R29 "unexpected step" of her head over the run: how far (mm) its position on a frame is from carrying on from the last two frames,
 * and how far (degrees) its turn is from carrying on the last frame's turn. Small for smooth moves; a jump or a sudden stop shows.
 */
export function headSteps(run: CloseRun): { mm: number; deg: number } {
  let mm = 0, deg = 0;
  const f = run.frames;
  for (let i = 2; i < f.length; i++) {
    const a = f[i - 2].head, b = f[i - 1].head, c = f[i].head;
    if (a && b && c) mm = Math.max(mm, 1000 * Math.hypot(c.x - 2 * b.x + a.x, c.y - 2 * b.y + a.y, c.z - 2 * b.z + a.z));
    const step = f[i - 1].headTurn.clone().multiply(f[i - 2].headTurn.clone().invert()), want = step.multiply(f[i - 1].headTurn);
    deg = Math.max(deg, want.angleTo(f[i].headTurn) * 180 / Math.PI);
  }
  return { mm, deg };
}
