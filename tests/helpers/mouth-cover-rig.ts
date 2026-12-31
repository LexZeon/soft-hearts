// A synthetic body whose head is a sphere mesh carried by the head bone (no model file), and a run of the showcase's "hand over the
// mouth" beat through the real path (validateBeats → ShowcasePerformer → ProceduralGenerator → UnboundFigure → ArmReach), frame by
// frame. Rewritten from Codex T-1278 / T-1301 (research on the bridge, read only) in the repo's style, with real triangles (T-1302: the
// original fixture kept only the sphere's vertices), and the variants the arm layer must hold for any uploaded model: a coarse mesh
// with no vertex in the mouth band, a dense one, English finger names, an accessory bound to the head in front of the mouth, face
// vertices near the mouth carried by another bone, no right arm.
//
// Each frame measures the right hand's four fingers (joint 1 → 2 → 3, two segments each) against the head:
// - `sphere`: the analytic sphere the mesh was cut from (its radius R; conservative: the faceted mesh lies inside it);
// - `solid`: the mesh's own surface (the sphere's triangles are a convex solid: the deepest a segment goes past its face planes).
// Millimetres throughout; `R` is the head's radius, the unit the margins are reported in.
import { Bone, BufferGeometry, Float32BufferAttribute, Line3, Plane, Skeleton, SkinnedMesh, SphereGeometry, Triangle, Uint16BufferAttribute, Uint32BufferAttribute, Vector3 } from 'three';
import { UnboundFigure, UNITS_PER_M } from '../../src/unbound/figure';
import { ShowcasePerformer } from '../../src/unbound/showcase/performer';
import { ProceduralGenerator } from '../../src/unbound/motion/procedural';
import { validateBeats } from '../../shared/unbound/showcase';

const MM = UNITS_PER_M / 1000;

export interface MouthRig {
  /** Head radius, half the eye distance, half the shoulder width (mm), finger length scale. */
  R: number; eye: number; shoulder: number; digit: number;
  /** 48×48 instead of 24×16 (the coarse one has no vertex in the mouth band). */
  dense?: boolean;
  /** Another grid (around, up) for the sphere, coarser still (24×16 has a cheek row; 16×10 has none at the cheek's height). */
  grid?: [number, number];
  /** An accessory bound to the head: four corners (two triangles) centred in front of the mouth, ±`half` mm across and up. */
  accessory?: { half: number; ahead: number } | null;
  /** The head's vertices within this many mm of the mouth's height and the middle are carried by the neck instead (no face there). */
  hollowMouth?: number;
  /** English finger names (RightIndex1 …) instead of MMD ones. */
  english?: boolean;
  /** No right arm (wrist and fingers absent). */
  noRightArm?: boolean;
  /** Drop the triangles (vertices only, as the T-1278 fixture had). */
  pointsOnly?: boolean;
}

const FINGER_EN: Readonly<Record<string, string>> = { 人: 'Index', 中: 'Middle', 薬: 'Ring', 小: 'Little' };

export function mouthRig(rig: MouthRig) {
  const { R, eye, shoulder, digit } = rig;
  const geometry = new BufferGeometry();
  geometry.userData.MMD = { iks: [], grants: [], rigidBodies: [], constraints: [], bones: [] };
  const mesh = new SkinnedMesh(geometry), bones: Bone[] = [], bone: Record<string, Bone> = {};
  const add = (id: string, name: string, parent: string, x: number, y: number, z = 0) => {
    const b = new Bone(); b.name = name; b.position.set(x * MM, y * MM, z * MM);
    bone[id] = b; bones.push(b); (bone[parent] ?? mesh).add(b);
  };
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  add('center', 'センター', '', 0, 900); add('pelvis', '下半身', 'center', 0, 0);
  add('spine', '上半身', 'center', 0, 115); add('chest', '上半身2', 'spine', 0, 165);
  add('neck', '首', 'chest', 0, 162); add('head', '頭', 'neck', 0, 90, 20);
  for (const s of [-1, 1] as const) {
    const p = s === 1 ? '左' : '右', en = s === 1 ? 'Left' : 'Right';
    add(`eye${s}`, `${p}目`, 'head', s * eye, 88 + 0.14 * R, 0.66 * R);
    if (s === -1 && rig.noRightArm) continue;
    add(`arm${s}`, `${p}腕`, 'chest', s * shoulder, 150);
    add(`elbow${s}`, `${p}ひじ`, `arm${s}`, s * 227, -140);
    add(`wrist${s}`, `${p}手首`, `elbow${s}`, s * 195, -110, 8);
    for (const [j, f] of ['人', '中', '薬', '小'].entries()) {
      let last = `wrist${s}`;
      for (const [i, num] of ['１', '２', '３'].entries()) {
        const id = `finger${s}${f}${i}`;
        add(id, rig.english ? `${en}${FINGER_EN[f]}${i + 1}` : `${p}${f}指${num}`, last, s * (i ? 23 : 65) * digit, (i ? -14 : -39) * digit, i ? 0 : (1.5 - j) * 19 * digit);
        last = id;
      }
    }
  }
  for (const s of [-1, 1] as const) {
    const p = s === 1 ? '左' : '右';
    add(`hip${s}`, `${p}足`, 'pelvis', s * 90, 0); add(`knee${s}`, `${p}ひざ`, `hip${s}`, s * 5, -426, 16);
    add(`foot${s}`, `${p}足首`, `knee${s}`, s * 10, -404, -14); add(`toe${s}`, `${p}つま先`, `foot${s}`, s * 10, -67, 130);
  }
  const ball = new SphereGeometry(R * MM, rig.grid?.[0] ?? (rig.dense ? 48 : 24), rig.grid?.[1] ?? (rig.dense ? 48 : 16)).translate(0, 1520 * MM, 20 * MM);
  const ballPos = ball.getAttribute('position'), ballNormal = ball.getAttribute('normal'), n = ballPos.count;
  const positions: number[] = [0, 0, 0, 0, 1660 * MM, 0], normals: number[] = [0, 1, 0, 0, 1, 0];
  for (let i = 0; i < n; i++) { positions.push(ballPos.getX(i), ballPos.getY(i), ballPos.getZ(i)); normals.push(ballNormal.getX(i), ballNormal.getY(i), ballNormal.getZ(i)); }
  const head = bones.indexOf(bone.head), neck = bones.indexOf(bone.neck);
  const owner: number[] = [0, 0];
  // The mouth's height on the sphere (head-local): a third of the way from its bottom up to the eyes, as measureHead reads it.
  const mouthY = 1520 - R + (0.14 * R + R) * 0.33;
  for (let i = 0; i < n; i++) {
    const x = ballPos.getX(i) / MM, y = ballPos.getY(i) / MM, z = ballPos.getZ(i) / MM;
    const hollow = rig.hollowMouth !== undefined && z > 20 && Math.abs(y - mouthY) < rig.hollowMouth && Math.abs(x) < rig.hollowMouth;
    owner.push(hollow ? neck : head);
  }
  const index: number[] = rig.pointsOnly ? [] : Array.from(ball.getIndex()!.array as ArrayLike<number>, v => v + 2);
  if (rig.accessory) {
    const { half, ahead } = rig.accessory, base = owner.length;
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      positions.push(dx * half * MM, (mouthY + dy * half) * MM, (20 + ahead) * MM); normals.push(0, 0, 1); owner.push(head);
    }
    if (!rig.pointsOnly) index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(owner.flatMap(o => [o, 0, 0, 0]), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(owner.flatMap(() => [1, 0, 0, 0]), 4));
  if (index.length) geometry.setIndex(new Uint32BufferAttribute(index, 1));
  mesh.updateMatrixWorld(true); mesh.bind(new Skeleton(bones));
  // ui-zh-ok: MMD morph names inside the model file, not interface text
  mesh.morphTargetDictionary = { まばたき: 8, あ: 1, 笑い: 2, にこり: 3, 照れ: 9, 赤面: 13, う: 12, 口すぼめ: 10 };
  mesh.morphTargetInfluences = Array(16).fill(0);
  // The sphere's own triangles (head-local, mm), for the solid's face planes.
  const centerLocal = new Vector3(0, 1520 * MM, 20 * MM).applyMatrix4(mesh.skeleton.boneInverses[head]);
  const planes: Plane[] = [];
  const ballIndex = ball.getIndex()!;
  for (let t = 0; t < ballIndex.count; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => new Vector3().fromBufferAttribute(ballPos, ballIndex.getX(t + k)).applyMatrix4(mesh.skeleton.boneInverses[head]).divideScalar(MM));
    const tri = new Triangle(a, b, c);
    if (tri.getArea() < 1e-9) continue;
    planes.push(tri.getPlane(new Plane()));
  }
  return { mesh, bone, centerLocal, planes, mouthY };
}

export interface MouthFrame {
  f: number; sphere: number; solid: number; finger: number; segment: number;
  /** With `keepChains`: each finger's three joints (head-local from the sphere's centre, mm). */
  chains?: [number, number, number][][];
  /** The right wrist in the world (mm), for step sizes. */
  wrist: [number, number, number];
}
export interface MouthRun { frames: MouthFrame[]; peak: number; wrote: boolean; able: boolean; R: number; armLength: number }

/** The hand over the mouth (or on the cheek) for 3 s (the showcase's hand-face, palm, right), at `fps`, 5.5 s in all. */
export function runMouthCover(rig: MouthRig, fps = 60, where: 'mouth' | 'cheek' = 'mouth', keepChains = false): MouthRun {
  const { mesh, bone, centerLocal, planes } = mouthRig(rig);
  const figure = new UnboundFigure(mesh, { xM: 0, depthM: 1 });
  const able = figure.hands.can('right', where);
  const armLength = rig.noRightArm ? NaN : (227 ** 2 + 140 ** 2) ** 0.5 + (195 ** 2 + 110 ** 2 + 8 ** 2) ** 0.5;
  try {
    const performer = new ShowcasePerformer({ x: 0, z: -1 }, 0.5, 18, 'standing');
    const clip = validateBeats([{ at: 0, kind: 'hand-face', where, how: 'palm', side: 'right', dur: 3, intensity: 0.6 }], { from: 0, to: 5 });
    if (!clip) throw new Error('the beat is valid');
    performer.append(clip.beats);
    const generator = new ProceduralGenerator(), lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } }, dt = 1 / fps;
    figure.frame(0, 0);
    let peak = 0, wrote = false;
    const frames: MouthFrame[] = [];
    const total = Math.round(5.5 * fps);
    for (let f = 0; f <= total; f++) {
      const { intent } = performer.frame(dt, lens);
      figure.setPoseTargets(generator.generate({ intent, t: performer.clock, dt, sense: figure.sense! }));
      figure.frame(dt, 0);
      mesh.updateMatrixWorld(true);
      peak = Math.max(peak, intent.hands.right?.weight ?? 0);
      wrote ||= figure.hands.receipts.get('right')?.state === 'wrote';
      if (rig.noRightArm) continue;
      const toHead = bone.head.matrixWorld.clone().invert();
      const w = bone['wrist-1'].getWorldPosition(new Vector3()).divideScalar(MM);
      let best: MouthFrame = { f, sphere: Infinity, solid: Infinity, finger: -1, segment: -1, wrist: [w.x, w.y, w.z] };
      const chains: [number, number, number][][] = [];
      ['人', '中', '薬', '小'].forEach((k, finger) => {
        const chain = [0, 1, 2].map(j => bone[`finger-1${k}${j}`].getWorldPosition(new Vector3()).applyMatrix4(toHead).sub(centerLocal).divideScalar(MM));
        chains.push(chain.map(v => [v.x, v.y, v.z] as [number, number, number]));
        for (const segment of [0, 1]) {
          const line = new Line3(chain[segment], chain[segment + 1]);
          const sphere = line.closestPointToPoint(new Vector3(), true, new Vector3()).length() - rig.R;
          // The solid: sampled along the segment, the most a point is past every face plane (negative: inside by that much).
          let solid = Infinity;
          for (let u = 0; u <= 1.0001; u += 1 / 32) {
            const p = line.at(u, new Vector3()).add(centerLocal.clone().divideScalar(MM));
            let out = -Infinity;
            for (const plane of planes) out = Math.max(out, plane.distanceToPoint(p));
            solid = Math.min(solid, out);
          }
          if (sphere < best.sphere) best = { ...best, sphere, finger, segment };
          best.solid = Math.min(best.solid, solid);
        }
      });
      frames.push(keepChains ? { ...best, chains } : best);
    }
    return { frames, peak, wrote, able, R: rig.R, armLength };
  } finally { figure.dispose(); }
}

/** The run's worst frame against the sphere and against the mesh's own surface. */
export function worst(run: MouthRun): { sphere: MouthFrame; solid: MouthFrame } {
  const by = (key: 'sphere' | 'solid') => run.frames.reduce((a, b) => (b[key] < a[key] ? b : a));
  return { sphere: by('sphere'), solid: by('solid') };
}

/** Rigs from Codex T-1278 (mm): A ordinary, B big head on narrow shoulders and short fingers, C small head and long fingers. */
export const RIG_A: MouthRig = { R: 90, eye: 34, shoulder: 176, digit: 1 };
export const RIG_B: MouthRig = { R: 120, eye: 55, shoulder: 132, digit: 0.85 };
export const RIG_C: MouthRig = { R: 72, eye: 33, shoulder: 162, digit: 1.2 };
