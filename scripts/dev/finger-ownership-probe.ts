/**
 * Bit-identical check for the finger ownership round (docs/claude/2026-12-20-finger-ownership.md): on the bundled models (Gene, Mumi, One),
 * every place that turns a finger name into a bone, and every writer that rides on it, is recorded as plain numbers and hashed per row:
 * the one name lookup (boneByNames, fingerJointAmbiguous) for every finger name, the arm reach's sides (finger bones, joints, tips,
 * shape joints, reasons, can() per pose) and its frames per pose and side, the performers' rigs (hand reach, rock-paper-scissors, give),
 * the model profile's bones, the retarget of every catalog motion (MMD models that are not the reviewed Gene), her actions through the
 * action player (bindings and frames), and every catalog motion through the base mixer (frames). Run it before and after a change and
 * diff the two outputs:
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/finger-ownership-probe.ts > before.json
 *
 * Read only: the models and motions are read from assets/bundled; nothing is written.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Bone, Quaternion, type AnimationClip, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadPmxForTargets, loadPublicGeneForTargets } from '../../tests/public-gene-fixture';
import { syntheticStandardBody } from '../../tests/helpers/unbound-vrm';
import { catalogMotions, motionBytes } from '../../tests/helpers/bundled-motions';
import { boneByNames, fingerJointAmbiguous } from '../../shared/foundation/bone-lookup';
import { fingersAmbiguous } from '../../src/unbound/arm-finger-roots';
import { ArmReach, type HandPose } from '../../src/unbound/arm-reach';
import { buildHandRig } from '../../src/initiative/hand-rig';
import { buildRpsRig } from '../../src/initiative/rps-performance';
import { buildGiveRig } from '../../src/initiative/give-performance';
import { HerActionPlayer } from '../../src/initiative/her-action';
import { StageModelProfile } from '../../src/stage/model-profile';
import { StageMotionRetarget } from '../../src/actions/motion-retarget';
import { parseVmdWith } from '../../src/foundation/vmd';
import { withKeyframeInterpolation } from '../../src/stage/keyframe-interpolation';
import { LayeredMmdAnimation } from '../../src/stage/motion-layers';
import { withoutGrants } from '../../src/unbound/window-mode/window-clips';
import { HER_ACTION_PACK, HER_ACTION_SPECS } from '../../shared/actions/her-actions';

const hash = (value: unknown) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(value)).digest('hex').slice(0, 16);
const quats = (mesh: SkinnedMesh) => { const out = new Float64Array(mesh.skeleton.bones.length * 4); mesh.skeleton.bones.forEach((b, i) => { out[i * 4] = b.quaternion.x; out[i * 4 + 1] = b.quaternion.y; out[i * 4 + 2] = b.quaternion.z; out[i * 4 + 3] = b.quaternion.w; }); return Buffer.from(out.buffer).toString('base64'); };
const positions = (mesh: SkinnedMesh) => { const out = new Float64Array(mesh.skeleton.bones.length * 3); mesh.skeleton.bones.forEach((b, i) => { out[i * 3] = b.position.x; out[i * 3 + 1] = b.position.y; out[i * 3 + 2] = b.position.z; }); return Buffer.from(out.buffer).toString('base64'); };

function boneIndexed(mesh: SkinnedMesh, value: unknown, depth = 0): unknown {
  if (value instanceof Bone) return `#${mesh.skeleton.bones.indexOf(value)}`;
  if (depth > 4 || value === null || typeof value !== 'object') return typeof value === 'number' ? Number(value.toFixed(12)) : value;
  if ((value as { isObject3D?: boolean }).isObject3D) return 'object3d';
  if (Array.isArray(value)) return value.map(v => boneIndexed(mesh, v, depth + 1));
  if ('isVector3' in (value as object) || 'isQuaternion' in (value as object)) return Object.values(value as object).map(v => typeof v === 'number' ? Number(v.toFixed(12)) : v);
  return Object.fromEntries(Object.entries(value as object).filter(([, v]) => typeof v !== 'function').map(([k, v]) => [k, boneIndexed(mesh, v, depth + 1)]));
}

const FINGER_WORDS = ['親指', '人指', '中指', '薬指', '小指']; // ui-zh-ok: MMD bone names
const DIGITS = ['０', '１', '２', '３', '0', '1', '2', '3', '先'];
const POSES: HandPose[] = ['wave-small', 'wave-big', 'vsign', 'heart', 'point', 'cheek', 'cheek-back', 'chin', 'mouth', 'tuck'];

async function probe(name: string, mesh: SkinnedMesh, kind: 'gene' | 'mmd' | 'vrm'): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const bones = mesh.skeleton.bones, index = (b: Bone | null) => b ? bones.indexOf(b) : -1;
  // 1. The one lookup, every finger name.
  const lookups: Record<string, [number, boolean]> = {};
  for (const prefix of ['左', '右']) for (const f of FINGER_WORDS) for (const d of DIGITS) { const n = `${prefix}${f}${d}`; lookups[n] = [index(boneByNames(bones, [n])), fingerJointAmbiguous(bones, n)]; } // ui-zh-ok
  out.lookups = hash(lookups);
  out.fingersAmbiguous = hash([fingersAmbiguous(bones, '左'), fingersAmbiguous(bones, '右')]); // ui-zh-ok
  // 2. The arm reach: its sides and every pose.
  mesh.updateMatrixWorld(true);
  const rest = bones.map(b => b.quaternion.clone()), restP = bones.map(b => b.position.clone());
  const reset = () => { bones.forEach((b, i) => { b.quaternion.copy(rest[i]); b.position.copy(restP[i]); }); mesh.updateMatrixWorld(true); };
  const reach = new ArmReach(mesh);
  const inner = reach as unknown as { sides: { s: number; fingerBones: Bone[]; fingerJoints: number[]; tips: Bone[]; shapeJoints: { bone: Bone; finger: number; joint: number; curl: unknown; spread: unknown }[]; palmRest: unknown; inferred: boolean; sound: boolean }[]; noSide: unknown };
  out.reachSides = hash(inner.sides.map(s => ({ s: s.s, fingers: s.fingerBones.map(index), joints: s.fingerJoints, tips: s.tips.map(index),
    shape: s.shapeJoints.map(j => [index(j.bone), j.finger, j.joint, boneIndexed(mesh, j.curl), boneIndexed(mesh, j.spread)]), palm: boneIndexed(mesh, s.palmRest), inferred: s.inferred, sound: s.sound })));
  out.reachNoSide = JSON.stringify(inner.noSide);
  out.reachCan = hash(POSES.map(p => [reach.can('left', p), reach.can('right', p)]));
  for (const side of ['left', 'right'] as const) for (const pose of POSES) {
    if (!reach.can(side, pose)) continue;
    reset();
    const r = new ArmReach(mesh), frames: string[] = [];
    for (let f = 0; f < 60; f++) {
      reset();
      r.set(f < 40 ? { left: null, right: null, [side]: { pose, weight: 1, wave: Math.sin(f / 4) } } : { left: null, right: null });
      r.advance(1 / 30); r.apply(() => {});
      frames.push(quats(mesh));
    }
    out[`reach:${side}:${pose}`] = hash(frames) + ' ' + JSON.stringify(r.receipts.get(side) ?? null);
  }
  reset();
  // 3. The performers' rigs.
  for (const side of ['left', 'right'] as const) {
    out[`handRig:${side}`] = hash(boneIndexed(mesh, buildHandRig(mesh, { side })));
    out[`rpsRig:${side}`] = hash(boneIndexed(mesh, buildRpsRig(mesh, null, side)));
    out[`giveRig:${side}`] = hash(boneIndexed(mesh, buildGiveRig(mesh, side)));
  }
  // 4. The profile.
  const profile = new StageModelProfile(mesh, { reviewed: kind === 'gene' }).profile;
  out.profileBones = hash(profile?.bones ?? null);
  // 5. The retarget (an MMD model that is not the reviewed Gene: Gene asked as unreviewed too, Mumi).
  const retarget = kind === 'vrm' ? null : new StageMotionRetarget(mesh, profile, { reviewed: false });
  const builder = (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: SkinnedMesh): AnimationClip } }).animationBuilder;
  const clipOf = (bytes: Uint8Array, transform: boolean) => {
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const vmd = parseVmdWith(buffer, transform && retarget?.transform ? retarget.transform : undefined);
    return { vmd, clip: builder.build(vmd, mesh) };
  };
  for (const motion of (process.env.PROBE_QUICK ? catalogMotions.filter(m => m.id === 'hello-wave' || m.id === 'normal') : catalogMotions)) {
    const bytes = motionBytes(motion.packId, motion.relativePath);
    const { vmd, clip } = clipOf(bytes, true);
    if (retarget) out[`retarget:${motion.packId}/${motion.id}`] = hash((vmd as { motions: unknown[] }).motions);
    // The base mixer: 20 frames of this motion as the pose layer.
    reset();
    const layered = new LayeredMmdAnimation(mesh), frames: string[] = [];
    layered.setClips({ pose: clip, gesture: null, expression: null });
    for (let f = 0; f < 20; f++) { layered.helper.update(1 / 30); frames.push(quats(mesh) + positions(mesh)); }
    layered.dispose?.();
    out[`mixer:${motion.packId}/${motion.id}`] = hash(frames);
    reset();
    // Her actions through the action player (the clip as the window loads it: retargeted on an MMD model that is not Gene).
    if (motion.packId === HER_ACTION_PACK) {
      const spec = HER_ACTION_SPECS[motion.id as keyof typeof HER_ACTION_SPECS];
      if (!spec || spec.mode === 'face') continue;
      const played = kind === 'mmd' ? clip : clipOf(bytes, false).clip;
      const player = new HerActionPlayer(withoutGrants(mesh)), actionFrames: string[] = [];
      const bound = player.bindable(played);
      const ok = player.play({ id: `probe-${motion.id}`, clip: played, mode: spec.mode });
      for (let f = 0; f < 90 && ok; f++) { player.restore(); reset(); player.frame(1 / 30, { yield: false }); actionFrames.push(quats(mesh)); }
      player.restore?.();
      out[`action:${motion.id}`] = hash([bound, ok, actionFrames]);
      reset();
    }
  }
  return out;
}

const result: Record<string, Record<string, string>> = {};
{
  const gene = await loadPublicGeneForTargets();
  result.gene = await probe('gene', gene.mesh, 'gene'); gene.close();
}
{
  const mumi = await loadPmxForTargets(new URL('../../assets/bundled/mumi/model.pmx', import.meta.url));
  result.mumi = await probe('mumi', mumi.mesh, 'mmd'); mumi.close();
}
{
  const one = await syntheticStandardBody('1.0', new Uint8Array(readFileSync(new URL('../../assets/bundled/one/one.vrm', import.meta.url))));
  result.one = await probe('one', one.mesh, 'vrm');
}
const rows = Object.values(result).reduce((n, r) => n + Object.keys(r).length, 0);
process.stdout.write(JSON.stringify({ rows, result }, null, 1) + '\n');
