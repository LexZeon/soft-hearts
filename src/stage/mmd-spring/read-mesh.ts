/**
 * I-318 (docs/claude/2026-12-29-springs-for-mmd.md): an MMD mesh as the chain finder and the spring rig read it. Bind pose only (position
 * attribute, bone inverses), so a model that is posed right now reads the same as at rest. Copies; the mesh is never changed.
 */
import { BufferAttribute, BufferGeometry, Matrix4, SkinnedMesh, Vector3, type Bone, type Object3D } from 'three';
import type { StandardBone } from '../../../shared/foundation/universal-skeleton';
import { slotBones } from '../part-picks';
import type { BoneSkin, RestBone } from './find-chains';
import { materialWord } from './names';

/** MMD's convention: one unit is 8 cm. */
export const MMD_UNITS_PER_M = 12.5;
interface MmdData { rigidBodies?: unknown; iks?: { links?: { index?: number }[] }[]; grants?: { index?: number }[] }
const mmdOf = (mesh: SkinnedMesh): MmdData => (mesh.geometry?.userData as { MMD?: MmdData } | undefined)?.MMD ?? {};

/** The model brings no physics of its own: not one dynamic rigid body in the file, read or not (one that is only broken still means it had physics). */
export function bringsNoPhysics(mesh: SkinnedMesh): boolean {
  const mmd = (mesh.geometry?.userData as { MMD?: MmdData } | undefined)?.MMD;
  if (!mmd || !mesh.skeleton?.bones.length) return false; // not an MMD model (a VRM's standard skeleton)
  return !Array.isArray(mmd.rigidBodies) || mmd.rigidBodies.every(body => (body as { type?: unknown } | null)?.type === 0);
}

export interface MeshReading {
  readonly bones: readonly RestBone[];
  readonly slots: ReadonlyMap<StandardBone, Bone>;
  /** Local units per metre: MMD's 12.5, or read from her height where a model is plainly drawn at another size. */
  readonly unit: number;
}

export function readMesh(mesh: SkinnedMesh): MeshReading {
  const { bones, boneInverses } = mesh.skeleton, slots = slotBones(bones), index = new Map<Object3D, number>(bones.map((bone, i) => [bone, i]));
  const slotOf = new Map<Bone, StandardBone>([...slots].map(([slot, bone]) => [bone, slot]));
  const granted = new Set((mmdOf(mesh).grants ?? []).map(grant => grant.index)), links = new Set((mmdOf(mesh).iks ?? []).flatMap(ik => (ik.links ?? []).map(link => link.index)));
  const skin = readSkin(mesh), m = new Matrix4(), toMesh = new Matrix4().copy(mesh.bindMatrix).invert();
  const read = bones.map((bone, i): RestBone => ({ bone, name: bone.name, parent: index.get(bone.parent as Object3D) ?? -1,
    rest: new Vector3().setFromMatrixPosition(m.copy(boneInverses[i]).invert().premultiply(toMesh)), skin: skin[i], slot: slotOf.get(bone) ?? null, granted: granted.has(i), ikLink: links.has(i) }));
  const y = (slot: StandardBone) => { const bone = slots.get(slot), i = bone ? index.get(bone) : undefined; return i === undefined ? null : read[i].rest.y; };
  const head = y('head'), ankle = y('ankleLeft') ?? y('ankleRight'), tall = head !== null && ankle !== null ? head - ankle : 0; // about 1.3 m
  return { bones: read, slots, unit: tall > 0 && (tall < 6 || tall > 40) ? tall / 1.3 : MMD_UNITS_PER_M };
}

/** A sample of what each bone moves: every vertex counts to its weight, the ones it carries most (over half) lend their places. */
function readSkin(mesh: SkinnedMesh): BoneSkin[] {
  const { position, skinIndex, skinWeight } = attributesOf(mesh);
  const skins = mesh.skeleton.bones.map((): BoneSkin => ({ weight: 0, min: new Vector3(Infinity, Infinity, Infinity), max: new Vector3(-Infinity, -Infinity, -Infinity), points: [], hair: 0, skirt: 0 }));
  if (!position || !skinIndex || !skinWeight) return skins;
  const word = new Uint8Array(position.count);
  for (const { name, vertices } of byMaterial(mesh)) { const says = materialWord(name); if (says) for (const v of vertices) word[v] = says === 'hair' ? 1 : 2; }
  const p = new Vector3();
  for (let v = 0; v < position.count; v++) {
    p.fromBufferAttribute(position, v);
    if (![p.x, p.y, p.z].every(Number.isFinite)) continue;
    for (let k = 0; k < 4; k++) {
      const s = skins[skinIndex.getComponent(v, k)], w = skinWeight.getComponent(v, k);
      if (!s || !(w > 0)) continue;
      s.weight += w;
      if (word[v] === 1) s.hair += w; else if (word[v] === 2) s.skirt += w;
      if (w > 0.5) { s.min.min(p); s.max.max(p); s.points.push(p.clone()); }
    }
  }
  return skins;
}
const attributesOf = (mesh: SkinnedMesh) => ({ position: mesh.geometry.getAttribute('position'), skinIndex: mesh.geometry.getAttribute('skinIndex'), skinWeight: mesh.geometry.getAttribute('skinWeight') });

function byMaterial(mesh: SkinnedMesh): { name: string; vertices: Set<number> }[] {
  const { index, groups } = mesh.geometry, count = mesh.geometry.getAttribute('position')?.count ?? 0, materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  const sets = new Map<number, Set<number>>();
  for (const group of groups.length ? groups : [{ start: 0, count: index ? index.count : count, materialIndex: 0 }]) {
    const at = group.materialIndex ?? 0, set = sets.get(at) ?? new Set<number>(), end = Math.min(group.start + group.count, index ? index.count : count);
    for (let i = Math.max(0, group.start); i < end; i++) { const v = index ? index.getX(i) : i; if (v < count) set.add(v); }
    sets.set(at, set);
  }
  return [...sets].map(([at, vertices]) => ({ name: String(materials[at]?.name ?? ''), vertices }));
}

/**
 * An MMD model is one mesh; the body colliders tell her skin from the clothes over it by mesh (../vrm-spring/body-colliders.ts). So: one
 * unseen piece per material, on her own skeleton, only to measure. Vertices of a bone hung off her shoulder that is not her arm (a wide
 * sleeve's own bones) are left out: her shoulder is not as thick as the sleeve.
 */
/** A material counts as swinging from this share of its vertices; a bone as shown elsewhere from this many. */
const SWINGS = 0.3, SHOWN = 12;
export function measuringPieces(mesh: SkinnedMesh, reading: MeshReading, swinging: ReadonlySet<number>): { meshes: SkinnedMesh[]; dispose(): void } {
  const { position, skinIndex, skinWeight } = attributesOf(mesh);
  const sleeve = reading.bones.map((_, i) => { for (let at = i, n = 0; at >= 0 && n <= reading.bones.length; at = reading.bones[at].parent, n++) { const slot = reading.bones[at].slot; if (slot) return at !== i && (slot === 'shoulderLeft' || slot === 'shoulderRight'); } return false; });
  const owner = (v: number) => { let best = -1, weight = 0; for (let k = 0; k < 4; k++) { const w = skinWeight.getComponent(v, k); if (w > weight) { weight = w; best = skinIndex.getComponent(v, k); } } return best; };
  // A material that mostly swings is not her body (the solver's own rule leaves it out); but a model drawn with one material has her body in there
  // too: from such a one, the vertices of the bones no other material shows.
  const shown = new Map<number, number>(), parts = byMaterial(mesh).map(({ vertices }) => {
    const mine = [...vertices].filter(v => { const best = owner(v); return best >= 0 && !sleeve[best]; }), swings = mine.filter(v => swinging.has(owner(v))).length >= mine.length * SWINGS;
    if (!swings) for (const v of mine) shown.set(owner(v), (shown.get(owner(v)) ?? 0) + 1);
    return { mine, swings };
  });
  const pieces = parts.map(({ mine: all, swings }) => {
    const mine = swings ? all.filter(v => !swinging.has(owner(v)) && (shown.get(owner(v)) ?? 0) < SHOWN) : all;
    const geometry = new BufferGeometry(), places = new Float32Array(mine.length * 3), at = new Uint16Array(mine.length * 4), weights = new Float32Array(mine.length * 4);
    mine.forEach((v, i) => { for (let k = 0; k < 3; k++) places[i * 3 + k] = position.getComponent(v, k); for (let k = 0; k < 4; k++) { at[i * 4 + k] = skinIndex.getComponent(v, k); weights[i * 4 + k] = skinWeight.getComponent(v, k); } });
    geometry.setAttribute('position', new BufferAttribute(places, 3)); geometry.setAttribute('skinIndex', new BufferAttribute(at, 4)); geometry.setAttribute('skinWeight', new BufferAttribute(weights, 4));
    const piece = new SkinnedMesh(geometry);
    piece.matrixAutoUpdate = false; piece.matrixWorld.copy(mesh.matrixWorld);
    piece.bind(mesh.skeleton, mesh.bindMatrix);
    piece.matrixWorld.copy(mesh.matrixWorld);
    return piece;
  });
  return { meshes: pieces, dispose: () => pieces.forEach(piece => piece.geometry.dispose()) };
}
