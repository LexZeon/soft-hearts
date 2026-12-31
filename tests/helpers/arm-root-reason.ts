// Synthetic skeletons for the receipt reason order (Codex T-1743 fixture, adapted from tests/arm-missing-reasons.test.ts): a finger root that is there but misnumbered (2 above 1) against one that is really absent.
import { Bone, Float32BufferAttribute, Skeleton, SkinnedMesh, SphereGeometry, Uint16BufferAttribute } from 'three';
import { ArmReach } from '../../src/unbound/arm-reach';
import { armAbilityOf } from '../../src/unbound/arm-ability';

export const variants = [
  'index', 'little', 'both', 'middle', 'zero', 'mixed', 'noIndex', 'noLittle', 'none',
  'wrongWrist', 'noElbow', 'badAndAbsent', 'badAndNoElbow', 'badAndMixed', 'whole', 'noMiddle',
] as const;
type Variant = typeof variants[number];
function skeleton(variant: Variant, mirror: boolean) {
  const geometry = new SphereGeometry(1, 16, 12).translate(0, 10, 0);
  const mesh = new SkinnedMesh(geometry), bones: Bone[] = [];
  const add = (parent: Bone | null, name: string, x: number, y: number, z = 0) => {
    const bone = new Bone(); bone.name = name; bone.position.set(x, y, z); (parent ?? mesh).add(bone); bones.push(bone); return bone;
  };
  const chest = add(null, '上半身', 0, 7);
  add(chest, '頭', 0, 3);
  for (const [prefix, s] of [['左', 1], ['右', -1]] as const) {
    const v = (s < 0) !== mirror ? variant : 'whole';
    const upper = add(chest, `${prefix}腕`, s * 1.4, 1);
    const elbow = v === 'noElbow' || v === 'badAndNoElbow' ? null : add(upper, `${prefix}ひじ`, s * 2.5, -0.6);
    const wrist = add(v === 'wrongWrist' ? chest : elbow ?? upper, `${prefix}手首`, s * 2.1, -0.5);
    const joint = (finger: string, z: number, inverted: boolean) => {
      const atZero = v === 'zero';
      const parent = inverted || atZero ? add(wrist, prefix + finger + (atZero ? '０' : '２'), s * 0.2, 0, z) : wrist;
      add(parent, prefix + finger + (finger === '中指' && (v === 'mixed' || v === 'badAndMixed') ? '1' : '１'),
        s * (parent === wrist ? 0.65 : 0.45), 0, parent === wrist ? z : 0);
    };
    if (v !== 'none' && v !== 'noIndex') joint('人指', 0.22, ['index', 'both', 'badAndAbsent', 'badAndNoElbow', 'badAndMixed'].includes(v));
    if (v !== 'none' && v !== 'noMiddle') joint('中指', 0, v === 'middle');
    if (v !== 'none' && v !== 'noLittle' && v !== 'badAndAbsent') joint('小指', -0.22, v === 'little' || v === 'both');
  }
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  return { mesh, dispose: () => geometry.dispose() };
}

export function checkRoots(variant: Variant, mirror: boolean) {
  const { mesh, dispose } = skeleton(variant, mirror);
  try {
    const reach = new ArmReach(mesh);
    const ability = armAbilityOf(reach);
    const side = mirror ? 'left' : 'right', good = mirror ? 'right' : 'left';
    const bones = mesh.skeleton.bones, base = bones.map(b => b.quaternion.clone());
    const steps = [];
    let reason: string | null = null;
    for (let f = 0; f < 12; f++) {
      bones.forEach((b, i) => b.quaternion.copy(base[i]));
      mesh.updateMatrixWorld(true);
      const target = { pose: 'wave-small' as const, weight: 1, wave: 0.5 };
      reach.set(f < 8 ? { left: target, right: target } : undefined);
      reach.advance(1 / 30);
      const writes: string[] = [];
      reach.apply(b => writes.push(b.name));
      const receipt = reach.receipts.get(side);
      if (!f) reason = receipt?.reason ?? null;
      steps.push({ writes, state: receipt?.state, serial: receipt?.serial, good: reach.receipts.get(good),
        pose: bones.map(b => [...b.position.toArray(), ...b.quaternion.toArray()]) });
    }
    return { reason, ability, side, steps };
  } finally { dispose(); }
}
