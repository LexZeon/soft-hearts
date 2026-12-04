/**
 * Tool "puff" (the soft layer's 鼓, docs/claude/2026-12-01-deform-puff.md): her cheeks swell from inside, on any model, with or without a
 * cheek-puff shape of its own. It moves by itself (tier 'acted': what she does on purpose, its own limit of 6% of her head), so it stays small; what
 * the user touches, kisses and frames never sees it.
 *
 * It only reads what her face is already doing (puff-drive.ts: the cheek-puff action, a pout, a chew) and never writes a morph, an event or
 * a bone. A model with its own cheekPuff shape plays that shape for the action and the pout; this tool then adds only the chewing, and while she
 * speaks (that shape lets her lips go) the pout's share, never past what that shape leaves of it.
 * The swelling is one four-number attribute per cheek vertex and two numbers a frame (the left and the right cheek's amount, in model
 * units), smoothed by an exact critically damped spring, so 30, 60 and 144 frames a second show the same motion.
 */
import { Matrix3, Vector2, type SkinnedMesh } from 'three';
import { NAMED_FACE_SHAPES } from '../../../../shared/foundation/universal-skeleton';
import { normalizedMorphName } from '../../../../shared/foundation/face-morphs';
import { defaultDeformKnobs, type DeformKnobs, type PuffKnobs } from '../../../../shared/stage/deform-tuning';
import { physicsOwned } from '../owned';
import type { PartSource, PartWeights } from '../parts/types';
import type { DeformContext, DeformFrame, DeformTool, DeformToolKind } from '../tool';
import { springTo } from '../grab/grab-spring';
import { puffField, quintic } from './puff-field';
import { puffTargets } from './puff-drive';

/** How closely a cheek follows what her face asks (1/s, critically damped): quick enough for a chew at two or three a second. */
const FOLLOW = { hz: 6.5, damping: 1 };
/** How far behind a rising goal that spring is (s): the model's own shape coming back is read this much ahead, so the two never add up to more than one. */
const LAG_S = 2 / (2 * Math.PI * FOLLOW.hz);
/** She does it by herself (「试一下」): rises, holds, falls (s). */
const TRIAL = Object.freeze({ riseS: 0.45, holdS: 1.1, fallS: 0.6 });
/** Below this a cheek counts as still (shares of her head's width). */
const STILL = 2e-4;

/** The model has a shape of its own that swells the cheeks: a morph with a cheekPuff name (any alias) that moves a vertex. */
export function hasOwnCheekPuff(source: PartSource): boolean { return ownCheekPuffs(source).length > 0; }
/** Those shapes, where each mesh keeps its weight. */
function ownCheekPuffs(source: PartSource): { mesh: SkinnedMesh; index: number }[] {
  const wanted = new Set(NAMED_FACE_SHAPES.cheekPuff.map(normalizedMorphName)), out: { mesh: SkinnedMesh; index: number }[] = [];
  for (const mesh of source.meshes) {
    for (const name of mesh.morphNames) {
      if (!wanted.has(normalizedMorphName(name))) continue;
      const offsets = mesh.morph(name);
      const index = mesh.mesh.morphTargetDictionary?.[name];
      if (offsets && offsets.some(value => value !== 0)) out.push({ mesh: mesh.mesh, index: index ?? -1 });
    }
  }
  return out;
}

export class PuffTool implements DeformTool {
  readonly name = 'puff';
  readonly tier = 'acted';
  readonly depth = 'behind'; // counted a little behind the side hair (the swollen cheek stays under the locks)
  readonly declare = 'uniform mat3 shDeformPuffMat;\nuniform vec2 shDeformPuffSide;';
  readonly body = '    shDeformMove += shDeformPuffMat * shDeformPuff.xyz * mix(shDeformPuffSide.y, shDeformPuffSide.x, shDeformPuff.w);';
  readonly uniforms: { shDeformPuffMat: { value: Matrix3 }; shDeformPuffSide: { value: Vector2 } } = { shDeformPuffMat: { value: new Matrix3() }, shDeformPuffSide: { value: new Vector2() } };
  readonly attribute: { name: string; size: 4; values: (Float32Array | null)[]; version: number };
  readonly reach: PartWeights;
  /** The model plays the action and the pout with its own shape (so we do not add a second one). */
  readonly ownShape: boolean;
  private knobs: PuffKnobs = defaultDeformKnobs().puff;
  /** Each cheek: where it is (model units) and how fast, and what it was asked last frame. */
  private readonly side = [{ x: 0, v: 0, goal: 0 }, { x: 0, v: 0, goal: 0 }];
  private trial: { time: number; keep: boolean } | null = null;

  static make({ source, parts, owned = physicsOwned(source) }: DeformContext): PuffTool | null {
    const cheeks = parts.cheeks.part, head = parts.head.part;
    if (!head || !cheeks?.length) return null;
    const field = puffField(source, cheeks, head.frame, owned, head.frame.size);
    return field.reach.some(Boolean) ? new PuffTool(field.attribute, field.reach, head.frame.size, ownCheekPuffs(source)) : null;
  }

  private constructor(values: (Float32Array | null)[], reach: PartWeights, private readonly width: number, private readonly owns: readonly { mesh: SkinnedMesh; index: number }[]) {
    this.attribute = { name: 'shDeformPuff', size: 4, values, version: 1 };
    this.reach = reach;
    this.ownShape = owns.length > 0;
  }
  private lastOwn = 0;
  /** How far the model's own cheekPuff shows on this frame (its weight as drawn; 0 without one), read a little ahead while it comes back. */
  private ownNow(dt: number): number {
    if (!this.owns.length) return 0;
    const own = this.owns.reduce((most, { mesh, index }) => Math.max(most, mesh.morphTargetInfluences?.[index] ?? 0), 0), rise = dt > 0 ? Math.max(0, own - this.lastOwn) / dt : 0;
    this.lastOwn = own;
    return own + rise * LAG_S;
  }

  configure(knobs: DeformKnobs): void { this.knobs = knobs.puff; }

  update(frame: DeformFrame): boolean {
    const dt = frame.dt, unit = this.knobs.enabled ? this.knobs.amount * this.width : 0;
    let level = 0;
    const trial = this.trial;
    if (trial) {
      trial.time += dt;
      const t = trial.time;
      level = t < TRIAL.riseS ? quintic(t / TRIAL.riseS) : trial.keep || t < TRIAL.riseS + TRIAL.holdS ? 1 : 1 - quintic((t - TRIAL.riseS - TRIAL.holdS) / TRIAL.fallS);
      if (!trial.keep && t >= TRIAL.riseS + TRIAL.holdS + TRIAL.fallS) this.trial = null;
      if (!this.knobs.enabled) this.trial = null;
    }
    const asked = puffTargets(frame.puff, this.ownShape, this.ownNow(dt)), goals = [asked.left, asked.right];
    const out = this.uniforms.shDeformPuffSide.value;
    let showing = false;
    this.side.forEach((s, i) => {
      const goal = unit * Math.max(goals[i], level);
      if (dt > 0 && Number.isFinite(goal)) { [s.x, s.v] = springTo(s.x, s.v, s.goal, goal, FOLLOW, dt); s.goal = goal; }
      if (Math.abs(s.x) < STILL * this.width && Math.abs(s.v) < 4e-3 * this.width && goal === 0) { s.x = 0; s.v = 0; }
      showing ||= s.x !== 0 || goal > 0;
    });
    out.set(this.side[0].x * frame.gain, this.side[1].x * frame.gain); // the layer's switch fades what is drawn (the spring itself is not bent by it)
    if (showing) this.uniforms.shDeformPuffMat.value.setFromMatrix4(frame.head.toWorld);
    return showing;
  }

  tryOut(_side: 1 | -1, keep = false): boolean {
    if (!this.knobs.enabled || this.trial) return false;
    this.trial = { time: 0, keep };
    return true;
  }

  cut(drop: boolean): void {
    if (drop) this.trial = null;
    for (const s of this.side) { s.x = 0; s.v = 0; s.goal = 0; }
    this.uniforms.shDeformPuffSide.value.set(0, 0);
  }

  /** For the lab and tests: each cheek's swelling as a share of the full amount, and what is asked. */
  state(): Record<string, number> {
    const full = Math.max(1e-12, this.knobs.amount * this.width);
    return { left: this.side[0].x / full, right: this.side[1].x / full, own: this.ownShape ? 1 : 0 };
  }
}

export const PUFF_KIND: DeformToolKind = {
  name: 'puff',
  missing: ({ parts }) => !parts.head.part ? 'no-head' : !parts.cheeks.part?.length ? 'no-cheeks' : null,
  make: context => PuffTool.make(context),
};
