/**
 * Tool "sway" (the soft layer's 晃, docs/claude/2026-12-04-deform-sway.md): hair that no physics bone carries trails her head a moment and
 * swings back. It moves by itself (tier 'always': together with the box and any other such tool it stays within 3% of her head's width, and
 * its own largest move is held under what its amount asks of that, sway-drive.ts).
 *
 * It reads where her head's joint is and how it is turned (read only: the figure's own bones) and nothing else; it writes no bone, no morph,
 * no event and no file. The vertex data is one number a vertex, made once; a frame changes three vectors. Off, everything eases away and goes.
 * Skirts and cloth are not here: what moves by itself never moves at the hips or under them (README.md).
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import { ALWAYS_LIMIT, defaultDeformKnobs, type DeformKnobs, type SwayKnobs } from '../../../../shared/stage/deform-tuning';
import { physicsOwned } from '../owned';
import type { PartWeights } from '../parts/types';
import type { DeformContext, DeformFrame, DeformTool, DeformToolKind } from '../tool';
import { MAX_TURN_RATE, SwayDrive, TRIAL_SECONDS, trialTurn } from './sway-drive';
import { swayField, type SwayField } from './sway-field';

/** A step this many head widths a second is a teleport, not motion. */
const MAX_HEAD_WIDTHS_PER_SECOND = 40;
/** The longest arm is taken a little longer than measured (a hair bone that is not rigid with the head). */
const ARM_MARGIN = 1.15;

const DECLARE = `uniform vec3 shDeformSwayLin;
uniform vec3 shDeformSwayRot;
uniform vec3 shDeformSwayPivot;`;
/** The point is where skinning put it, so hair that another bone moved has the swing where it is now. */
const BODY = `      vec3 shDeformSwayAt = (modelMatrix * vec4(shDeformBase, 1.0)).xyz;
      shDeformMove += shDeformSway * (shDeformSwayLin + cross(shDeformSwayRot, shDeformSwayAt - shDeformSwayPivot));`;

const cache = new WeakMap<object, SwayField | null>();
/** The field of this model's loose hair, made once for `missing` and `make` together (physics' share is the model's, so one per model; a caller that hands its own is not cached). */
function fieldOf({ source, parts, owned }: DeformContext): SwayField | null {
  if (owned) return swayField(source, parts, owned);
  if (!cache.has(parts)) cache.set(parts, swayField(source, parts, physicsOwned(source)));
  return cache.get(parts) ?? null;
}

export class SwayTool implements DeformTool {
  readonly name = 'sway';
  readonly tier = 'always';
  readonly local = true; // hair is a small part of her: only the materials that draw it get the patch
  readonly declare = DECLARE;
  readonly body = BODY;
  readonly uniforms: { shDeformSwayLin: { value: Vector3 }; shDeformSwayRot: { value: Vector3 }; shDeformSwayPivot: { value: Vector3 } };
  readonly attribute: { name: string; size: 1; values: (Float32Array | null)[]; version: number };
  readonly reach: PartWeights;
  readonly drive: SwayDrive;
  private knobs: SwayKnobs = defaultDeformKnobs().sway;
  private readonly now = new Quaternion();
  private readonly last = new Quaternion();
  private readonly step = new Quaternion();
  private readonly inverse = new Quaternion();
  private readonly spot = new Vector3();
  private readonly lastSpot = new Vector3();
  private readonly origin = new Vector3();
  private readonly scaled = new Vector3();
  private has = false;
  private trial = -1;
  private keep = false;
  private cap = 0;
  private arm = 0;
  private readonly posed = new Matrix4();
  private worldWidth = 1;

  static make(context: DeformContext, random?: () => number): SwayTool | null {
    const field = fieldOf(context);
    return field ? new SwayTool(field, random) : null;
  }

  constructor(readonly field: SwayField, random?: () => number) {
    this.attribute = { name: 'shDeformSway', size: 1, values: field.attribute, version: 1 };
    this.reach = field.reach;
    this.drive = new SwayDrive(random);
    this.uniforms = { shDeformSwayLin: { value: new Vector3() }, shDeformSwayRot: { value: new Vector3() }, shDeformSwayPivot: { value: new Vector3() } };
  }

  configure(knobs: DeformKnobs): void { this.knobs = knobs.sway; }

  update(frame: DeformFrame): boolean {
    const { dt, head } = frame, on = this.knobs.enabled;
    if (!on && !this.drive.visible) { this.rest(); return false; }
    this.spot.fromArray(this.field.pivot).applyMatrix4(head.toWorld);
    head.toWorld.decompose(this.origin, this.now, this.scaled); // only the turn is read from this; the joint's place is `spot`
    const move = [0, 0, 0], turn = [0, 0, 0];
    if (this.has && dt > 0) {
      const lastSpot = this.lastSpot;
      if (this.spot.distanceTo(lastSpot) > MAX_HEAD_WIDTHS_PER_SECOND * head.worldWidth * dt) this.drive.cut();
      else {
        move[0] = this.spot.x - lastSpot.x; move[1] = this.spot.y - lastSpot.y; move[2] = this.spot.z - lastSpot.z;
        this.step.copy(this.now).multiply(this.inverse.copy(this.last).invert()); // the turn in the world's axes
        const sign = this.step.w < 0 ? -1 : 1, s = Math.hypot(this.step.x, this.step.y, this.step.z), angle = 2 * Math.atan2(s, this.step.w * sign);
        if (angle <= MAX_TURN_RATE * dt) { const k = (s > 1e-9 ? angle / s : 2) * sign; turn[0] = this.step.x * k; turn[1] = this.step.y * k; turn[2] = this.step.z * k; }
        else {
          // T-713 (Codex C-520): a turn faster than any real head turn is a pose cut, like a teleport: the strand's lag belongs to the previous
          // pose. Both transforms are the same discontinuous sample, so the next frame starts from the new joint pose and this frame's translation is not injected either.
          this.drive.cut();
          move.fill(0);
        }
      }
    }
    if (dt > 0 || !this.has) { this.last.copy(this.now); this.lastSpot.copy(this.spot); this.has = true; }
    if (this.trial >= 0 && dt > 0) {
      this.trial += dt;
      if (!on) this.trial = -1;
      else if (this.trial >= TRIAL_SECONDS) this.trial = this.keep ? 0 : -1;
    }
    const scale = head.worldWidth / head.width;
    this.cap = ALWAYS_LIMIT * this.knobs.amount * head.worldWidth;
    this.arm = this.field.radius * scale * ARM_MARGIN; this.worldWidth = head.worldWidth; this.posed.copy(head.toWorld);
    this.drive.step({ dt, move, turn, arm: this.arm, limit: this.cap, width: head.worldWidth, on, spring: this.knobs.follow, drift: this.knobs.drift });
    const { lin, rot } = this.drive.shown;
    this.uniforms.shDeformSwayLin.value.fromArray(lin).multiplyScalar(frame.gain);
    this.uniforms.shDeformSwayRot.value.fromArray(rot).multiplyScalar(frame.gain);
    this.uniforms.shDeformSwayPivot.value.copy(this.spot);
    return this.drive.visible;
  }

  tryOut(_side: 1 | -1, keep = false): boolean {
    if (!this.knobs.enabled || this.trial >= 0) return false;
    this.trial = 0; this.keep = keep;
    return true;
  }
  trialTurn(): number { return trialTurn(this.trial); }

  cut(drop: boolean): void { this.drive.cut(); this.has = false; if (drop) this.trial = -1; }
  /** Off and eased away: exactly nothing, and no history (the next time on starts anew). */
  private rest(): void {
    this.cut(true);
    this.uniforms.shDeformSwayLin.value.set(0, 0, 0); this.uniforms.shDeformSwayRot.value.set(0, 0, 0);
  }

  /** For the lab, the look script and tests (never a frame): the cap, and the farthest any sampled point is drawn from where it is, as a share of her head's width (the shader's formula on the vectors as drawn). */
  state(): Record<string, number> {
    const lin = this.uniforms.shDeformSwayLin.value, rot = this.uniforms.shDeformSwayRot.value;
    let moved = 0;
    if (lin.lengthSq() + rot.lengthSq() > 0) {
      const e = this.posed.elements, s = this.field.sample;
      for (let i = 0; i < s.length; i += 4) {
        const x = e[0] * s[i + 1] + e[4] * s[i + 2] + e[8] * s[i + 3], y = e[1] * s[i + 1] + e[5] * s[i + 2] + e[9] * s[i + 3], z = e[2] * s[i + 1] + e[6] * s[i + 2] + e[10] * s[i + 3];
        moved = Math.max(moved, s[i] * Math.hypot(lin.x + rot.y * z - rot.z * y, lin.y + rot.z * x - rot.x * z, lin.z + rot.x * y - rot.y * x));
      }
    }
    return { ...this.drive.state(), cap: this.cap, arm: this.arm, trial: this.trial, moved: moved / this.worldWidth, points: this.field.sample.length / 4 };
  }
}

export const SWAY_KIND: DeformToolKind = {
  name: 'sway',
  missing: context => !context.parts.head.part ? 'no-head' : fieldOf(context) ? null : 'no-loose-hair',
  make: context => SwayTool.make(context),
};
