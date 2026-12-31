/**
 * I-291: the pulled lock, drawn. A stage of the hair materials' compile hook (deform/material-hook.ts): after everything else has placed a vertex it
 * goes with the hand by its share (hair-lock.ts), then lies on her head or goes around it instead of into it. Nothing is written to a bone, a spring, the physics or
 * the geometry's own data, so letting go leaves nothing behind.
 *
 * On her hair's materials for as long as the model is (compiled with the rest of her, never at the first touch) and first in the order, so the
 * programs the jelly and the soft layer compile ahead are the ones used. While nothing is held a single uniform keeps it off.
 */
import { BufferAttribute, DataTexture, DataUtils, HalfFloatType, LinearFilter, MathUtils, Matrix3, Matrix4, RedFormat, RepeatWrapping, Vector2, Vector3, Vector4, type Material, type Mesh, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';
import { fitted } from './deform/attribute-room';
import { giveUniforms } from './deform/layer-uniforms';
import { STAGE_ORDER, addMaterialStage, removeMaterialStage, type MaterialStage } from './deform/material-hook';
import { OVER, type HairLock } from './hair-lock';
import { SKULL_H, SKULL_W, isHairMaterial, skullAt } from './head-shape';

const NAME = 'shHairShare', COMMON = '#include <common>', PROJECT = '#include <project_vertex>';
/** Two locks at once: the one held, and the last one still swinging back. */
export const HAIR_SLOTS = 2;
/** Hair drawn across her face passes over it with at least this much room (or what it had, if that was less). */
const CLEAR = 1.06;
/** What lay farther out than that keeps this much of it, so the layers of a lock do not fall into one. */
const LAYERS = .35;
/** What lies over the hair (a clip, a flower) comes this much of the pull nearer to the one who looks, whole: over the hair beside it and over her forehead. Only in depth: the picture of it stays where it is. */
export const COMES = 1.1;
/** What had to give way to her face comes this much farther than it must: a wide triangle of a simple model would cut into her forehead between its corners. */
const FURTHER = .35;
/** Hair no farther behind the middle of her head than this (of her head's own depth) passes in front of her face, what is farther back behind her head. */
const BEHIND = .35;
/**
 * How far a lock is from its rest (half head widths). Up to the first of these it lies against her head where it meets it: beside her cheek it stays
 * beside it (swinging back past its rest, or held only a little inward, it would otherwise cut into her cheek). From the second on it is drawn
 * across, and passes in front of her face with the hand, or behind her head.
 */
const ACROSS = [.32, .68] as const;
/** Between the two it goes round her cheek; this evens out how fast (it would wait beside it and then rush across). Where two locks move one point,
 * each counts by how far it moves it: the barest share of the other must not decide for all of it. */
const ROUND = 2;
/** Her face is no ball: how far out it is, is looked up again where the hair comes out. */
const TRIES = 3;
const DECLARE = `
attribute vec4 ${NAME};
uniform float shHairOn;
uniform vec3 shHairMove[4];
uniform mat4 shHairHead;
uniform mat4 shHairWorld;
uniform vec2 shHairOver;
uniform vec2 shHairAcross;
uniform vec4 shHairEye;
uniform highp sampler2D shHairSkull;
float shHairSkin(vec3 p, float r) {
  return textureLod(shHairSkull, vec2(atan(p.x, p.z) / 6.283185307 + 0.5, acos(clamp(p.y / r, -1.0, 1.0)) / 3.141592654), 0.0).r;
}
`;
const BODY = `
if (shHairOn > 0.0) {
  vec2 shHairUp = step(${(OVER * .75).toFixed(3)}, ${NAME}.xz), shHairGrip = ${NAME}.xz - ${OVER.toFixed(3)} * shHairUp;
  vec3 shHairTo = shHairGrip.x * shHairMove[0] + ${NAME}.y * shHairMove[1] + shHairGrip.y * shHairMove[2] + ${NAME}.w * shHairMove[3];
  if (dot(shHairTo, shHairTo) > 0.0) {
    vec4 shHairFrom = modelMatrix * vec4(transformed, 1.0);
    vec3 shHairWas = (shHairHead * shHairFrom).xyz, shHairNow = (shHairHead * vec4(shHairFrom.xyz + shHairTo, 1.0)).xyz;
    float shHairWasR = max(length(shHairWas), 1e-4), shHairRoom = shHairWasR / shHairSkin(shHairWas, shHairWasR), shHairFar = max(length(shHairNow), 1e-4);
    float shHairKeep = min(shHairRoom, ${CLEAR}) + ${LAYERS} * clamp(shHairRoom - ${CLEAR}, 0.0, 0.5);
    vec3 shHairSee = normalize(shHairEye.xyz - shHairEye.w * (shHairFrom.xyz + shHairTo)), shHairWay = mat3(shHairHead) * shHairSee;
    float shHairNear = dot(shHairUp, shHairOver);
    if (shHairUp.x + shHairUp.y == 0.0 && shHairFar < shHairKeep * shHairSkin(shHairNow, shHairFar)) {
      float shHairSide = dot(shHairWas, normalize(shHairWay)) > -${BEHIND} ? 1.0 : -1.0;
      vec2 shHairBy = vec2(length(shHairGrip.x * shHairMove[0] + ${NAME}.y * shHairMove[1]), length(shHairGrip.y * shHairMove[2] + ${NAME}.w * shHairMove[3]));
      float shHairLies = pow(max(0.0, 1.0 - dot(shHairAcross, shHairBy) / max(shHairBy.x + shHairBy.y, 1e-9)), ${ROUND.toFixed(1)});
      vec3 shHairOut = mix(shHairSide * normalize(shHairWay), shHairNow / shHairFar, shHairLies);
      float shHairA = max(dot(shHairOut, shHairOut), 1e-4), shHairB = dot(shHairNow, shHairOut), shHairT = 0.0;
      for (int n = 0; n < ${TRIES}; n++) {
        vec3 shHairAt = shHairNow + shHairT * shHairOut;
        float shHairR = shHairKeep * shHairSkin(shHairAt, max(length(shHairAt), 1e-4));
        shHairT = max(0.0, (sqrt(max(0.0, shHairB * shHairB - shHairA * (shHairFar * shHairFar - shHairR * shHairR))) - shHairB) / shHairA);
      }
      shHairTo += mat3(shHairWorld) * (shHairT * (1.0 + ${FURTHER} * (1.0 - shHairLies)) * shHairOut);
    }
    shHairTo += shHairNear * shHairSee;
    transformed += inverse(mat3(modelMatrix)) * shHairTo;
  }
}
`;
/** The source change alone (tests read it): null when the shader lacks the places it needs. */
export function injectHairPull(vertexShader: string): string | null {
  if (vertexShader.includes(NAME)) return vertexShader;
  if (!vertexShader.includes(COMMON) || !vertexShader.includes(PROJECT)) return null;
  return vertexShader.replace(COMMON, () => `${COMMON}\n${DECLARE}`).replace(PROJECT, () => `${BODY}\n${PROJECT}`);
}
/** What the draw stage is given each frame: grip and tip of each slot (world), per slot how much nearer what lies over the hair comes, where it is looked at from (w 1: a place; w 0: a direction), and her head (its unit ball → the world). */
export interface HairMoves { readonly moves: readonly Vector3[]; readonly over: Vector2; readonly eye: Vector4; readonly head: Matrix4 }
/** Per slot: does its lock lie against her head (0) or pass across it (1)? */
function across(moves: readonly Vector3[], head: Matrix4): Vector2 {
  const half = Math.max(1e-6, Math.hypot(...head.elements.slice(0, 3))), far = (slot: number) => MathUtils.smoothstep(Math.max(moves[slot * 2]?.length() ?? 0, moves[slot * 2 + 1]?.length() ?? 0) / half, ...ACROSS);
  return new Vector2(far(0), far(1));
}
/** The shader's own sum in JS (tests, measurements): where a point at `from` (world) is drawn. */
export function hairPulled(from: Vector3, share: ArrayLike<number>, { moves, over, eye, head }: HairMoves, skull: Float32Array): Vector3 {
  const to = from.clone(), into = new Matrix4().copy(head).invert();
  let near = 0, whole = false;
  const by = [new Vector3(), new Vector3()];
  moves.forEach((move, i) => { const up = i % 2 === 0 && share[i] >= OVER * .75; by[i >> 1].addScaledVector(move, (share[i] ?? 0) - (up ? OVER : 0)); to.addScaledVector(move, (share[i] ?? 0) - (up ? OVER : 0)); if (up) { whole = true; near += over.getComponent(i / 2); } });
  if (to.equals(from)) return to;
  const was = from.clone().applyMatrix4(into), now = to.clone().applyMatrix4(into), far = Math.max(now.length(), 1e-4), room = Math.max(was.length(), 1e-4) / skullAt(skull, was);
  const keep = Math.min(room, CLEAR) + LAYERS * Math.min(.5, Math.max(0, room - CLEAR)), see = new Vector3(eye.x, eye.y, eye.z).addScaledVector(to, -eye.w).normalize();
  if (!whole && far < keep * skullAt(skull, now)) {
    const way = see.clone().applyMatrix3(new Matrix3().setFromMatrix4(into)).normalize(), side = was.dot(way) > -BEHIND ? 1 : -1, cross = across(moves, head);
    const [one, two] = by.map(v => v.length()), lies = Math.max(0, 1 - (cross.x * one + cross.y * two) / Math.max(one + two, 1e-9)) ** ROUND, out = way.multiplyScalar(side).lerp(now.clone().divideScalar(far), lies), a = Math.max(out.dot(out), 1e-4), b = now.dot(out);
    let t = 0;
    for (let n = 0; n < TRIES; n++) { const r = keep * skullAt(skull, now.clone().addScaledVector(out, t)); t = Math.max(0, (Math.sqrt(Math.max(0, b * b - a * (far * far - r * r))) - b) / a); }
    to.add(out.applyMatrix3(new Matrix3().setFromMatrix4(head)).multiplyScalar(t * (1 + FURTHER * (1 - lies))));
  }
  return to.addScaledVector(see, near);
}

export class HairPullDraw {
  readonly uniforms = { shHairOn: { value: 0 }, shHairMove: { value: [new Vector3(), new Vector3(), new Vector3(), new Vector3()] }, shHairHead: { value: new Matrix4() }, shHairWorld: { value: new Matrix4() },
    shHairOver: { value: new Vector2() }, shHairAcross: { value: new Vector2() }, shHairEye: { value: new Vector4(0, 0, 1, 0) }, shHairSkull: { value: null as DataTexture | null } };
  private readonly patched = new Map<Material, MaterialStage>();
  private readonly attributes = new Map<Mesh, BufferAttribute>();
  private live = true;

  constructor(readonly meshes: readonly Mesh[], private readonly skull: Float32Array) {
    const map = this.uniforms.shHairSkull.value = new DataTexture(Uint16Array.from(skull, DataUtils.toHalfFloat), SKULL_W, SKULL_H, RedFormat, HalfFloatType);
    map.minFilter = map.magFilter = LinearFilter; map.wrapS = RepeatWrapping; map.needsUpdate = true; // as skullAt reads it
    this.ensure();
  }
  /** Hair materials another layer has swapped in since are taken too; `worn`: those of things in her hair. */
  ensure(worn?: ReadonlySet<Material>): void {
    if (!this.live) return;
    for (const mesh of this.meshes) for (const material of ([] as Material[]).concat(mesh.material)) {
      if (!(isHairMaterial(material) || worn?.has(material)) || this.patched.has(material)) continue;
      const self = this;
      const stage: MaterialStage = { order: STAGE_ORDER.hair,
        hook: previous => function (this: Material, shader: WebGLProgramParametersWithUniforms, renderer: WebGLRenderer) {
          previous.call(this, shader, renderer);
          const changed = self.live ? fitted(this, shader, renderer, 'the pull on her hair', injectHairPull(shader.vertexShader)) : null;
          if (changed === null) return;
          Object.assign(shader.uniforms, self.uniforms);
          shader.vertexShader = changed;
        },
        key: previous => function (this: Material) { if (self.live) giveUniforms(this, self.uniforms); return `${previous.call(this)}${self.live ? ':soft-hearts-hair-v1' : ''}`; } };
      this.patched.set(material, stage);
      addMaterialStage(material, stage);
    }
  }
  /** A lock into its slot (null: out of it). */
  put(slot: number, lock: HairLock | null): void {
    this.meshes.forEach((mesh, m) => {
      const shares = lock?.shares[m];
      let own = this.attributes.get(mesh);
      if (!own) {
        // Every mesh drawn with the pull has its own shares while a lock is held, all of them zero where it does not reach: a vertex attribute
        // nobody gives reads as (0, 0, 0, 1), and the whole mesh would go along with the second lock's end.
        if (!lock || !([] as Material[]).concat(mesh.material).some(one => this.patched.has(one))) return;
        own = new BufferAttribute(new Float32Array(mesh.geometry.attributes.position.count * 4), 4);
        this.attributes.set(mesh, own);
      }
      const all = own.array as Float32Array;
      for (let i = 0, at = slot * 2; at < all.length; i += 2, at += 4) { all[at] = shares ? shares[i] : 0; all[at + 1] = shares ? shares[i + 1] : 0; }
      own.needsUpdate = true;
      if (mesh.geometry.getAttribute(NAME) !== own) mesh.geometry.setAttribute(NAME, own);
    });
  }
  /** This frame's. */
  draw({ moves, over, eye, head }: HairMoves): void {
    this.uniforms.shHairMove.value.forEach((own, i) => own.copy(moves[i]));
    this.uniforms.shHairOver.value.copy(over); this.uniforms.shHairEye.value.copy(eye);
    this.uniforms.shHairAcross.value.copy(across(moves, head));
    this.uniforms.shHairWorld.value.copy(head); this.uniforms.shHairHead.value.copy(head).invert();
    this.uniforms.shHairOn.value = 1;
  }
  /** Exactly as without it: nothing moves, no vertex data left on her. */
  rest(): void {
    this.uniforms.shHairOn.value = 0;
    for (const move of this.uniforms.shHairMove.value) move.set(0, 0, 0);
    this.uniforms.shHairOver.value.set(0, 0);
    for (const [mesh, own] of this.attributes) { mesh.geometry.deleteAttribute(NAME); (own.array as Float32Array).fill(0); }
  }
  /** The meshes drawn with the pull that have no shares of their own (tests: none may be left while a lock is held). */
  get unshared(): Mesh[] { return this.meshes.filter(mesh => ([] as Material[]).concat(mesh.material).some(one => this.patched.has(one)) && !mesh.geometry.getAttribute(NAME)); }
  /** How far a drawn vertex is from where it would be (world): the measurements' and tests' reading. */
  shift(mesh: Mesh, vertex: number): Vector3 {
    const own = this.attributes.get(mesh), from = mesh.getVertexPosition(vertex, new Vector3()).applyMatrix4(mesh.matrixWorld);
    if (!own || !this.uniforms.shHairOn.value) return new Vector3();
    return hairPulled(from, [0, 1, 2, 3].map(k => own.getComponent(vertex, k)), { moves: this.uniforms.shHairMove.value, over: this.uniforms.shHairOver.value, eye: this.uniforms.shHairEye.value, head: this.uniforms.shHairWorld.value }, this.skull).sub(from);
  }
  dispose(): void {
    this.rest(); this.attributes.clear(); this.live = false; this.uniforms.shHairSkull.value?.dispose();
    for (const [material, stage] of this.patched) removeMaterialStage(material, stage);
    this.patched.clear();
  }
}
