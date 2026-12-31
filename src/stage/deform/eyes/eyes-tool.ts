/**
 * Tool "eyes" (the soft layer's 眼, docs/claude/2026-12-04-deform-eyes.md): up close her eyes are a little more alive. The highlight follows
 * the eyeball a moment later; a sad face makes it tremble a little; a surprised one draws the iris and pupil in, and lets them go slowly.
 * eyes-field.ts says which points are which, eyes-drive.ts what moves them. It moves by itself (tier 'always': all such tools together,
 * the box too, stay within 3% of her head's width; this one asks for much less).
 *
 * It reads where each eyeball is turned (the eye bones, read only), how open her lids are, and the face's sadness and surprise; it writes no bone,
 * no morph, no event and no file. The vertex data is one four-number attribute made once; a frame changes a few uniforms. While it is on it
 * stays installed on the eye's own materials (nothing recompiles when she looks around); off, everything eases away and goes.
 */
import { Matrix4, Quaternion, Vector2, Vector3 } from 'three';
import { defaultDeformKnobs, type DeformKnobs, type EyesKnobs } from '../../../../shared/stage/deform-tuning';
import { physicsOwned } from '../owned';
import type { PartWeights } from '../parts/types';
import { CarriedPart } from '../space';
import type { DeformContext, DeformFrame, DeformTool, DeformToolKind } from '../tool';
import { EyesDrive, TRIAL_REACH, type Vec3 } from './eyes-drive';
import { eyesField, type EyesField } from './eyes-field';
import { LidReader } from './eyes-lids';

const SIDES = ['L', 'R'] as const;
const DECLARE = `${SIDES.map(s => `uniform vec3 shDeformEyesPivot${s};\nuniform vec3 shDeformEyesSwing${s};\nuniform vec3 shDeformEyesShiver${s};\nuniform vec3 shDeformEyesTurn${s};\nuniform vec3 shDeformEyesIris${s};\nuniform vec3 shDeformEyesFwd${s};`).join('\n')}
uniform vec2 shDeformEyesShrink;`;
/** eyes-tool.ts eyeMove, line for line (the point is where skinning put it, so what the eye bone and the head did is in it). */
const BODY = `      vec3 shDeformEyesAt = (modelMatrix * vec4(shDeformBase, 1.0)).xyz;
${SIDES.map((s, i) => `      if (shDeformEyes.${'xy'[i]} > 0.0) shDeformMove += shDeformEyes.${'xy'[i]} * (cross(shDeformEyesSwing${s}, shDeformEyesAt - shDeformEyesPivot${s}) + shDeformEyesShiver${s});
      if (shDeformEyes.${'zw'[i]} > 0.0) {
        vec3 shDeformEyesO = shDeformEyesAt - shDeformEyesIris${s};
        shDeformMove += shDeformEyes.${'zw'[i]} * (cross(shDeformEyesTurn${s}, shDeformEyesAt - shDeformEyesPivot${s}) - shDeformEyesShrink.${'xy'[i]} * (shDeformEyesO - shDeformEyesFwd${s} * dot(shDeformEyesO, shDeformEyesFwd${s})));
      }`).join('\n')}`;

/** The shader's text (the tests read it against `eyeMove` below). */
export const EYES_DECLARE = DECLARE, EYES_BODY = BODY;

/** A rotation vector (angle times axis, rad) of a unit quaternion. */
function rotationVector(q: Quaternion, out: Vec3Mutable): Vec3Mutable {
  const s = Math.hypot(q.x, q.y, q.z), sign = q.w < 0 ? -1 : 1, k = (s > 1e-9 ? 2 * Math.atan2(s, q.w * sign) / s : 2) * sign;
  out[0] = q.x * k; out[1] = q.y * k; out[2] = q.z * k;
  return out;
}
type Vec3Mutable = [number, number, number];

/** What the shader does for one vertex, for tests and for anything that wants to know where a point of an eye is drawn (world units). */
export interface EyeUniforms {
  pivot: Vec3; swing: Vec3; shiver: Vec3; turn: Vec3; iris: Vec3; fwd: Vec3; shrink: number;
}
export function eyeMove(weights: readonly [number, number], at: Vec3, eye: EyeUniforms, out: Vec3Mutable = [0, 0, 0]): Vec3Mutable {
  const [highlight, irisWeight] = weights, d = [at[0] - eye.pivot[0], at[1] - eye.pivot[1], at[2] - eye.pivot[2]];
  const cross = (a: Vec3): number[] => [a[1] * d[2] - a[2] * d[1], a[2] * d[0] - a[0] * d[2], a[0] * d[1] - a[1] * d[0]];
  out[0] = out[1] = out[2] = 0;
  if (highlight > 0) { const c = cross(eye.swing); for (let i = 0; i < 3; i++) out[i] += highlight * (c[i] + eye.shiver[i]); }
  if (irisWeight > 0) {
    const c = cross(eye.turn), o = [at[0] - eye.iris[0], at[1] - eye.iris[1], at[2] - eye.iris[2]], along = o[0] * eye.fwd[0] + o[1] * eye.fwd[1] + o[2] * eye.fwd[2];
    for (let i = 0; i < 3; i++) out[i] += irisWeight * (c[i] - eye.shrink * (o[i] - eye.fwd[i] * along));
  }
  return out;
}

export class EyesTool implements DeformTool {
  readonly name = 'eyes';
  readonly tier = 'always';
  readonly declare = DECLARE;
  readonly body = BODY;
  readonly uniforms: Record<string, { value: Vector3 | Vector2 }>;
  readonly attribute: { name: string; size: 4; values: (Float32Array | null)[]; version: number };
  readonly reach: PartWeights;
  readonly drive = new EyesDrive();
  private knobs: EyesKnobs = defaultDeformKnobs().eyes;
  private readonly lids: LidReader;
  private readonly vec = {
    pivot: [new Vector3(), new Vector3()], swing: [new Vector3(), new Vector3()], shiver: [new Vector3(), new Vector3()], turn: [new Vector3(), new Vector3()], iris: [new Vector3(), new Vector3()], fwd: [new Vector3(0, 0, 1), new Vector3(0, 0, 1)],
  } as const;
  private readonly shrink = new Vector2();
  private readonly gaze: [Vec3Mutable, Vec3Mutable] = [[0, 0, 0], [0, 0, 0]];
  private readonly open: [number, number] = [1, 1];
  private readonly turned = new Matrix4();
  private readonly q = new Quaternion();
  private readonly headQ = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3();
  private readonly w = new Vector3();

  static make({ source, parts, owned = physicsOwned(source) }: DeformContext): EyesTool | null {
    const field = eyesField(source, parts, owned);
    if (!field) return null;
    const carried = field.sides.map(side => CarriedPart.of(source, side.bone, field.width));
    if (carried.some(part => !part)) return null;
    return new EyesTool(field, carried as [CarriedPart, CarriedPart], new LidReader(source));
  }

  private constructor(readonly field: EyesField, private readonly carried: readonly [CarriedPart, CarriedPart], lids: LidReader) {
    this.lids = lids;
    this.attribute = { name: 'shDeformEyes', size: 4, values: field.attribute, version: 1 };
    this.reach = field.reach;
    this.uniforms = { shDeformEyesShrink: { value: this.shrink } };
    SIDES.forEach((s, i) => { for (const key of ['pivot', 'swing', 'shiver', 'turn', 'iris', 'fwd'] as const) this.uniforms[`shDeformEyes${key[0].toUpperCase()}${key.slice(1)}${s}`] = { value: this.vec[key][i] }; });
  }

  configure(knobs: DeformKnobs): void { this.knobs = knobs.eyes; }

  update(frame: DeformFrame): boolean {
    if (!this.knobs.enabled && !this.drive.visible) { this.rest(); return false; }
    const { dt, head } = frame, face = frame.box;
    head.toWorld.decompose(this.p, this.headQ, this.s);
    const eyes = this.carried.map(part => part.now());
    for (const e of [0, 1] as const) {
      const eye = eyes[e];
      if (!eye) { this.gaze[e].fill(0); continue; }
      this.turned.multiplyMatrices(head.fromWorld, eye.toWorld).decompose(this.p, this.q, this.s);
      rotationVector(this.q.normalize(), this.gaze[e]);
    }
    const geometry = { carried: [this.field.sides[0].carried, this.field.sides[1].carried] as const, highlightRadius: [this.field.sides[0].highlightRadius, this.field.sides[1].highlightRadius] as const, irisRadius: [this.field.sides[0].irisRadius, this.field.sides[1].irisRadius] as const };
    this.drive.step({ dt, gaze: this.gaze, open: this.lids.read(this.open), sad: face?.sad ?? 0, surprise: face?.surprise ?? 0 },
      this.knobs.enabled ? this.knobs : null, geometry, [TRIAL_REACH, TRIAL_REACH]);
    const { shown } = this.drive, gain = frame.gain;
    for (const e of [0, 1] as const) {
      const eye = eyes[e], side = this.field.sides[e];
      if (!eye) { this.vec.swing[e].set(0, 0, 0); this.vec.shiver[e].set(0, 0, 0); this.vec.turn[e].set(0, 0, 0); continue; }
      this.vec.pivot[e].fromArray(side.pivot).applyMatrix4(eye.toWorld);
      this.vec.iris[e].fromArray(side.iris).applyMatrix4(eye.toWorld);
      this.vec.fwd[e].set(0, 0, 1).transformDirection(eye.toWorld);
      this.vec.swing[e].fromArray(shown.swing[e]).applyQuaternion(this.headQ).multiplyScalar(gain);
      this.vec.shiver[e].fromArray(shown.shiver[e]).multiplyScalar(head.worldWidth * gain).applyQuaternion(this.headQ);
      this.vec.turn[e].fromArray(shown.turn[e]).applyQuaternion(this.headQ).multiplyScalar(gain);
    }
    this.shrink.set(shown.shrink[0] * gain, shown.shrink[1] * gain);
    return this.drive.visible;
  }

  tryOut(_side: 1 | -1, keep = false): boolean {
    if (!this.knobs.enabled || this.drive.trial >= 0) return false;
    this.drive.start(keep);
    return true;
  }

  /** Hidden, another model, a hard cut: what is shown is zero at once, with no history (the next look starts from where the eyes are). */
  cut(drop: boolean): void {
    this.drive.cut(drop);
    for (const e of [0, 1]) { this.vec.swing[e].set(0, 0, 0); this.vec.shiver[e].set(0, 0, 0); this.vec.turn[e].set(0, 0, 0); }
    this.shrink.set(0, 0);
  }
  /** Off and eased away: exactly nothing, and no history (the next time on starts anew). */
  private rest(): void { this.cut(true); }

  state(): Record<string, number> { return { ...this.drive.state(), highlightLeft: this.field.sides[0].highlightPoints, highlightRight: this.field.sides[1].highlightPoints, irisLeft: this.field.sides[0].irisPoints, irisRight: this.field.sides[1].irisPoints }; }
}

export const EYES_KIND: DeformToolKind = {
  name: 'eyes',
  missing: ({ parts, source }) => !parts.head.part ? 'no-head' : !parts.eyes.part || source.bone('eyeLeft') < 0 || source.bone('eyeRight') < 0 ? 'no-eyes' : null,
  make: context => EyesTool.make(context),
};
