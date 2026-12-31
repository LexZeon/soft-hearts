/**
 * Numbers for finger ownership round 2 (docs/claude/2026-12-20-finger-ownership.md「第二轮」): on the bundled Gene and Mumi with bones renamed in
 * memory (Codex T-1870's setup: the real wrist without its standard name, a helper named like a wrist elsewhere with a child named like the ring
 * root), which bone each reader takes for the right wrist, and how far the bundled greeting (hello-wave) turns the real ring root and the
 * helper's child on the action player and the base mixer, at 30 and 60 frames a second, as authored and retargeted. Uses only APIs that existed
 * before the round, so the same file runs on an older checkout:
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/wrist-ownership-probe.ts
 *
 * Read only: the models and the motion are read from assets/bundled; nothing is written.
 */
import { type AnimationClip, type Bone, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { HandOwnership, wristOf } from '../../shared/foundation/hand-ownership';
import { boneByNames } from '../../shared/foundation/bone-lookup';
import { HerActionPlayer } from '../../src/initiative/her-action';
import { LayeredMmdAnimation } from '../../src/stage/motion-layers';
import { StageModelProfile } from '../../src/stage/model-profile';
import { StageMotionRetarget } from '../../src/actions/motion-retarget';
import { ArmReach } from '../../src/unbound/arm-reach';
import { parseVmdWith } from '../../src/foundation/vmd';
import { withKeyframeInterpolation } from '../../src/stage/keyframe-interpolation';
import { withoutGrants } from '../../src/unbound/window-mode/window-clips';
import { bundledMotionBytes } from '../../tests/helpers/bundled-motions';
import { boneNamed, loadModel, snapshot, turnedDeg, type ModelName } from '../../tests/helpers/finger-owner-rigs';

const RING = '右薬指１', WRIST = '右手首'; // ui-zh-ok: MMD bone names
// ui-zh-ok: MMD bone names inside the model files
const CASES: readonly { label: string; model: ModelName; helper: string; child: string; realName: string; helperName: string; twin?: string }[] = [
  { label: 'gene/helper-before', model: 'gene', helper: '両目', child: '両目先', realName: 'RightWrist', helperName: 'RightHand' },
  { label: 'gene/helper-after', model: 'gene', helper: '前クローク1_2', child: '前クローク1End', realName: 'RightWrist', helperName: 'RightHand' },
  { label: 'gene/exact-twin-before', model: 'gene', helper: '両目', child: '両目先', realName: WRIST, helperName: WRIST },
  { label: 'gene/high-rank-helper', model: 'gene', helper: '前クローク1_2', child: '前クローク1End', realName: 'RightHand', helperName: 'RightWrist' },
  { label: 'mumi/helper-before', model: 'mumi', helper: 'J_Sec_C_Hood_01', child: 'J_Sec_C_Hood_end_01', realName: 'RightWrist', helperName: 'RightHand' },
  { label: 'gene/same-elbow', model: 'gene', helper: '右手捩連', child: '', realName: 'RightWrist', helperName: 'RightHand' },
];

function clipOf(mesh: SkinnedMesh, retarget?: StageMotionRetarget): AnimationClip {
  const bytes = bundledMotionBytes('hello-wave');
  const vmd = parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, retarget?.transform);
  return (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: SkinnedMesh): AnimationClip } }).animationBuilder.build(vmd, mesh);
}

function peaks(mesh: SkinnedMesh, clip: AnimationClip, watch: readonly Bone[], fps: number) {
  const reset = snapshot(mesh), rest = watch.map(b => b.quaternion.clone()), action = watch.map(() => 0), mixer = watch.map(() => 0);
  const player = new HerActionPlayer(withoutGrants(mesh));
  if (player.play({ id: `p-${fps}-${Math.random()}`, clip, mode: 'arms' })) {
    for (let f = 0; f < 2 * fps; f++) { player.restore(); reset(); player.frame(1 / fps, { yield: false }); watch.forEach((b, i) => { action[i] = Math.max(action[i], turnedDeg(b, rest[i])); }); }
  }
  player.restore(); reset();
  const layered = new LayeredMmdAnimation(mesh);
  layered.setClips({ pose: clip, gesture: null, expression: null });
  for (let f = 0; f < 2 * fps; f++) { layered.helper.update(1 / fps); watch.forEach((b, i) => { mixer[i] = Math.max(mixer[i], turnedDeg(b, rest[i])); }); }
  layered.dispose(); reset();
  const r = (v: number) => Number(v.toFixed(2));
  return { action: action.map(r), mixer: mixer.map(r) };
}

const out: Record<string, unknown> = {};
for (const c of CASES) {
  const { mesh, close } = await loadModel(c.model);
  try {
    const bones = mesh.skeleton.bones, at = (b: Bone | null | undefined) => b ? bones.indexOf(b) : -1;
    const real = boneNamed(mesh, WRIST), ring = boneNamed(mesh, RING), helper = boneNamed(mesh, c.helper), child = c.child ? boneNamed(mesh, c.child) : null;
    real.name = c.realName; helper.name = c.helperName; if (child) child.name = RING;
    const profile = new StageModelProfile(mesh, { reviewed: false }).profile;
    const retarget = profile ? new StageMotionRetarget(mesh, profile, { reviewed: false }) : undefined;
    const watch = [ring, child ?? helper, real, helper];
    out[c.label] = {
      bones: { real: at(real), helper: at(helper), ring: at(ring), helperChild: at(child) },
      wrist: { hand: at(wristOf(bones, 'right')), lookup: at(boneByNames(bones, [WRIST])), profile: profile?.bones.map.wristRight?.index ?? -1,
        ringInHand: at(new HandOwnership(bones).finger(RING).bone), profileRing: profile?.bones.fingers.ring1Right?.index ?? -1 },
      reachRight: new ArmReach(mesh).can('right', 'wave-small'),
      // [real ring, helper child (or the helper), real wrist, helper] peak degrees
      authored: { 30: peaks(mesh, clipOf(mesh), watch, 30), 60: peaks(mesh, clipOf(mesh), watch, 60) },
      retargeted: { 30: peaks(mesh, clipOf(mesh, retarget), watch, 30), 60: peaks(mesh, clipOf(mesh, retarget), watch, 60) },
    };
  } finally { close(); }
}
console.log(JSON.stringify(out, null, 1));
