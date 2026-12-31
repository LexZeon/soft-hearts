// A small MMD-named body with both arms and finger roots (synthetic, no model file): enough for every performer's rig (the give, the
// rock-paper-scissors and the hand reach rigs) to find each side's arm. `names` renames bones by their MMD name (e.g. to English aliases).
// `twist`: forearm and upper-arm twist bones (腕捩, 手捩) in the arm's chain ('chain': upper → 腕捩 → elbow → 手捩 → wrist), or stray
// helper bones by those names hung under the chest ('stray'); omitted: none.
import { Bone, Skeleton, SkinnedMesh } from 'three';

export function armBody(names: Readonly<Record<string, string>> = {}, options: { twist?: 'chain' | 'stray' } = {}): SkinnedMesh {
  const mesh = new SkinnedMesh(), bones: Bone[] = [];
  const add = (name: string, x: number, y: number, z: number, parent: Bone | SkinnedMesh = mesh) => {
    const bone = new Bone(); bone.name = names[name] ?? name; bone.position.set(x, y, z); bones.push(bone); parent.add(bone); return bone;
  };
  add('センター', 0, 0, 0);
  const chest = add('上半身', 0, 10, 0);
  const head = add('頭', 0, 5, 0, chest);
  add('左目', 0.3, 0.5, -0.4, head); add('右目', -0.3, 0.5, -0.4, head);
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  for (const [prefix, s] of [['右', -1], ['左', 1]] as const) {
    const upper = add(`${prefix}腕`, 1.4 * s, 2, 0, chest);
    let wrist: Bone;
    if (options.twist === 'chain') {
      const elbow = add(`${prefix}ひじ`, s, -0.3, 0, add(`${prefix}腕捩`, s, -0.3, 0, upper));
      wrist = add(`${prefix}手首`, s, -0.25, 0, add(`${prefix}手捩`, s, -0.25, 0, elbow));
    } else {
      wrist = add(`${prefix}手首`, 2 * s, -0.5, 0, add(`${prefix}ひじ`, 2 * s, -0.6, 0, upper));
      if (options.twist === 'stray') { add(`${prefix}腕捩`, 0.8 * s, 0.5, 0.3, chest); add(`${prefix}手捩`, 1.2 * s, -0.5, 0.3, chest); }
    }
    add(`${prefix}人指１`, 0.6 * s, 0, -0.2, wrist); add(`${prefix}中指１`, 0.7 * s, 0, 0, wrist); add(`${prefix}小指１`, 0.6 * s, 0, 0.2, wrist);
  }
  mesh.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones));
  return mesh;
}

/** The bone a body has under the MMD name `name` (after any rename). */
export const boneOf = (mesh: SkinnedMesh, name: string, names: Readonly<Record<string, string>> = {}): Bone =>
  mesh.skeleton.bones.find(b => b.name === (names[name] ?? name))!;
