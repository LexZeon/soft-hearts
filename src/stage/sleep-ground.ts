/**
 * The floor she sleeps on (I-308 sample, round 6, docs/claude/2026-12-24-sleepy-way.md). There is none on the desktop: nothing is drawn under her,
 * so she and her pillow looked cut out of paper, and what hangs from her went on through where the floor would be. Two things, both read from the
 * same few capsules of her own body as they lie this frame, on any model:
 *
 *  - `FloorShadow`: the soft dark where she, her pillow, her desk touch the floor or are near it. One flat sheet; the darkness of a point is worked
 *    out in the shader from the capsules (nearer and lower: darker), so it goes with her step by step and has no edge.
 *  - `SettledCloth`: skirts, coat tails and gowns are stiff rings of cloth on most models, whose bones follow a thigh at best: lying down they stood
 *    out like a box. Past the frame's own pose, cloth of her hips and legs that stands clear of them sinks onto them, and nothing of her goes through
 *    the floor. A cape that hung over her arm falls onto her once the arm is no longer there. A stage of the materials' own hook (deform/material-hook.ts), after everything else that moves her skin; values only change after it
 *    is on, so it is put on early and costs no hitch; off puts the materials back exactly.
 *
 * Neither touches the model's bones, geometry or files, and neither exists while the switch of her night's own poses is off.
 */
import { cutOut, drawnPoints, readCutOuts, wornAs, type RoundLegs } from './sleep-cut-out';
import { propMaterial } from './sleep-props';
import { ClothMap, clothDeclared, clothPlace, type ClothPart } from './sleep-cloth-map';
import { joinFeet } from './sleep-hem-feet';
import { BufferAttribute, Matrix4, Mesh, PlaneGeometry, ShaderMaterial, Vector3, Vector4, type Bone, type Material, type Object3D, type SkinnedMesh, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import type { ProxySegment } from '../../shared/actions';
import { fitted } from './deform/attribute-room';
import { giveUniforms } from './deform/layer-uniforms';
import { addMaterialStage, removeMaterialStage, STAGE_ORDER, type MaterialStage } from './deform/material-hook';
import { softModelOf } from './deform/models';
import { partSourceFromLoaded, partSourceFromMmd } from './deform/parts/source';
import { carriedOf, layCarried } from './sleep-carried';
import { clothOf } from './sleep-cloth';
import { ArmsOnSkirt, ON_SKIRT, standsWide } from './sleepy-arms';
import { skirtOf } from './sleepy-body';
import { laidAsOver } from './sleep-under-layer';
import { ClothTop, TOP } from './sleep-cloth-top';
import { feetOnFloor } from './sleep-feet';
import { GROUND } from './sleep-ground-numbers';
import { SleepersHair } from './sleep-hair';
import { layClothOf } from './vrm-spring/hair-rest';
import type { SleepRig } from './sleep-postures';
import { injectUnderside } from './sleep-shade';
import type { Block } from './sleep-styles';

export { GROUND };
const MOST = 26;
export interface Limb { a: Vector3; b: Vector3; r: number }
const at = new Vector3();

/** Her capsules as she is posed this frame, in the space of `to`. */
export function posedLimbs(rig: SleepRig, to: Object3D, only?: (segment: ProxySegment) => boolean): Limb[] {
  to.updateWorldMatrix(true, false);
  const put = (bone: number, p: Vector3) => to.worldToLocal(at.copy(p).sub(rig.bones[bone].rest).applyMatrix4(rig.bones[bone].bone.matrixWorld).clone());
  return rig.capsules.filter(c => !only || only(c.segment)).map(c => ({ a: put(c.bone, c.a), b: put(c.bone, c.b), r: c.radius }));
}
/** A pillow or a desk as limbs: along its width; a desk: its four feet, and its top, high up. */
export function blockLimbs(block: Block, desk: boolean): Limb[] {
  const x = new Vector3(Math.cos(block.yaw), 0, -Math.sin(block.yaw)), z = new Vector3(Math.sin(block.yaw), 0, Math.cos(block.yaw)), p = (u: number, v: number, y: number) => block.center.clone().addScaledVector(x, u * block.width / 2).addScaledVector(z, v * block.depth / 2).add(new Vector3(0, y, 0));
  if (!desk) { const r = block.depth * 0.42, in_ = Math.max(0, 1 - block.depth * 0.8 / block.width); return [{ a: p(-in_, 0, r), b: p(in_, 0, r), r }]; }
  const foot = Math.min(block.width, block.depth) * 0.07;
  return [...[-1, 1].flatMap(u => [-1, 1].map(v => ({ a: p(u * 0.9, v * 0.9, foot), b: p(u * 0.9, v * 0.9, foot), r: foot }))), { a: p(-0.6, 0, block.height), b: p(0.6, 0, block.height), r: block.depth * 0.5 }];
}

/** How dark the floor is at (x, z), 0..1 (the shader's own sum; tests read this one). */
export function darkAt(limbs: readonly Limb[], floor: number, x: number, z: number): number {
  let light = 1;
  for (const { a, b, r } of limbs) {
    const dx = b.x - a.x, dz = b.z - a.z, l = dx * dx + dz * dz, t = l > 1e-9 ? Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / l)) : a.y < b.y ? 0 : 1;
    const h = Math.max(0, a.y + (b.y - a.y) * t - r - floor), d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t), reach = r * GROUND.spread + h * GROUND.rise;
    light *= 1 - 0.8 * Math.exp(-(d * d) / (reach * reach)) / (1 + GROUND.fade * h / r) ** 2;
  }
  return (1 - light) * GROUND.dark;
}

export class FloorShadow {
  private readonly uniforms = { limbA: { value: Array.from({ length: MOST }, () => new Vector4()) }, limbB: { value: Array.from({ length: MOST }, () => new Vector4()) }, count: { value: 0 }, floorY: { value: 0 }, shown: { value: 0 } };
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  constructor() {
    const material = new ShaderMaterial({ transparent: true, depthWrite: false, uniforms: this.uniforms,
      vertexShader: 'varying vec3 vAt; void main() { vAt = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vAt; uniform vec4 limbA[${MOST}]; uniform vec4 limbB[${MOST}]; uniform int count; uniform float floorY; uniform float shown;
void main() {
  float light = 1.0;
  for (int i = 0; i < ${MOST}; i++) {
    if (i >= count) break;
    vec4 a = limbA[i], b = limbB[i]; vec2 d = b.xz - a.xz; float l = dot(d, d);
    float t = l > 1e-9 ? clamp(dot(vAt.xz - a.xz, d) / l, 0.0, 1.0) : (a.y < b.y ? 0.0 : 1.0);
    float h = max(0.0, mix(a.y, b.y, t) - a.w - floorY), reach = a.w * ${GROUND.spread.toFixed(3)} + h * ${GROUND.rise.toFixed(3)}, fall = 1.0 + ${GROUND.fade.toFixed(3)} * h / a.w;
    vec2 off = vAt.xz - a.xz - d * t;
    light *= 1.0 - 0.8 * b.w * exp(-dot(off, off) / (reach * reach)) / (fall * fall);
  }
  gl_FragColor = vec4(0.07, 0.08, 0.14, (1.0 - light) * ${GROUND.dark.toFixed(3)} * shown);
}` });
    this.mesh = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), material);
    this.mesh.name = 'sleep-shadow'; this.mesh.renderOrder = -10; this.mesh.frustumCulled = false; this.mesh.visible = false;
  }
  /** `limbs` in the parent's space, each with how much it shows (a pillow still fading in). */
  frame(limbs: readonly (Limb & { shown?: number })[], floor: number, shown: number): void {
    const u = this.uniforms, n = Math.min(MOST, limbs.length);
    this.mesh.visible = shown > 0.002 && n > 0;
    if (!this.mesh.visible) return;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const { a, b, r, shown: own = 1 } = limbs[i], reach = 2.4 * (r * GROUND.spread + Math.max(0, Math.min(a.y, b.y) - r - floor) * GROUND.rise);
      u.limbA.value[i].set(a.x, a.y, a.z, r); u.limbB.value[i].set(b.x, b.y, b.z, own);
      if (own > 0.01 && Math.min(a.y, b.y) - r - floor < r * 6) { x0 = Math.min(x0, a.x - reach, b.x - reach); x1 = Math.max(x1, a.x + reach, b.x + reach); z0 = Math.min(z0, a.z - reach, b.z - reach); z1 = Math.max(z1, a.z + reach, b.z + reach); }
    }
    if (!(x1 > x0)) { this.mesh.visible = false; return; }
    u.count.value = n; u.floorY.value = floor; u.shown.value = shown;
    const p = this.mesh.geometry.getAttribute('position') as BufferAttribute; // the sheet's own corners, in the parent's space
    for (let i = 0; i < 4; i++) p.setXYZ(i, i % 2 ? x1 : x0, floor, i < 2 ? z0 : z1);
    p.needsUpdate = true;
  }
  dispose(): void { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

/** A boot, a sock: on her shins and feet only. It is no cloth that hangs, and not drawn in under one either: lying down her coat slides up it. */
const BOOT = -2;
/** A leg is measured in this many places along it and round it. */
const BINS = { along: 8, round: 12 } as const;
const LEGS: readonly ProxySegment[] = ['pelvis', 'thighLeft', 'shinLeft', 'thighRight', 'shinRight'], UPPER: readonly ProxySegment[] = ['chest', 'abdomen', 'pelvis', 'upperArmLeft', 'upperArmRight'], HEM = 'shHemOff';
const MARK = '/* soft-hearts settled cloth v10 */', COMMON = '#include <common>', PROJECT = '#include <project_vertex>';
const SETTLE = `
int shPlace = (/* place */) * 2; vec4 ${HEM} = shLie.y > 0.0 || shLie.w > 0.0 ? shOfPoint(shPlace) : vec4(0.0);
float shDeep = ${HEM}.y < -1.2 ? ${GROUND.under.toFixed(3)} : max(0.0, ${HEM}.y);
if (shLie.y > 0.0 || shLie.w > 0.0) {
  vec3 shAt = (modelMatrix * vec4(transformed, 1.0)).xyz, shWas = shAt;
  float shLow = max(0.0, -${HEM}.w) * shLie.y; // what hangs below her knees as she stands lies with her shins: under her thighs as she kneels it stood round both like a wall
  if (${HEM}.y != 0.0 || ${HEM}.w > 0.0 || ${HEM}.x > 0.0) {
    float shNear = 1e9, shR = 0.0, shAlong = 0.0, shAll = 1e-6; vec3 shBone = shAt, shHug = vec3(0.0), shMid = vec3(0.0); float shBends = 0.0; int shOn = 0;
    for (int i = 0; i < 5; i++) {
      vec4 a = shLegA[i]; if (a.w <= 0.0) continue;
      vec3 d = shLegB[i].xyz - a.xyz; float t = clamp(dot(shAt - a.xyz, d) / max(1e-9, dot(d, d)), 0.0, 1.0); vec3 q = a.xyz + d * t; float o = distance(shAt, q) / a.w; if (i == 0 || i == 1 || i == 3) o += 6.0 * shLow;
      if (o < shNear) { shNear = o; shBone = q; shR = a.w * min(shLegB[i].w, ${GROUND.round.toFixed(3)}); shOn = i; shAlong = i == 0 ? 0.0 : i == 1 || i == 3 ? smoothstep(0.2, 0.55, t) : 1.0; }
      if (i > 0) { int k = i > 2 ? 3 : 1; float w = 1.0 / (1.0 + o * o * o * o), e = smoothstep(0.02, 0.7, 1.0 - dot(normalize(shLegB[k].xyz - shLegA[k].xyz), normalize(shLegB[k + 1].xyz - shLegA[k + 1].xyz))); shAll += w; shMid += w * q; shBends += w * e; // toward each of her legs, more to the nearer: past the middle between them nothing jumps from one to the other
        shHug += w * (q - shAt) * max(0.0, 1.0 - min(shLegB[i].w, ${GROUND.round.toFixed(3)}) / max(o, 1e-3)) * (i == k ? smoothstep(0.1, 0.6, t) : 1.0) * e; }
    }
    if (shOn > 0) { int k = shOn > 2 ? 3 : 1; shDeep = max(shDeep, ${HEM}.w * smoothstep(0.0, 0.03, 1.0 - dot(normalize(shLegB[k].xyz - shLegA[k].xyz), normalize(shLegB[k + 1].xyz - shLegA[k + 1].xyz)))); }
    if (${HEM}.y > 0.0) shAt = mix(shAt, shBone, ${GROUND.tuck.toFixed(3)} * ${HEM}.y * shLie.w);
    if (${HEM}.y <= 0.0) shAt += shHug / shAll * ${GROUND.hug.toFixed(3)} * ${HEM}.x * shLie.y; // a long skirt was cut to hang from her waist: over bent knees it stood before her like a shell
    if (${HEM}.y < 0.0 && shOn > 0) { vec3 d = shAt - shBone; float l = length(d); if (l > 1e-6) shAt += d / l * max(0.0, shR - l) * shAlong * shLie.y; } // cloth goes round a knee, not through it; at her hip it stays: there it goes on under or over what she wears above, and pushed out it tore a sweater's hem off the rest of it
    /* lit */
  }
  float shOver = abs(${HEM}.z); // its sign: which arm
  if (shOver > 0.0) shAt = mix(shAt, ((${HEM}.z > 0.0 ? shArm[0] : shArm[1]) * vec4(shOfPoint(shPlace + 1).xyz, 1.0)).xyz, shOver * max(shLie.y, shLie.w)); // as she walks off too: her sleeve came through it
  float shStood = shOver > 0.0 ? shAt.y : shWas.y;
  if (max(${HEM}.x, shOver) > 0.0) {
    float shTop = shLie.x;
    for (int i = 0; i < 5; i++) {
      vec4 a = shOver > 0.0 ? shUpA[i] : shLegA[i], b = shOver > 0.0 ? shUpB[i] : shLegB[i]; if (a.w <= 0.0) continue;
      vec2 d = b.xz - a.xz; float l = dot(d, d), t = l > 1e-9 ? clamp(dot(shAt.xz - a.xz, d) / l, 0.0, 1.0) : (a.y > b.y ? 0.0 : 1.0);
      float o = distance(shAt.xz, a.xz + d * t) / (a.w * b.w);
      shTop = max(shTop, mix(a.y, b.y, t) + a.w * b.w * (1.0 - (o < 1.0 ? 0.6 * o * o : 1.2 * o - 0.6)) - (shOver <= 0.0 && (i == 0 || i == 1 || i == 3) ? shLow * a.w * 12.0 : 0.0));
    }
    shAt.y -= max(0.0, shAt.y - shTop) * (${GROUND.sag.toFixed(3)} * ${HEM}.x + ${GROUND.falls.toFixed(3)} * shOver);
  }
  float shUp = (shAt.y - shLie.x) / shLie.z;
  shAt.y = shLie.x + shLie.z * (shUp > 12.0 ? shUp : log(1.0 + exp(shUp)) + 0.02 * min(0.0, shUp)); // on the floor, one thing still over the other
  transformed += (inverse(modelMatrix) * vec4(shAt.x - shWas.x, mix(shStood, shAt.y, shLie.y) - shWas.y, shAt.z - shWas.z, 0.0)).xyz;
}
`;
const LIT = `
    #ifndef FLAT_SHADED
    if (${HEM}.y <= 0.0 && shOn > 0 && shAll > 1e-3) { vec3 o = shAt - shMid / shAll; float l = length(o); if (l > 1e-6) vNormal = normalize(mix(vNormal, (viewMatrix * vec4(o / l, 0.0)).xyz, ${GROUND.lit.toFixed(3)} * ${HEM}.x * shLie.y * shBends / shAll)); }
    #endif
`;
/** The same place on the screen, further off: at the very end, or a VRM's outline, placed after everything else, stayed where it was and was drawn over the skin it goes round. */
const BEHIND = `
#ifdef OUTLINE
if (${HEM}.w > 0.0) shDeep = max(shDeep, 1.0); // the line round her legs as far back as any of them: beside skin that is under cloth it was drawn over it in patches
#endif
shDeep -= 0.06 * smoothstep(0.0, 0.25, abs(${HEM}.z)) * (1.0 - shLie.y); // upright, a cape she has over her arm is drawn over the sleeve in it, the same way
if (shLie.w > 0.0 && shDeep != 0.0) { vec4 shHere = projectionMatrix * mvPosition, shFar = projectionMatrix * vec4(mvPosition.xyz * (1.0 + shLie.z * shBehind * shDeep * shLie.w / max(1e-6, -mvPosition.z)), 1.0); gl_Position.z += (shFar.z / shFar.w - shHere.z / shHere.w) * gl_Position.w; }
`;
/** The source change alone (tests read it); null: the shader lacks the places it needs. */
export function injectSettled(source: string, shared = false): string | null {
  const end = source.lastIndexOf('}'); if (source.includes(MARK)) return source;
  if (!source.includes(COMMON) || !source.includes(PROJECT)) return null;
  const settle = SETTLE.replace('/* place */', clothPlace(shared)).replace('/* lit */', () => /\bvNormal\b|<normal_vertex>/.test(source) ? LIT : '');
  return `${source.slice(0, end)}${BEHIND}${source.slice(end)}`.replace(COMMON, () => `${COMMON}\n${MARK}\n${clothDeclared(shared)} uniform vec4 shLie; uniform float shBehind; uniform vec4 shLegA[5]; uniform vec4 shLegB[5]; uniform vec4 shUpA[5]; uniform vec4 shUpB[5]; uniform mat4 shArm[2];`).replace(PROJECT, () => `${settle}${PROJECT}`);
}

/** How far down cloth goes round her, side by side, as she stands (points from her hips, y up). */
export class UnderCloth {
  private readonly low = new Float32Array(24).fill(Infinity);
  private readonly high = new Float32Array(24).fill(-Infinity);
  constructor(private readonly height: number) {}
  private at(p: Vector3): number { return Math.min(23, Math.floor((Math.atan2(p.x, p.z) / (2 * Math.PI) + 0.5) * 24)); }
  add(p: Vector3): void { const i = this.at(p); this.low[i] = Math.min(this.low[i], p.y); this.high[i] = Math.max(this.high[i], p.y); }
  /** 0..1: none at the edge itself, all of it a little above; none where a coat stands open. */
  share(p: Vector3): number {
    const i = this.at(p); let low = this.low[i], high = this.high[i];
    if (low === Infinity) { const a = (i + 1) % 24, b = (i + 23) % 24; low = Math.max(this.low[a], this.low[b]); high = Math.min(this.high[a], this.high[b]); }
    if (!(low < Infinity) || p.y > high) return 0;
    const t = Math.min(1, Math.max(0, (p.y - low) / (this.height * 0.025))); return t * t * (3 - 2 * t);
  }
}

/** What she wears in layers: how far out each reaches, side by side and height by height, as she stands. */
export class Layers {
  private readonly out = new Map<number, Map<number, number>>();
  constructor(private readonly height: number) {}
  private at(p: Vector3): number { return Math.min(23, Math.floor((Math.atan2(p.x, p.z) / (2 * Math.PI) + 0.5) * 24)) + 24 * (200 + Math.floor(p.y / (this.height * 0.025))); }
  add(p: Vector3, of: number): void { const cell = this.at(p), here = this.out.get(cell) ?? new Map<number, number>(); this.out.set(cell, here.set(of, Math.max(here.get(of) ?? 0, Math.hypot(p.x, p.z)))); }
  /** Those that lie inside another nearly everywhere. */
  inner(points: readonly { p: Vector3; of: number }[]): Set<number> {
    const count = new Map<number, [inside: number, all: number]>();
    for (const { p, of } of points) { const c = count.get(of) ?? [0, 0], r = Math.hypot(p.x, p.z); c[1]++; for (const [k, most] of this.out.get(this.at(p)) ?? []) if (k !== of && most > r + this.height * 0.001) { c[0]++; break; } count.set(of, c); }
    return new Set([...count].filter(([, [inside, all]]) => inside > all * GROUND.inner).map(([k]) => k));
  }
}

/** Which of its mesh's materials each vertex is drawn with. */
function materialOf(mesh: SkinnedMesh, vertices: number): Int32Array {
  const out = new Int32Array(vertices), { index, groups } = mesh.geometry;
  for (const g of groups) for (let i = g.start; i < Math.min(g.start + g.count, index ? index.count : vertices); i++) out[index ? index.getX(i) : i] = g.materialIndex ?? 0;
  return out;
}

export class SettledCloth {
  private readonly uniforms = { shLie: { value: new Vector4(0, 0, 1, 0) }, shBehind: { value: GROUND.behind / 0.0025 }, shLegA: { value: Array.from({ length: 5 }, () => new Vector4()) }, shLegB: { value: Array.from({ length: 5 }, () => new Vector4()) }, shUpA: { value: Array.from({ length: 5 }, () => new Vector4()) }, shUpB: { value: Array.from({ length: 5 }, () => new Vector4()) }, shArm: { value: [new Matrix4(), new Matrix4()] } };
  private readonly stages = new Map<Material, MaterialStage>();
  private readonly meshes: ClothPart[] = [];
  private readonly map: ClothMap;
  /** How thick each of her legs really is, in its capsule's radius, with the room cloth keeps over it. */
  private readonly thick = new Map<ProxySegment, number>();
  /** How high it lies on her legs just now, for a hand on it. */
  private readonly top: ClothTop;
  private live = true;

  constructor(private readonly rig: SleepRig) {
    const loaded = softModelOf(rig.mesh), source = loaded ? partSourceFromLoaded(loaded) : partSourceFromMmd(rig.mesh);
    // Which cloth: what hangs from her hips and legs and stands off them at rest.
    const bones = source.bones, upper = source.bone('upperBody'), hips = source.bone('lowerBody') >= 0 ? source.bone('lowerBody') : source.bone('center'), head = source.bone('head');
    const not = new Set([upper, source.bone('ankleLeft'), source.bone('ankleRight')].filter(b => b >= 0)); // nor her feet
    const other = bones.map((_, i) => { for (let b = i, n = 0; b >= 0 && n < 256; b = bones[b].parent, n++) if (not.has(b)) return true; return false; });
    const ankles = new Set([source.bone('ankleLeft'), source.bone('ankleRight')].filter(b => b >= 0)), ofFoot = bones.map((_, i) => { for (let b = i, n = 0; b >= 0 && n < 256; b = bones[b].parent, n++) if (ankles.has(b)) return true; return false; });
    const own = rig.slot.lowerBody >= 0 ? rig.slot.lowerBody : rig.slot.center, here = rig.bones[own].rest, arm = source.bone('armLeft');
    const tall = head >= 0 && hips >= 0 ? bones[head].rest[1] - bones[hips].rest[1] : 0, size = tall > 1e-6 ? (rig.bones[rig.slot.head].rest.y - here.y) / tall : 1;
    const turn = arm >= 0 && rig.slot.armLeft >= 0 && (bones[arm].rest[0] - (bones[hips]?.rest[0] ?? 0)) * (rig.bones[rig.slot.armLeft].rest.x - here.x) < 0 ? -1 : 1, legs = rig.capsules.filter(c => LEGS.includes(c.segment)), p = new Vector3(), ab = new Vector3();
    // What hangs over an upper arm and is not its sleeve: of her trunk, and at rest nearest that arm, some way down it.
    const arms = new Set([source.bone('armLeft'), source.bone('armRight'), source.bone('neck'), head].filter(b => b >= 0)), trunk = bones.map((_, i) => { for (let b = i, n = 0; b >= 0 && n < 256; b = bones[b].parent, n++) { if (arms.has(b)) return false; if (b === upper) return true; } return false; });
    const upperArms = rig.capsules.filter(c => UPPER.includes(c.segment)), drapes = source.meshes.map(part => new Float32Array(part.rest.length / 3)), worn: Float32Array[] = [], far = [0, 0], drawn = source.meshes.map(part => drawnPoints(part.mesh, part.rest.length / 3));
    if (hips >= 0 && upperArms.length > 2) source.meshes.forEach((part, m) => { for (let v = 0; v < drapes[m].length; v++) {
      if (!drawn[m][v]) continue;
      let mine = 0; for (let k = 0; k < 4; k++) if (trunk[part.bone[v * 4 + k]]) mine += part.weight[v * 4 + k];
      if (mine < 0.75) continue;
      p.set((part.rest[v * 3] - bones[hips].rest[0]) * size * turn, (part.rest[v * 3 + 1] - bones[hips].rest[1]) * size, (part.rest[v * 3 + 2] - bones[hips].rest[2]) * size * turn).add(here);
      let best = Infinity, along = -1, which = 1, near: typeof upperArms[number] | null = null; const off = ab.clone();
      for (const c of upperArms) { ab.copy(c.b).sub(c.a); const t = at.copy(p).sub(c.a).dot(ab) / Math.max(1e-9, ab.lengthSq()), o = p.distanceTo(at.copy(c.a).addScaledVector(ab, Math.min(1, Math.max(0, t)))) - c.radius; if (o < best) { best = o; along = c.segment.startsWith('upperArm') ? t : -1; which = c.segment === 'upperArmRight' ? -1 : 1; near = c; off.copy(p).sub(at); } }
      if (along <= GROUND.over[0]) continue;
      if (along > 0.5) far[which > 0 ? 0 : 1]++;
      p.addScaledVector(off.normalize(), near!.radius * GROUND.lift);
      const s = Math.min(1, Math.max(0, (along - GROUND.over[0]) / (GROUND.over[1] - GROUND.over[0]))); if (s > 0) { drapes[m][v] = which * s * s * (3 - 2 * s); (worn[m] ??= new Float32Array(part.rest.length)).set([p.x, p.y, p.z], v * 3); }
    } });
    for (const d of drapes) for (let v = 0; v < d.length; v++) if (d[v] && far[d[v] > 0 ? 0 : 1] < GROUND.reaches) d[v] = 0;
    const inner = legs.map(() => new Float32Array(BINS.along * BINS.round).fill(Infinity)), offs: { off: Float32Array; bin: Int32Array; foot: Uint8Array }[] = [];
    for (const [m, part] of source.meshes.entries()) {
      const n = part.rest.length / 3, off = new Float32Array(n), bin = new Int32Array(n).fill(-1), foot = new Uint8Array(n);
      if (hips >= 0 && legs.length) for (let v = 0; v < n; v++) {
        if (!drawn[m][v]) continue;
        let mine = 0; for (let k = 0; k < 4; k++) if (!other[part.bone[v * 4 + k]]) mine += part.weight[v * 4 + k];
        if (mine < 0.5) { for (let k = 0; k < 4; k++) if (ofFoot[part.bone[v * 4 + k]]) mine += part.weight[v * 4 + k]; if (mine < 0.5) continue; foot[v] = 1; }
        p.set((part.rest[v * 3] - bones[hips].rest[0]) * size * turn, (part.rest[v * 3 + 1] - bones[hips].rest[1]) * size, (part.rest[v * 3 + 2] - bones[hips].rest[2]) * size * turn).add(here);
        let best = Infinity, where = -1, leg = 0;
        legs.forEach((c, i) => {
          ab.copy(c.b).sub(c.a); const t = Math.min(1, Math.max(0, at.copy(p).sub(c.a).dot(ab) / Math.max(1e-9, ab.lengthSq()))), d = p.clone().sub(at.copy(c.a).addScaledVector(ab, t)), o = d.length() / c.radius;
          if (o >= best) return;
          const angle = Math.abs(ab.y) > Math.abs(ab.x) ? Math.atan2(d.x, d.z) : Math.atan2(d.y, d.z);
          best = o; leg = i; where = Math.min(BINS.along - 1, Math.floor(t * BINS.along)) * BINS.round + Math.min(BINS.round - 1, Math.floor((angle / (2 * Math.PI) + 0.5) * BINS.round));
        });
        off[v] = best; bin[v] = leg * BINS.along * BINS.round + where;
        if (!foot[v]) inner[leg][where] = Math.min(inner[leg][where], best);
      }
      offs.push({ off, bin, foot });
    }
    // The innermost of what is on a leg is the leg (skin, or trousers drawn instead of it): a leg is as thick as nine in ten places of it; cloth is what stands off that.
    legs.forEach((c, i) => { const all = [...inner[i]].filter(o => o < 1 + GROUND.most).sort((x, y) => x - y); this.thick.set(c.segment, Math.min(1 + GROUND.most, Math.max(1, all[Math.floor(all.length * 0.9)] ?? 1) + GROUND.clear)); });
    const cells = BINS.along * BINS.round, materials = source.meshes.map(part => materialOf(part.mesh, part.rest.length / 3)), hems = source.meshes.map((part, m) => {
      const { off, bin } = offs[m], hem = new Float32Array(off.length);
      for (let v = 0; v < hem.length; v++) if (bin[v] >= 0) { const leg = Math.floor(bin[v] / cells), own = Math.min(inner[leg][bin[v] % cells], this.thick.get(legs[leg].segment)! - GROUND.clear); hem[v] = Math.min(1, Math.max(0, (off[v] / Math.max(0.3, own) - 1.1) / 0.3)); }
      return hem;
    });
    // What lies under cloth: of a material that is not cloth, and as she stands above the cloth's lower edge on that side of her (a skirt has a point every few centimetres only).
    const around = new UnderCloth(this.rig.height), layers = new Layers(this.rig.height), clothes: { m: number; v: number; of: number }[] = [];
    const side = (part: { rest: Float32Array }, v: number) => { p.set((part.rest[v * 3] - bones[hips].rest[0]) * size, (part.rest[v * 3 + 1] - bones[hips].rest[1]) * size, (part.rest[v * 3 + 2] - bones[hips].rest[2]) * size); return p; };
    source.meshes.forEach((part, m) => {
      const { off, bin, foot } = offs[m], hem = hems[m], gone = cutOut(part.mesh, materials[m]), count = new Map<number, RoundLegs>();
      for (let v = 0; v < hem.length; v++) if (bin[v] >= 0 && !foot[v]) { const c = count.get(materials[m][v]) ?? { all: 0, off: 0, allHigh: 0, offHigh: 0 }, high = +!legs[Math.floor(bin[v] / cells)].segment.startsWith('shin'), off = +(hem[v] > 0.5); c.all++; c.off += off; c.allHigh += high; c.offHigh += high * off; count.set(materials[m][v], c); }
      const worn = (v: number) => wornAs(count.get(materials[m][v]), GROUND.cloth, GROUND.hangs), isCloth = (v: number) => worn(v) === 'cloth', joined = new Uint8Array(hem.length);
      for (let v = 0; v < hem.length; v++) { if (!isCloth(v)) foot[v] && (bin[v] = -1); else if (bin[v] >= 0 && !foot[v] && off[v] > GROUND.wide) joined[v] = 1; }
      joinFeet(part.mesh.geometry, part.rest, foot, joined); for (let v = 0; v < hem.length; v++) if (foot[v] && !joined[v]) bin[v] = -1; // a shoe stays a shoe
      for (let v = 0; v < hem.length; v++) { if (bin[v] < 0) { if (foot[v]) hem[v] = 0; continue; } if (!isCloth(v)) materials[m][v] = worn(v) === 'boot' ? BOOT : -1; else if (!gone?.[v]) { const of = m * 1000 + materials[m][v]; clothes.push({ m, v, of }); layers.add(side(part, v), of); } }
    });
    // A shirt's tail inside a skirt is no cloth that hangs: it lies under it as her leg does (it came out white behind her as she sat).
    const undershirts = layers.inner(clothes.map(c => ({ p: side(source.meshes[c.m], c.v).clone(), of: c.of })));
    const wide = standsWide(this.rig), under = source.meshes.map(() => new Set<number>()); this.uniforms.shBehind.value *= 1 + (GROUND.near / GROUND.behind - 1) * wide;
    for (const c of clothes) { const inner = undershirts.has(c.of); if (inner && wide > 0.5) under[c.m].add(c.v); if (inner && wide <= 0.5) materials[c.m][c.v] = -1; else around.add(side(source.meshes[c.m], c.v)); }
    const laid = clothes.map(c => ({ p: side(source.meshes[c.m], c.v).clone(), x: hems[c.m][c.v], c })), beneath = laid.filter(({ c }) => under[c.m].has(c.v));
    if (beneath.length) laidAsOver(beneath, laid.filter(({ c }) => !under[c.m].has(c.v)), GROUND.beneath * this.rig.height).forEach((x, i) => { hems[beneath[i].c.m][beneath[i].c.v] = x; });
    source.meshes.forEach((part, m) => {
      const { off, bin } = offs[m], both = new Float32Array(off.length * 4);
      for (let v = 0; v < off.length; v++) {
        both[v * 4] = hems[m][v]; both[v * 4 + 2] = bin[v] < 0 ? drapes[m][v] : 0;
        if (bin[v] < 0) continue;
        if (materials[m][v] >= 0) { const leg = Math.floor(bin[v] / cells), s = legs[leg].segment.startsWith('shin') ? Math.min(1, (Math.floor((bin[v] % cells) / BINS.round) + 0.5) / BINS.along / 0.3) : 0; both[v * 4 + 3] = -s * s * (3 - 2 * s); }
        if (materials[m][v] !== -1) continue;
        const lies = around.share(side(part, v)); both[v * 4 + 1] = lies; both[v * 4] *= 1 - lies; p.y += GROUND.knee * this.rig.height; both[v * 4 + 3] = Math.max(1e-3, around.share(p));
      }
      this.meshes.push({ mesh: part.mesh, hem: new BufferAttribute(both, 4), ...(worn[m] ? { worn: new BufferAttribute(worn[m], 3) } : {}) });
    });
    // With legs under it, cloth is never inside them (y below 0); trousers drawn instead of legs are the legs.
    if (this.meshes.some(({ hem }) => { for (let v = 0; v < hem.count; v++) if (hem.getY(v) > 0.5) return true; return false; })) this.meshes.forEach(({ hem }, m) => { for (let v = 0; v < hem.count; v++) if (offs[m].bin[v] >= 0 && materials[m][v] >= 0) hem.setY(v, under[m].has(v) ? -1.5 : -1); });
    // What is outermost on her thighs and knees, a point every so often.
    const every = rig.height * TOP.every / size, cell = new Map<string, { m: number; v: number; off: number }>();
    this.meshes.forEach(({ hem }, m) => { const { off, bin, foot } = offs[m], { rest } = source.meshes[m]; for (let v = 0; v < hem.count; v++) {
      if (bin[v] < 0 || foot[v] || hem.getY(v) > 0.3 || !drawn[m][v] || (legs[Math.floor(bin[v] / cells)].segment.startsWith('shin') && bin[v] % cells >= BINS.round * 3)) continue;
      const key = [0, 1, 2].map(k => Math.round(rest[v * 3 + k] / every)).join(), had = cell.get(key); if (!had || off[v] > had.off) cell.set(key, { m, v, off: off[v] });
    } });
    const outer = this.meshes.map(() => [] as number[]); for (const { m, v } of cell.values()) outer[m].push(v);
    this.top = new ClothTop(rig, this.meshes.map(({ mesh, hem }, m) => ({ mesh, hem, at: outer[m] })), () => this.settling());
    this.map = new ClothMap(this.meshes); this.ensure();
  }
  /** Materials another layer has swapped in since are taken too: at once, also while she stands (her blush made anew, and its program was compiled only as she set off to bed). */
  ensure(): void {
    if (!this.live) return;
    for (const { mesh } of this.meshes) {
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (!material || this.stages.has(material)) continue;
        const self = this, { shared, from } = this.map.use(material), values = { ...self.uniforms, shCloth: { value: self.map.texture }, shClothFrom: { value: from } }, stage: MaterialStage = { order: STAGE_ORDER.settled,
          hook: previous => function (this: Material, shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) {
            previous.call(this, shader, renderer);
            const changed = self.live ? fitted(this, shader, renderer, 'her cloth on the floor', injectSettled(shader.vertexShader, shared)) : null; if (changed === null) return;
            Object.assign(shader.uniforms, values); shader.vertexShader = changed;
            const shaded = injectUnderside(changed, shader.fragmentShader); if (shaded) { shader.vertexShader = shaded.vertex; shader.fragmentShader = shaded.fragment; }
          },
          key: previous => function (this: Material) { if (self.live) giveUniforms(this, values); return `${previous.call(this)}${self.live ? `:soft-hearts-settled-v10${shared ? '-shared' : ''}` : ''}`; } };
        this.stages.set(material, stage); addMaterialStage(material, stage);
      }
    }
  }
  /** `share` 0: nothing settles. `space`: whose floor (its own y = `rig.floorY`) she is on. `tucked`: how far what lies under cloth is drawn in (already as she walks off: a drowsy step came out through her skirt). */
  frame(space: Object3D, share: number, tucked = share): void {
    const { shLie, shLegA, shLegB, shUpA, shUpB } = this.uniforms;
    if (!(Math.max(share, tucked) > 1e-3)) { shLie.value.y = shLie.value.w = 0; return; }
    space.updateWorldMatrix(true, false);
    const size = space.getWorldScale(at).y, floor = space.localToWorld(new Vector3(0, this.rig.floorY, 0)).y;
    shLie.value.set(floor, share, this.rig.height * size * 0.0025, tucked);
    this.put(LEGS, shLegA.value, shLegB.value, size, segment => this.thick.get(segment) ?? 1 + GROUND.clear);
    const worn = clothOf(this.rig); this.put(UPPER, shUpA.value, shUpB.value, size, segment => 1.08 * Math.max(1, worn.get(segment) ?? 1));
    // Her arms' own moves since rest: where each would carry what lies over it.
    [this.rig.slot.armLeft, this.rig.slot.armRight].forEach((arm, i) => { const b = this.rig.bones[arm]; if (b) this.uniforms.shArm.value[i].makeTranslation(-b.rest.x, -b.rest.y, -b.rest.z).premultiply(b.bone.matrixWorld); });
  }
  /** Those parts of her as she is this moment: from a to b, how thick, and the room cloth keeps. */
  private put(segments: readonly ProxySegment[], a: readonly Vector4[], b: readonly Vector4[], size: number, thick: (segment: ProxySegment) => number): void {
    segments.forEach((segment, i) => {
      const c = this.rig.capsules.find(v => v.segment === segment), { bone, rest } = c ? this.rig.bones[c.bone] : { bone: null, rest: null };
      if (!c || !bone) { a[i].set(0, 0, 0, 0); return; }
      for (const [to, p] of [[a[i], c.a], [b[i], c.b]] as const) { at.copy(p).sub(rest).applyMatrix4(bone.matrixWorld); to.set(at.x, at.y, at.z, p === c.a ? c.radius * size : thick(segment)); }
    });
  }
  /** The same numbers the shader has, her legs where they are now (a hand is laid on them before the frame's own come). */
  private settling(): { lie: Vector4; a: Vector4[]; b: Vector4[] } {
    const { shLie, shLegA, shLegB } = this.uniforms; if (shLie.value.y > 0 || shLie.value.w > 0) this.put(LEGS, shLegA.value, shLegB.value, shLie.value.z / this.rig.height / 0.0025, segment => this.thick.get(segment) ?? 1 + GROUND.clear);
    return { lie: shLie.value, a: shLegA.value, b: shLegB.value };
  }
  dispose(): void {
    this.top.dispose(); this.live = false; this.uniforms.shLie.value.y = this.uniforms.shLie.value.w = 0;
    for (const [material, stage] of this.stages) removeMaterialStage(material, stage);
    this.stages.clear(); this.map.dispose();
  }
}

/** Both together for one body: what the window runs after she is posed (window-sleep.ts). */
export class SleepGround {
  private readonly shadow = new FloorShadow();
  cloth: SettledCloth | null = null;
  private gone = false;
  private shown = 0;
  private readonly hair: SleepersHair;
  private readonly carried: ReturnType<typeof carriedOf>;
  constructor(readonly rig: SleepRig) { this.hair = new SleepersHair(rig); this.carried = carriedOf(rig); const waits = readCutOuts(softModelOf(rig.mesh)?.meshes ?? [rig.mesh]); if (waits) void waits.then(() => this.settle()); else this.settle(); }
  private settle(): void { if (!this.gone) try { this.cloth = new SettledCloth(this.rig); } catch { /* a model that cannot be read keeps its cloth as it is */ } }
  get shows(): boolean { return this.shown > 0.002 || this.hair.hangs; }
  private readonly bedding = propMaterial(0xffffff);
  /** For the program warmer (src/unbound/sleep-warm.ts): the meshes she is drawn with, and the materials of what she sleeps on (kept as long as this is, so their programs are). */
  get needs(): { drawn: readonly SkinnedMesh[]; materials: readonly Material[] } { return { drawn: softModelOf(this.rig.mesh)?.meshes ?? [this.rig.mesh], materials: [this.shadow.mesh.material, this.bedding] }; }
  /** `on`: she is on her way to bed or in it; `down`: how far down (0 standing .. 1 on her knees and lower); `props`: what else stands on the floor, and how much it shows; `way`: her progress (0 standing .. 2 lying), and where you look from (world), for what she carries on her back. */
  frame(dt: number, space: Object3D, on: boolean, down: number, props: readonly { block: Block; desk: boolean; shown: number }[], remember: (bone: Bone) => void, way: { progress: number; you: Vector3 } | null = null): void {
    if (way) feetOnFloor(this.rig, way.progress, remember);
    if (way) layCarried(this.rig, this.carried, way.progress, way.you, remember);
    this.hair.frame(dt, remember);
    const step = Math.min(0.1, Math.max(0, dt)) / 1.2; this.shown = on ? Math.min(1, this.shown + step) : Math.max(0, this.shown - step);
    const u = this.shown, eased = u * u * (3 - 2 * u);
    if (this.shadow.mesh.parent !== space) space.add(this.shadow.mesh);
    this.shadow.frame(eased > 0 ? [...posedLimbs(this.rig, space), ...props.flatMap(p => blockLimbs(p.block, p.desk).map(l => ({ ...l, shown: p.shown })))] : [], this.rig.floorY, eased);
    this.cloth?.ensure();
    if (this.cloth) layClothOf(this.rig.mesh, down);
    this.cloth?.frame(space, down, Math.max(down, eased * (1 - (1 - GROUND.upright) * standsWide(this.rig))));
  }
  /** Going down and getting up her hands stay out of a wide skirt and lie on it as it is laid (sleepy-arms.ts), once her trunk is where it will be this frame. Written before what holds them on her lap or the floor. */
  overSkirt(dt: number, progress: number, remember: (bone: Bone) => void): void { const e = (u: number) => { const t = Math.min(1, Math.max(0, u)); return t * t * t * (t * (6 * t - 15) + 10); }; this.skirt.write(dt, this.rig, skirtOf(this.rig) * e(progress / 0.15) * (1 - e((progress - 1.04) / 0.26)), (_, bone) => remember(bone)); }
  private readonly skirt = new ArmsOnSkirt(ON_SKIRT.follows);
  dispose(): void { this.gone = true; this.hair.dispose(); layClothOf(this.rig.mesh, 0); this.shadow.dispose(); this.bedding.dispose(); this.cloth?.dispose(); }
}
