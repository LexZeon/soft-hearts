/**
 * A synthetic body for the soft layer's part finders (src/stage/deform/parts/, tests/deform-parts.test.ts): nothing from a real model.
 * One spec (bones, points, triangles, materials, morphs) built two ways: as an MMD mesh (one mesh, one skeleton, absolute morphs) and
 * as a VRM-shaped model (a mesh per material, each with its own bone order and bind matrix, one shifted by its node, the whole thing
 * in a scaled root). The finders must give the same answer on both. Sizes follow the toy humanoid of model-fixtures (eye line 17.95).
 */
import { Bone, BufferGeometry, Float32BufferAttribute, Group, MeshBasicMaterial, Skeleton, SkinnedMesh, Uint16BufferAttribute } from 'three';
import { standardBoneOfName } from '../../shared/foundation/universal-skeleton';
import { buildPartSource, partSourceFromMmd } from '../../src/stage/deform/parts/source';
import type { PartSource, Xyz } from '../../src/stage/deform/parts/types';

export interface SynthBone { name: string; parent: number; pos: Xyz; physics?: boolean }
export interface Synth {
  bones: SynthBone[];
  materials: string[];
  /** Per point. */
  pos: number[]; bone: number[]; weight: number[]; material: number[];
  /** Triangles by point index, and the point→local index is the point index itself. */
  tris: number[];
  morphs: Map<string, Map<number, Xyz>>;
}

export class Builder {
  readonly s: Synth = { bones: [], materials: [], pos: [], bone: [], weight: [], material: [], tris: [], morphs: new Map() };
  bone(name: string, parent: number, x: number, y: number, z = 0, physics = false): number { this.s.bones.push({ name, parent, pos: [x, y, z], physics }); return this.s.bones.length - 1; }
  find(name: string): number { return this.s.bones.findIndex(b => b.name === name); }
  private material(name: string): number { let at = this.s.materials.indexOf(name); if (at < 0) { at = this.s.materials.length; this.s.materials.push(name); } return at; }
  /** One point with up to four (bone, weight) pairs. */
  point(material: string, x: number, y: number, z: number, skin: readonly (readonly [number, number])[]): number {
    const s = this.s, id = s.pos.length / 3, m = this.material(material);
    s.pos.push(x, y, z); s.material.push(m);
    const total = skin.reduce((n, [, w]) => n + w, 0) || 1;
    for (let k = 0; k < 4; k++) { s.bone.push(skin[k]?.[0] ?? 0); s.weight.push(skin[k] ? skin[k][1] / total : 0); }
    return id;
  }
  /** A (nu+1) x (nv+1) grid of points; the seam rows/columns are duplicated points (as real models have them). Returns the first point and the row length. */
  grid(material: string, nu: number, nv: number, at: (u: number, v: number) => Xyz, skin: (x: number, y: number, z: number, u: number, v: number) => readonly (readonly [number, number])[], flip = false): { first: number; row: number } {
    const first = this.s.pos.length / 3, row = nu + 1;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const [x, y, z] = at(i / nu, j / nv); this.point(material, x, y, z, skin(x, y, z, i / nu, j / nv)); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = first + j * row + i, b = a + 1, c = a + row, d = c + 1;
      this.s.tris.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
    }
    return { first, row };
  }
  morph(name: string, offsets: Map<number, Xyz>): void { this.s.morphs.set(name, offsets); }
  /** Points of `material` for which `pick` is true, as a morph that moves each by `by(x,y,z)`. */
  moveMorph(name: string, material: string, pick: (x: number, y: number, z: number) => boolean, by: (x: number, y: number, z: number) => Xyz): void {
    const offsets = new Map<number, Xyz>(), s = this.s, m = s.materials.indexOf(material);
    for (let i = 0; i < s.pos.length / 3; i++) if (s.material[i] === m && pick(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2])) offsets.set(i, by(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]));
    this.morph(name, offsets);
  }
}

const TAU = Math.PI * 2;
export interface BodyOptions {
  /** Leave out parts of the build (each test removes what it needs to). */
  noHeadBone?: boolean; noEyes?: boolean; noBlink?: boolean; noHighlight?: 'morph' | 'patch' | 'none' | 'one'; noArms?: boolean;
  /**
   * The eyes as many MMD models build them: a coarse iris (fewer points than its lights) on a small bone under the eye bone, and the lights
   * as materials of their own (目光: a dot; 目光2: a wide arc half the iris's size) on another bone under the eye bone. With them, lights
   * that are not the eye's: one on each cheek and one on the nose (ハイライト), and, with 'layered-behind', the eye's own lights put deep
   * in the head instead (a spare set a model hides there). No shape hides the highlights.
   */
  eyeRig?: 'layered' | 'layered-behind';
  /**
   * With eyeRig: things at the eye that are not the eye. A lens's glint and a tear's shine (materials named as highlights, over the iris,
   * on the head bone), and lashes on the small bone under the eye bone that carries the iris.
   */
  overEye?: boolean;
  /** The face skin carried by a physics bone (a face too broken up to find). */
  faceOnPhysics?: boolean;
  skirt?: 'named' | 'unnamed' | 'physics' | 'none';
  /** A second layer of the cheek region at the same positions (blush), its own points. */
  blush?: boolean;
  /** Sleeve: a loose tube over the left arm, not joined to the body behind it. */
  sleeve?: boolean;
  /** Ankles with shoes, a shoe's shaft on the shin's bone, and a coat's hem hanging over it (its own layer, down to the shoe). */
  feet?: boolean;
  /** A shirt close over the belly and chest, not joined to the skin under it. */
  shirt?: boolean;
  /** Two layers over the cheeks whose bones are not (only) the head's: one half on a physics bone, one mostly on the neck. */
  locks?: boolean;
}

/** The toy humanoid. Head width 2.2 (eye spacing 0.9), head bone at 17.3, neck 15.8, eyes at (±0.45, 17.95). */
export function synthBody(o: BodyOptions = {}): Synth {
  const b = new Builder();
  const root = b.bone('全ての親', -1, 0, 0), center = b.bone('センター', root, 0, 9.2), lower = b.bone('下半身', center, 0, 11.5);
  const upper = b.bone('上半身', center, 0, 11.8), upper2 = b.bone('上半身2', upper, 0, 13.8), neck = b.bone('首', upper2, 0, 15.8);
  const head = o.noHeadBone ? -1 : b.bone('頭', neck, 0, 17.3);
  const headParent = head < 0 ? neck : head;
  const eyeL = o.noEyes ? -1 : b.bone('左目', headParent, 0.45, 17.95, 0.1), eyeR = o.noEyes ? -1 : b.bone('右目', headParent, -0.45, 17.95, 0.1);
  const hairBack = b.bone('後髪1', headParent, 0, 18.4, -1.0, true), hairSide = b.bone('右横髪1', headParent, -1.05, 18.0, 0.0, true);
  const shoulderL = b.bone('左肩', upper2, 0.27, 15.77), shoulderR = b.bone('右肩', upper2, -0.27, 15.77);
  const armL = b.bone('左腕', shoulderL, 1.33, 15.36), armR = b.bone('右腕', shoulderR, -1.33, 15.36);
  const elbowL = b.bone('左ひじ', armL, 3.9, 15.36), elbowR = b.bone('右ひじ', armR, -3.9, 15.36);
  const legL = b.bone('左足', lower, 0.88, 10.48), legR = b.bone('右足', lower, -0.88, 10.48);
  const kneeL = b.bone('左ひざ', legL, 0.88, 5.77), kneeR = b.bone('右ひざ', legR, -0.88, 5.77);
  const skirtBone = b.bone('スカート1', lower, 0, 11.0, 0, o.skirt === 'physics');
  const faceBone = o.faceOnPhysics ? hairBack : headParent;

  // Head: an ellipsoid (front = +z); weights fade from the head bone to the neck below 16.9. The seam (u = 0 and 1) is duplicated.
  const HC: Xyz = [0, 17.95, 0], H: Xyz = [1.1, 1.4, 1.15];
  const ell = (u: number, v: number, k = 1): Xyz => [HC[0] + k * H[0] * Math.sin(Math.PI * v) * Math.sin(TAU * u), HC[1] + k * H[1] * Math.cos(Math.PI * v), HC[2] + k * H[2] * Math.sin(Math.PI * v) * Math.cos(TAU * u)];
  const headSkin = (_x: number, y: number) => { const w = Math.min(1, Math.max(0, (y - 16.2) / 0.7)); return w >= 1 ? [[faceBone, 1]] as const : [[faceBone, w], [neck, 1 - w]] as const; };
  b.grid('Face_SKIN', 96, 64, (u, v) => ell(u, v), headSkin);
  // Ears: little discs on the sides, on the head bone.
  for (const side of [1, -1]) b.grid('Ear_SKIN', 6, 6, (u, v) => [side * 1.1, 17.9 + (v - 0.5) * 0.5, -0.2 + (u - 0.5) * 0.5], () => [[headParent, 1]], side < 0);
  // A second layer over the cheeks at the same places (blush), its own points, its own material.
  if (o.blush) b.grid('Blush', 6, 8, (u, v) => ell((5 + 6 * u) / 96, (40 + 8 * v) / 64), () => [[faceBone, 1]]);
  if (o.locks) {
    b.grid('Lock_A', 6, 8, (u, v) => ell(1 - (11 - 6 * u) / 96, (40 + 8 * v) / 64, 1.015), () => [[headParent, 0.6], [hairSide, 0.4]], true);
    b.grid('Lock_B', 6, 8, (u, v) => ell((5 + 6 * u) / 96, (40 + 8 * v) / 64, 1.015), () => [[headParent, 0.4], [neck, 0.6]]);
  }
  // Eyes: iris discs behind the skin, highlight patches in front of them (a small piece of their own).
  if (!o.noEyes && o.eyeRig) for (const side of [1, -1]) {
    const ex = side * 0.45, ez = 0.98, eye = side > 0 ? eyeL : eyeR, name = side > 0 ? '左' : '右', deep = o.eyeRig === 'layered-behind' ? -0.6 : 0;
    const layer = b.bone(`${name}目前`, eye, ex, 17.95, 0.5), light = b.bone(`${name}目光`, eye, ex, 17.95, 0.5);
    b.grid('目', 4, 4, (u, v) => [ex + (u - 0.5) * 0.4, 17.95 + (v - 0.5) * 0.4, ez], () => [[layer, 1]], side < 0);                                    // 25 points
    b.grid('目光', 3, 3, (u, v) => [ex + side * 0.08 + (u - 0.5) * 0.1, 18.02 + (v - 0.5) * 0.1, ez + 0.01 + deep], () => [[layer, 1]], side < 0);      // 16: more than a quarter of the iris's
    b.grid('目光2', 4, 2, (u, v) => [ex + (u - 0.5) * 0.3, 18.09 + (v - 0.5) * 0.06, ez + 0.012 + deep], () => [[light, 1]], side < 0);                 // an arc, more than 0.4 of the iris across
    b.grid('頬ハイライト', 3, 3, (u, v) => [ex + (u - 0.5) * 0.1, 17.4 + (v - 0.5) * 0.1, 1.12], () => [[headParent, 1]], side < 0);                    // a cheek's light: under the eye, not over it
    if (side > 0) b.grid('鼻ハイライト', 3, 3, (u, v) => [(u - 0.5) * 0.1, 17.6 + (v - 0.5) * 0.1, 1.16], () => [[headParent, 1]]);                       // the nose's, on the middle
    if (o.overEye) {
      b.grid('GlassHighlight', 3, 3, (u, v) => [ex + side * 0.02 + (u - 0.5) * 0.1, 17.98 + (v - 0.5) * 0.1, ez + 0.06], () => [[headParent, 1]], side < 0); // a lens's glint, right in front of the iris
      b.grid('涙ハイライト', 3, 3, (u, v) => [ex - side * 0.1 + (u - 0.5) * 0.08, 17.84 + (v - 0.5) * 0.08, ez + 0.02], () => [[headParent, 1]], side < 0);   // a tear's shine, on the iris's lower edge
      b.grid('睫毛', 6, 1, (u, v) => [ex + (u - 0.5) * 0.5, 18.2 + v * 0.04, ez + 0.02], () => [[layer, 1]], side < 0);                                    // lashes hung on the eye's own small bone
    }
  }
  if (!o.noEyes && !o.eyeRig) for (const side of [1, -1]) {
    const ex = side * 0.45, ez = 0.98;
    b.grid('EyeIris_EYE', 8, 8, (u, v) => [ex + (u - 0.5) * 0.4, 17.95 + (v - 0.5) * 0.4, ez], () => [[side > 0 ? eyeL : eyeR, 1]], side < 0);
    if (o.noHighlight !== 'none' && !(o.noHighlight === 'one' && side < 0)) b.grid('EyeIris_EYE', 3, 3, (u, v) => [ex + side * 0.08 + (u - 0.5) * 0.1, 18.02 + (v - 0.5) * 0.1, ez + 0.01], () => [[side > 0 ? eyeL : eyeR, 1]], side < 0);
  }
  // Hair: a shell over the top and back (on the head bone, physics bones for the back strand and the right lock), a static bang
  // in front, a static lock on the left.
  b.grid('Hair_HAIR', 64, 20, (u, v) => ell(u, 0.05 + 0.4 * v, 1.05), () => [[headParent, 1]]);
  b.grid('Hair_HAIR', 8, 20, (u, v) => [-0.5 + u * 1.0, 19.1 - v * 3.0, -1.05], (_x, _y, _z, _u, v) => [[hairBack, Math.min(1, v * 1.3)], [headParent, 1 - Math.min(1, v * 1.3)]]);
  b.grid('Hair_HAIR', 8, 20, (u, v) => [-1.12, 18.6 - v * 1.7, -0.3 + u * 0.8], (_x, _y, _z, _u, v) => [[hairSide, Math.min(1, v * 1.3)], [headParent, 1 - Math.min(1, v * 1.3)]]);
  b.grid('Hair_HAIR', 14, 6, (u, v) => [-0.7 + u * 1.4, 19.0 - v * 0.7, 1.0 - 0.15 * (u - 0.5) ** 2], () => [[headParent, 1]]);
  b.grid('Hair_HAIR', 6, 16, (u, v) => [1.12, 18.6 - v * 1.7, -0.3 + u * 0.8], () => [[headParent, 1]]);
  // Neck, torso, belly: tubes.
  const tube = (material: string, y0: number, y1: number, rx: number, rz: number, ny: number, skin: (y: number) => readonly (readonly [number, number])[], cx = 0) =>
    b.grid(material, 32, ny, (u, v) => [cx + rx * Math.sin(TAU * u), y0 + (y1 - y0) * v, rz * Math.cos(TAU * u)], (_x, y) => skin(y));
  const mix = (a: number, c: number, y: number, y0: number, y1: number) => { const t = Math.min(1, Math.max(0, (y - y0) / (y1 - y0))); return [[c, t], [a, 1 - t]] as const; };
  tube('Body_SKIN', 15.8, 16.8, 0.3, 0.12, 8, y => (head >= 0 ? mix(neck, headParent, y, 16.2, 16.9) : [[neck, 1]] as const));
  tube('Body_SKIN', 11.4, 15.8, 0.85, 0.55, 40, y => y > 15.2 ? mix(upper2, neck, y, 15.2, 15.8) : y > 13.2 ? mix(upper, upper2, y, 12.2, 13.8) : mix(lower, upper, y, 11.5, 12.4));
  tube('Body_SKIN', 8.5, 11.4, 0.85, 0.55, 12, y => mix(lower, upper, y, 11.0, 11.6));
  // Shoulders and arms: a tube along x from the neck out to the wrist, on the shoulder, the arm and the elbow bones.
  if (!o.noArms) for (const side of [1, -1]) {
    const sh = side > 0 ? shoulderL : shoulderR, ar = side > 0 ? armL : armR, el = side > 0 ? elbowL : elbowR;
    b.grid('Body_SKIN', 20, 36, (u, v) => [side * (0.4 + v * 6.0), 15.4 + 0.3 * Math.sin(TAU * u), 0.3 * Math.cos(TAU * u)], (x) => {
      const a = Math.abs(x);
      if (a < 1.33) return mix(sh, ar, a, 0.8, 1.5);
      if (a < 3.9) return mix(ar, el, a, 3.3, 4.5);
      return [[el, 1]] as const;
    }, side < 0);
  }
  // Legs and an optional skirt.
  for (const side of [1, -1]) tube('Body_SKIN', 1.3, 10.5, 0.5, 0.5, 20, y => (y > 9.5 ? mix(side > 0 ? legL : legR, lower, y, 9.5, 10.5) : [[side > 0 ? kneeL : kneeR, 1]] as const), side * 0.88);
  if (o.skirt && o.skirt !== 'none') {
    const name = o.skirt === 'unnamed' ? 'Bottoms_01_CLOTH' : 'Skirt_CLOTH';
    b.grid(name, 40, 16, (u, v) => [(1.0 + 1.6 * v) * Math.sin(TAU * u), 11.2 - 4.2 * v, (0.8 + 1.6 * v) * Math.cos(TAU * u)], () => [[o.skirt === 'physics' ? skirtBone : lower, 1]]);
  }
  // A sleeve over the left arm: its own tube, bigger, not joined to the arm.
  if (o.sleeve) b.grid('Sleeve_CLOTH', 20, 16, (u, v) => [2.0 + 3.0 * v, 15.4 + 0.5 * Math.sin(TAU * u), 0.5 * Math.cos(TAU * u)], () => [[armL, 1]]);

  if (o.shirt) tube('Shirt_CLOTH', 12.6, 15.2, 0.88, 0.58, 24, y => mix(upper, upper2, y, 12.2, 13.8));
  if (o.feet) for (const side of [1, -1]) {
    const knee = side > 0 ? kneeL : kneeR, ankle = b.bone(side > 0 ? '左足首' : '右足首', knee, side * 0.88, 1.3), toe = b.bone(side > 0 ? '左つま先' : '右つま先', ankle, side * 0.88, 0.2, 0.7);
    tube('Body_SKIN', 0.1, 1.3, 0.5, 0.5, 6, y => mix(ankle, knee, y, 0.9, 1.3), side * 0.88);
    b.grid('Shoe_CLOTH', 12, 8, (u, v) => [side * 0.88 + (u - 0.5) * 0.9, 0.02, -0.4 + 1.6 * v], (_x, _y, z) => [[z > 0.5 ? toe : ankle, 1]]);
    b.grid('Shoe_CLOTH', 16, 6, (u, v) => [side * 0.88 + 0.56 * Math.sin(TAU * u), 0.1 + 1.0 * v, 0.56 * Math.cos(TAU * u)], () => [[knee, 1]]); // the shaft, all on the shin
    b.grid('Coat_CLOTH', 10, 24, (u, v) => [side * 0.88 + (u - 0.5) * 1.2, 5.5 - 4.6 * v, 0.75], () => [[knee, 1]]); // a hem on the shin's bone, over the foot
  }

  // Shapes: the lids (blink), brows, mouth (あ), and the highlights' hide shape.
  if (!o.noBlink) b.moveMorph('まばたき', 'Face_SKIN', (x, y, z) => z > 0.5 && Math.hypot(Math.abs(x) - 0.45, y - 17.95) < 0.3, () => [0, -0.12, 0]);
  b.moveMorph('上', 'Face_SKIN', (x, y, z) => z > 0.3 && y > 18.4 && y < 18.8 && Math.abs(x) > 0.2 && Math.abs(x) < 0.8, () => [0, 0.1, 0]);
  b.moveMorph('あ', 'Face_SKIN', (x, y, z) => z > 0.5 && Math.hypot(x, y - 17.1) < 0.35, () => [0, -0.2, 0.05]);
  if (!o.noEyes && o.noHighlight === 'morph') {
    const offsets = new Map<number, Xyz>(), m = b.s.materials.indexOf('EyeIris_EYE');
    for (let i = 0; i < b.s.pos.length / 3; i++) if (b.s.material[i] === m && b.s.pos[i * 3 + 2] > 0.985) offsets.set(i, [0, 0, -0.05]);
    b.morph('HLなし', offsets);
  }
  return b.s;
}

/** Index and group the triangles by material, for a mesh's geometry. */
function geometryOf(s: Synth, points: readonly number[] | null, remapBone: (index: number) => number): { geometry: BufferGeometry; order: number[] } {
  const take = points ?? Array.from({ length: s.pos.length / 3 }, (_, i) => i);
  const local = new Map<number, number>(take.map((p, i) => [p, i]));
  const geometry = new BufferGeometry(), count = take.length;
  const pos = new Float32Array(count * 3), skinIndex = new Uint16Array(count * 4), skinWeight = new Float32Array(count * 4);
  take.forEach((p, i) => {
    for (let k = 0; k < 3; k++) pos[i * 3 + k] = s.pos[p * 3 + k];
    for (let k = 0; k < 4; k++) { skinIndex[i * 4 + k] = remapBone(s.bone[p * 4 + k]); skinWeight[i * 4 + k] = s.weight[p * 4 + k]; }
  });
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(skinWeight, 4));
  // Triangles by material (a triangle's material is its first point's), as groups.
  const byMaterial = new Map<number, number[]>();
  for (let t = 0; t < s.tris.length; t += 3) {
    const a = s.tris[t];
    if (!local.has(a)) continue;
    const list = byMaterial.get(s.material[a]) ?? []; list.push(local.get(a)!, local.get(s.tris[t + 1])!, local.get(s.tris[t + 2])!); byMaterial.set(s.material[a], list);
  }
  const index: number[] = [], used: number[] = [];
  for (const [material, list] of [...byMaterial].sort((x, y) => x[0] - y[0])) { geometry.addGroup(index.length, list.length, used.length); used.push(material); index.push(...list); }
  geometry.setIndex(index);
  return { geometry, order: used };
}
function addMorphs(s: Synth, geometry: BufferGeometry, points: readonly number[], relative: boolean): void {
  const targets: Float32BufferAttribute[] = [], base = geometry.getAttribute('position');
  for (const [name, offsets] of s.morphs) {
    const data = new Float32Array(points.length * 3);
    points.forEach((p, i) => {
      const o = offsets.get(p);
      for (let k = 0; k < 3; k++) data[i * 3 + k] = relative ? (o?.[k] ?? 0) : base.array[i * 3 + k] + (o?.[k] ?? 0);
    });
    const attribute = new Float32BufferAttribute(data, 3); attribute.name = name; targets.push(attribute);
  }
  geometry.morphAttributes.position = targets; geometry.morphTargetsRelative = relative;
}
function boneObjects(s: Synth): Bone[] {
  const bones = s.bones.map(bone => { const o = new Bone(); o.name = bone.name; return o; });
  s.bones.forEach((bone, i) => {
    const parent = bone.parent >= 0 ? s.bones[bone.parent].pos : [0, 0, 0];
    bones[i].position.set(bone.pos[0] - parent[0], bone.pos[1] - parent[1], bone.pos[2] - parent[2]);
    if (bone.parent >= 0) bones[bone.parent].add(bones[i]);
  });
  return bones;
}

/** As an MMD mesh: one mesh, one skeleton in the spec's order, absolute morphs, the rigid bodies of the physics bones in the metadata. */
export function asMmd(s: Synth): { source: PartSource; mesh: SkinnedMesh } {
  const bones = boneObjects(s), { geometry, order } = geometryOf(s, null, i => i);
  addMorphs(s, geometry, Array.from({ length: s.pos.length / 3 }, (_, i) => i), false);
  geometry.userData.MMD = { rigidBodies: s.bones.flatMap((bone, boneIndex) => (bone.physics ? [{ boneIndex, type: 1 }] : [])) };
  const mesh = new SkinnedMesh(geometry, order.map(m => { const material = new MeshBasicMaterial(); material.name = s.materials[m]; return material; }));
  bones.forEach((bone, i) => { if (s.bones[i].parent < 0) mesh.add(bone); });
  mesh.bind(new Skeleton(bones));
  mesh.updateMatrixWorld(true);
  mesh.updateMorphTargets();
  return { source: partSourceFromMmd(mesh), mesh };
}

/** As a VRM-shaped model: a mesh per material, each with its own bone order, relative morphs, one mesh moved by its node, a scaled root. */
export function asVrmLike(s: Synth, scale = 1 / 12.5): { source: PartSource; root: Group } {
  const scene = new Group(), bones = boneObjects(s);
  bones.forEach((bone, i) => { bone.position.multiplyScalar(scale); if (s.bones[i].parent < 0) scene.add(bone); });
  scene.updateMatrixWorld(true);
  const meshes: SkinnedMesh[] = [];
  s.materials.forEach((name, m) => {
    const points = Array.from({ length: s.pos.length / 3 }, (_, i) => i).filter(i => s.material[i] === m);
    const used = [...new Set(points.flatMap(p => [0, 1, 2, 3].filter(k => s.weight[p * 4 + k] > 0).map(k => s.bone[p * 4 + k])))].reverse(); // another bone order
    const at = new Map(used.map((boneIndex, i) => [boneIndex, i]));
    const { geometry } = geometryOf(s, points, boneIndex => at.get(boneIndex) ?? 0);
    const position = geometry.getAttribute('position'), shift = m === 3 ? 0.5 : 0; // one node is placed away from the origin, its points pulled back by the same
    for (let i = 0; i < position.count; i++) position.setXYZ(i, position.getX(i) * scale - shift, position.getY(i) * scale, position.getZ(i) * scale);
    addMorphs(s, geometry, points, true);
    const gp = geometry.morphAttributes.position as Float32BufferAttribute[];
    for (const target of gp) for (let i = 0; i < target.count; i++) target.setXYZ(i, target.getX(i) * scale, target.getY(i) * scale, target.getZ(i) * scale);
    const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial());
    mesh.material.name = name; mesh.name = `mesh-${name}`;
    mesh.position.set(shift, 0, 0);
    scene.add(mesh); mesh.updateMatrixWorld(true);
    mesh.bind(new Skeleton(used.map(i => bones[i])), mesh.matrixWorld);
    mesh.updateMorphTargets();
    meshes.push(mesh);
  });
  const facing = new Group(), root = new Group();
  facing.add(scene); root.add(facing); root.scale.setScalar(12.5); root.updateMatrixWorld(true);
  const physics = new Set(bones.filter((_, i) => s.bones[i].physics));
  const slots = new Map<string, Bone>();
  bones.forEach(bone => { const slot = standardBoneOfName(bone.name); if (slot && !slots.has(slot)) slots.set(slot, bone); });
  return { source: buildPartSource({ format: 'vrm', root, meshes, slot: slot => slots.get(slot), physics }), root };
}

/** A weight lookup by place and material (rounded position in the source's own units): the two builds number their points differently. */
export function weightsByPlace(source: PartSource, weights: readonly (Float32Array | null)[], unit = 1): Map<string, number> {
  const out = new Map<string, number>();
  source.meshes.forEach((mesh, m) => {
    const names = new Map<number, string>();
    for (const material of mesh.materials) for (const v of material.vertices) names.set(v, material.name);
    for (let v = 0; v < mesh.rest.length / 3; v++) {
      const key = `${names.get(v)}@${[0, 1, 2].map(k => Math.round(mesh.rest[v * 3 + k] * unit * 1000)).join(',')}`;
      const w = weights[m]?.[v] ?? 0;
      out.set(key, Math.max(out.get(key) ?? 0, Math.round(w * 1000) / 1000));
    }
  });
  return out;
}
