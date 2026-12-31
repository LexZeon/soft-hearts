/**
 * I-284 (docs/claude/2026-12-06-i284-vrm-model-profile.md): a VRM's model check-up (模型档案). Until now only an MMD model had one, so on a
 * VRM every one of her small actions said "缺模型档案", the character page and the internal channel said it could do nothing, and a pinch
 * had no cheeks when the blush probe failed. The check-up of a model on the standard skeleton is built by the SAME rule as an MMD model's
 * (shared/stage/model-profile.ts buildModelProfile, through src/stage/model-profile.ts StageModelProfile); this file only hands it the rest
 * data, read off what the engine really drives:
 *
 *  - Bones: the standard skeleton's own (standard-skeleton.ts), in its order, so a mapped part IS the bone a motion track binds to. A part
 *    counts only when a motion on it moves the VRM: it drives one of the VRM's own bones (its humanoid map), or it only steers bones that do
 *    (the root, センター, グルーブ, the neck a VRM left optional — its standard bone sits above her driven head — the leg and toe IKs: their
 *    turns and moves reach the VRM through the driven bones below them, as on an MMD model; 両目 only with both eye bones). A part the VRM
 *    lacks, a twist bone (the VRM's skin has no twist share), the toe (the standard toe only aims the toe IK) and a finger tip are handed over
 *    under a name no alias matches, so the check-up never claims them.
 *  - Vertices: every skinned mesh of the VRM at rest, skinned, in the standard mesh's own space (stage units, she faces +z); each vertex's
 *    bone is the standard bone that drives its own dominant bone or the nearest one above it (hair goes with the head).
 *  - Morphs: the standard face's (standard-skeleton.ts standardMorphSpec, in its order: what the engine writes), each one's vertex offsets the
 *    VRM's own binds it writes (body-transfer.ts standardMorphBinds), weighted as the transfer weights them. So a slot is found by its
 *    standard name and kept only when its vertices really move in that slot's face region, exactly as on an MMD model.
 *  - No skin weights: no collision capsules are fitted (a VRM's capsules come from its own meshes, standard-capsules.ts).
 * Nothing here changes the model; pure three.js over the loaded model, no DOM.
 */
import { Matrix4, Vector3, type Bone, type BufferAttribute, type InterleavedBufferAttribute, type SkinnedMesh } from 'three';
import type { ProfileSource } from '../../stage';
import type { ModelProfileInput, ProfileBone, ProfileMorphOffsets } from '../../../shared/stage';
import type { StandardBone, Vec3 } from '../../../shared/foundation/universal-skeleton';
import { standardMorphBinds } from './body-transfer';
import type { StandardBody } from './standard-body';
import type { StandardBoneSpec } from './standard-skeleton';

/**
 * Standard bones that drive no bone of their own but steer the driven ones below them (their motion reaches the model through those).
 * The neck is one when a VRM has no neck bone (VRM 1.0 leaves it optional): the standard neck sits above her driven head, so a motion
 * on 首 turns her head exactly as her nod, shake and tilt clips ask (I-284).
 */
export const STEERING_PARTS: ReadonlySet<StandardBone> = new Set<StandardBone>(['root', 'center', 'groove', 'neck', 'legIkLeft', 'legIkRight', 'toeIkLeft', 'toeIkRight']);
/** What a left-out bone is called in the check-up's input: no alias, no finger reader matches it (the real bone keeps its name). */
export const LEFT_OUT = '#';

/** Whether a motion track on this standard bone moves the model (see the file's note). */
export function standardPartCounts(specs: readonly StandardBoneSpec[], index: number): boolean {
  const spec = specs[index];
  if (!spec) return false;
  if (spec.drives) return true;
  if (spec.slot && STEERING_PARTS.has(spec.slot)) return true;
  if (spec.slot === 'eyes') return (['eyeLeft', 'eyeRight'] as const).every(eye => !!specs.find(other => other.slot === eye)?.drives);
  return false;
}

type Block = { mesh: SkinnedMesh; offset: number; count: number };
type Vec = BufferAttribute | InterleavedBufferAttribute;

type ProfileBody = Pick<StandardBody, 'mesh' | 'specs' | 'morphs' | 'model'>;

/** The check-up's view of a model on the standard skeleton (StageModelProfile takes it as it takes an MMD mesh's). */
export function standardProfileSource(body: ProfileBody): ProfileSource {
  // One read: the input and the visible eye centers come from the same pass over the model (StageModelProfile calls input() once).
  let data: { input: ModelProfileInput; eyes: Vec3[] | null } | null = null;
  const read = () => data ??= standardProfileData(body);
  return { input: () => read().input, get eyes() { return read().eyes; }, get bones() { return body.mesh.skeleton.bones; }, root: body.mesh, get morphDictionary() { return body.mesh.morphTargetDictionary; } };
}

export function standardProfileInput(body: ProfileBody): ModelProfileInput { return standardProfileData(body).input; }

function standardProfileData(body: ProfileBody): { input: ModelProfileInput; eyes: Vec3[] | null } {
  const { mesh: standard, specs } = body;
  standard.updateMatrixWorld(true);
  const toStandard = new Matrix4().copy(standard.matrixWorld).invert();
  const rig = standard.geometry.userData.MMD as { iks?: { target?: number }[] } | undefined;
  const ikTargets = new Set((rig?.iks ?? []).map(ik => ik.target).filter((target): target is number => Number.isInteger(target)));
  const bones: ProfileBone[] = specs.map((spec, index) => ({
    name: standardPartCounts(specs, index) ? spec.name : `${LEFT_OUT}${spec.name}`, parent: spec.parent,
    position: [spec.position.x, spec.position.y, spec.position.z], ik: ikTargets.has(index),
  }));
  // The model's own bone → the standard bone that drives it.
  const driven = new Map<Bone, number>();
  specs.forEach((spec, index) => { if (spec.drives && !driven.has(spec.drives)) driven.set(spec.drives, index); });
  const standardOf = (bone: Bone | undefined): number => {
    for (let at: Bone | null | undefined = bone, steps = 0; at && steps < 256; at = at.parent as Bone | null, steps++) {
      const index = driven.get(at);
      if (index !== undefined) return index;
    }
    return -1;
  };

  // Every vertex block once (three's glTF loader makes each primitive its own mesh; primitives may share one position attribute).
  const blocks = new Map<Vec, Block>();
  let total = 0;
  for (const mesh of body.model.meshes) {
    const position = mesh.geometry.getAttribute('position');
    if (!position || position.itemSize !== 3 || blocks.has(position)) continue;
    blocks.set(position, { mesh, offset: total, count: position.count });
    total += position.count;
  }
  const positions = new Float32Array(total * 3), skinBone = new Int32Array(total).fill(-1);
  const point = new Vector3();
  // Where the eyes are seen: the eye mesh each eye bone drives (the vertices it dominates), in model space. A VRM's eye bones are the
  // look-at pivots, not the eyeballs (VRoid: on the bundled One 16 mm off the midline against her eyes' 39.5 mm), so the check-up's eye
  // LINE stays on the bones (its face-region rules are calibrated there) and the fallback cheeks measure from these (attachHead).
  const eyeParts = new Map<number, { x: number; y: number; z: number; count: number }>();
  specs.forEach((spec, index) => { if (spec.slot === 'eyeLeft' || spec.slot === 'eyeRight') eyeParts.set(index, { x: 0, y: 0, z: 0, count: 0 }); });
  for (const [position, block] of blocks) {
    const { mesh } = block, toModel = new Matrix4().multiplyMatrices(toStandard, mesh.matrixWorld);
    const skinIndex = mesh.geometry.getAttribute('skinIndex'), skinWeight = mesh.geometry.getAttribute('skinWeight');
    const skinned = !!mesh.skeleton && !!skinIndex && !!skinWeight && skinIndex.count === block.count && skinWeight.count === block.count;
    for (let v = 0; v < block.count; v++) {
      point.set(position.getX(v), position.getY(v), position.getZ(v));
      if (skinned) mesh.applyBoneTransform(v, point);
      point.applyMatrix4(toModel);
      positions.set([point.x, point.y, point.z], (block.offset + v) * 3);
      if (!skinned) continue;
      let best = -1, weight = 0;
      for (let k = 0; k < 4; k++) { const w = skinWeight!.getComponent(v, k); if (w > weight) { weight = w; best = skinIndex!.getComponent(v, k); } }
      const standardBone = best >= 0 ? standardOf(mesh.skeleton.bones[best]) : -1;
      skinBone[block.offset + v] = standardBone;
      const eye = eyeParts.get(standardBone);
      if (eye) { eye.x += point.x; eye.y += point.y; eye.z += point.z; eye.count++; }
    }
  }
  // [the model's left, its right] as proportions.eyes is stored; null when a bone drives too little to be an eye (kept on the bones then).
  const eyeAt = (slot: 'eyeLeft' | 'eyeRight'): Vec3 | null => {
    const index = specs.findIndex(spec => spec.slot === slot), eye = index >= 0 ? eyeParts.get(index) : undefined;
    return eye && eye.count >= 12 ? [eye.x / eye.count, eye.y / eye.count, eye.z / eye.count] : null;
  };
  const left = eyeAt('eyeLeft'), right = eyeAt('eyeRight');
  const eyes = left && right && left[0] * right[0] < 0 ? [left, right] : null;

  const morphs = body.morphs.map(morph => ({ name: morph.name, offsets: () => morphOffsets(standardMorphBinds(body.model, morph), blocks, toStandard) }));
  return { input: { positions, skinBone, bones, morphs }, eyes };
}

/**
 * One standard morph's vertex offsets: each bind's morph target, posed by the vertex's rest skinning and laid into the standard mesh's space,
 * times the bind weight (as the transfer writes it); a target two primitives of one block share counts once. null when nothing moves.
 */
function morphOffsets(binds: readonly { mesh: SkinnedMesh; index: number; weight: number }[], blocks: ReadonlyMap<Vec, Block>, toStandard: Matrix4): ProfileMorphOffsets | null {
  // The transfer adds each bind's weight to its own mesh's influence and clamps that influence to [0, 1] (body-transfer.ts applyFaces).
  // Measure the same (C-481): a target's binds are summed per mesh, as the transfer sums them, and clamped, so a negative bind the stage
  // clamps to 0 (or an over-1 sum it caps) no longer moves the profile's picture of the face. Primitives of one glTF mesh can share one
  // position block; each primitive's influence is its own, so the block's target is applied once, with the first primitive's weight
  // (the expression binds every primitive of a mesh alike), never the primitives' weights added together.
  const perMesh = new Map<SkinnedMesh, Map<number, { block: Block; weight: number }>>();
  for (const bind of binds) {
    const geometry = bind.mesh.geometry, position = geometry.getAttribute('position'), block = position ? blocks.get(position) : undefined;
    const target = geometry.morphAttributes.position?.[bind.index];
    if (!block || !target || target.count !== block.count || !(Number.isFinite(bind.weight) && bind.weight !== 0)) continue;
    const own = perMesh.get(bind.mesh) ?? new Map<number, { block: Block; weight: number }>(), entry = own.get(bind.index);
    if (entry) entry.weight += bind.weight; else own.set(bind.index, { block, weight: bind.weight });
    perMesh.set(bind.mesh, own);
  }
  const sums = new Map<number, [number, number, number]>(), seen = new Set<string>();
  const base = new Vector3(), moved = new Vector3();
  for (const [bindMesh, own] of perMesh) for (const [index, { block, weight: summed }] of own) {
    const key = `${block.offset}:${index}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const weight = Math.min(1, Math.max(0, summed));
    if (!(weight > 0)) continue;
    const bind = { mesh: bindMesh, index };
    const geometry = bind.mesh.geometry, position = geometry.getAttribute('position')!, target = geometry.morphAttributes.position![bind.index];
    const mesh = block.mesh, relative = geometry.morphTargetsRelative === true, toModel = new Matrix4().multiplyMatrices(toStandard, mesh.matrixWorld);
    const skinned = !!mesh.skeleton && !!geometry.getAttribute('skinIndex') && !!geometry.getAttribute('skinWeight');
    for (let v = 0; v < block.count; v++) {
      const px = position.getX(v), py = position.getY(v), pz = position.getZ(v);
      const dx = target.getX(v) - (relative ? 0 : px), dy = target.getY(v) - (relative ? 0 : py), dz = target.getZ(v) - (relative ? 0 : pz);
      if (!(dx * dx + dy * dy + dz * dz > 1e-14)) continue;
      base.set(px, py, pz); moved.set(px + dx, py + dy, pz + dz);
      if (skinned) { mesh.applyBoneTransform(v, base); mesh.applyBoneTransform(v, moved); }
      base.applyMatrix4(toModel); moved.applyMatrix4(toModel);
      const at = block.offset + v, sum = sums.get(at) ?? [0, 0, 0];
      sum[0] += (moved.x - base.x) * weight; sum[1] += (moved.y - base.y) * weight; sum[2] += (moved.z - base.z) * weight;
      sums.set(at, sum);
    }
  }
  const indices: number[] = [], deltas: number[] = [];
  for (const [vertex, [x, y, z]] of [...sums].sort((a, b) => a[0] - b[0])) if (x * x + y * y + z * z > 1e-14) { indices.push(vertex); deltas.push(x, y, z); }
  return indices.length ? { indices, deltas } : null;
}
