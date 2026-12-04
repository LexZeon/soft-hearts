/**
 * Tool "box" (the soft layer's 盒, docs/claude/2026-12-01-deform-box.md): two soft boxes, on her head and on her rib cage (box-field.ts says
 * where, box-drive.ts what moves them). It moves by itself (tier 'always': all such tools together stay within 3% of her head's width).
 *
 * It reads how her head and chest are posed (their bones, read only), her body's breath and what her face shows, and never writes a bone, a
 * morph, an event or a file. The vertex data is one four-number attribute made once; a frame changes a few uniforms. While it is on it always
 * shows (she breathes), so its materials keep their stage; off, everything eases away and goes.
 */
import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';
import { defaultDeformKnobs, type BoxKnobs, type DeformKnobs } from '../../../../shared/stage/deform-tuning';
import { physicsOwned } from '../owned';
import type { PartWeights } from '../parts/types';
import { CarriedPart } from '../space';
import type { DeformContext, DeformFrame, DeformTool, DeformToolKind, HeadNow } from '../tool';
import { BoxDrive, STILL_FACE, trialTurn } from './box-drive';
import { ALWAYS_LIMIT } from '../../../../shared/stage/deform-tuning';
import { PinnedThings, type PinnedPorts } from './pinned';
import { FACE_SHARE, boxField, boxMove, type BoxField, type BoxFrame, type BoxShown } from './box-field';

/** A turn faster than this (rad/s) is a cut, not motion. */
const MAX_TURN_RATE = 20;

const DECLARE = `uniform mat4 shDeformBoxHead;
uniform mat3 shDeformBoxHeadOut;
uniform mat4 shDeformBoxBody;
uniform mat3 shDeformBoxBodyOut;
uniform vec3 shDeformBoxTurn;
uniform vec3 shDeformBoxMove;
uniform vec3 shDeformBoxCrown;
uniform vec3 shDeformBoxTwist;
uniform vec3 shDeformBoxShoulder;
uniform vec3 shDeformBoxChest;
uniform float shDeformBoxLine;`;
/** box-field.ts boxMove, line for line; the point is where skinning put it, so a hand or hair that moved has the box's motion where it is now. */
const BODY = `      vec3 shDeformBoxAt = (modelMatrix * vec4(shDeformBase, 1.0)).xyz;
      if (shDeformBox.x > 0.0) {
        vec3 shDeformBoxQ = (shDeformBoxHead * vec4(shDeformBoxAt, 1.0)).xyz;
        vec3 shDeformBoxT = cross(shDeformBoxTurn, shDeformBoxQ);
        shDeformMove += shDeformBoxHeadOut * (shDeformBox.x * (${FACE_SHARE.toFixed(4)} * shDeformBoxT + shDeformBoxMove) + shDeformBox.y * (${(1 - FACE_SHARE).toFixed(4)} * shDeformBoxT + shDeformBoxCrown));
      }
      if (shDeformBox.z > 0.0) {
        vec3 shDeformBoxQ = (shDeformBoxBody * vec4(shDeformBoxAt, 1.0)).xyz;
        shDeformMove += shDeformBoxBodyOut * (shDeformBox.z * (cross(shDeformBoxTwist, shDeformBoxQ) + smoothstep(0.0, shDeformBoxLine, shDeformBoxQ.y) * shDeformBoxShoulder) + shDeformBox.w * shDeformBoxChest);
      }`;

/** One box as it is posed: the world into its coordinates (head widths from its pivot) and back, and how it turned since the last frame. */
class PosedBox {
  readonly into = new Matrix4();
  readonly out = new Matrix3();
  readonly turned = [0, 0, 0];
  private readonly toBox: Matrix4;
  private readonly now = new Quaternion();
  private readonly last = new Quaternion();
  private readonly step = new Quaternion();
  private readonly spot = new Vector3();
  private readonly size = new Vector3();
  private has = false;

  constructor(frame: BoxFrame, private readonly scale: number) {
    const width = scale;
    this.toBox = new Matrix4().makeScale(1 / width, 1 / width, 1 / width).multiply(new Matrix4().makeTranslation(-frame.pivot[0], -frame.pivot[1], -frame.pivot[2]));
  }

  forget(): void { this.has = false; }
  read(head: HeadNow, dt: number): void {
    this.into.multiplyMatrices(this.toBox, head.fromWorld);
    this.out.setFromMatrix4(head.toWorld).multiplyScalar(this.scale);
    head.toWorld.decompose(this.spot, this.now, this.size);
    this.turned.fill(0);
    if (this.has && dt > 0) {
      this.step.copy(this.last).invert().multiply(this.now); // in its own axes
      const sign = this.step.w < 0 ? -1 : 1, s = Math.hypot(this.step.x, this.step.y, this.step.z), angle = 2 * Math.atan2(s, this.step.w * sign);
      const k = (s > 1e-9 ? angle / s : 2) * sign;
      if (angle <= MAX_TURN_RATE * dt) { this.turned[0] = this.step.x * k; this.turned[1] = this.step.y * k; this.turned[2] = this.step.z * k; }
    }
    if (dt > 0 || !this.has) { this.last.copy(this.now); this.has = true; }
  }
}

export class BoxTool implements DeformTool {
  readonly name = 'box';
  readonly tier = 'always';
  readonly declare = DECLARE;
  readonly body = BODY;
  readonly uniforms: Record<string, { value: Matrix3 | Matrix4 | Vector3 | number }>;
  readonly attribute: { name: string; size: 4; values: (Float32Array | null)[]; version: number };
  readonly reach: PartWeights;
  readonly drive = new BoxDrive();
  private readonly head: PosedBox;
  private readonly chest: PosedBox | null;
  private readonly vectors: readonly [Vector3, keyof BoxShown][];
  private knobs: BoxKnobs = defaultDeformKnobs().box;

  static make({ source, parts, owned = physicsOwned(source) }: DeformContext): BoxTool | null {
    const field = boxField(source, parts, owned);
    if (!field) return null;
    const carried = field.body ? CarriedPart.of(source, field.body.bone, field.width) : null;
    return new BoxTool(field, carried, new PinnedThings(source, field));
  }

  private constructor(readonly field: BoxField, private readonly carried: CarriedPart | null, readonly pinned: PinnedThings) {
    this.attribute = { name: 'shDeformBox', size: 4, values: field.attribute, version: 1 };
    this.reach = field.reach;
    this.head = new PosedBox(field.head, field.width);
    this.chest = field.body && carried ? new PosedBox(field.body, field.width) : null;
    this.vectors = (['turn', 'move', 'crown', 'twist', 'shoulder', 'chest'] as const).map(name => [new Vector3(), name] as const);
    this.uniforms = { shDeformBoxHead: { value: this.head.into }, shDeformBoxHeadOut: { value: this.head.out },
      shDeformBoxBody: { value: this.chest?.into ?? new Matrix4() }, shDeformBoxBodyOut: { value: this.chest?.out ?? new Matrix3() }, shDeformBoxLine: { value: field.shoulder } };
    for (const [vector, name] of this.vectors) this.uniforms[`shDeformBox${name[0].toUpperCase()}${name.slice(1)}`] = { value: vector };
  }

  configure(knobs: DeformKnobs): void { this.knobs = knobs.box; }

  update(frame: DeformFrame): boolean {
    if (!this.knobs.enabled && !this.drive.visible) { this.rest(); return false; }
    const { dt, head } = frame, chest = this.chest ? this.carried!.now() : null, box = frame.box ?? null;
    this.head.read(head, dt);
    if (chest) this.chest!.read(chest, dt);
    this.drive.step({ dt, head: this.head.turned, chest: chest ? this.chest!.turned : [0, 0, 0], breath: frame.breath, face: box ?? STILL_FACE, lift: (box?.lift ?? 0) / head.worldWidth },
      this.knobs.enabled ? this.knobs : null);
    const { shown } = this.drive, body = chest ? frame.gain : 0; // a chest that cannot be read this frame: its box is still
    for (const [vector, name] of this.vectors) vector.fromArray(shown[name]).multiplyScalar(name === 'turn' || name === 'move' || name === 'crown' ? frame.gain : body);
    this.cap = ALWAYS_LIMIT * head.worldWidth;
    if (this.drive.visible) this.pinned.update(this.ports); else this.pinned.release();
    return this.drive.visible;
  }
  private cap = 1;
  private readonly q = new Vector3();
  private readonly b = new Vector3();
  /** What the shader does, for the things pinned on her (pinned.ts). */
  private readonly ports: PinnedPorts = {
    rest: (world, onHead, out) => {
      const box = onHead || !this.chest ? this.head : this.chest, frame = onHead || !this.chest ? this.field.head : this.field.body!;
      return out.copy(world).applyMatrix4(box.into).multiplyScalar(this.field.width).add(this.b.fromArray(frame.pivot));
    },
    move: (world, weights, out) => {
      this.q.copy(world).applyMatrix4(this.head.into); if (this.chest) this.b.copy(world).applyMatrix4(this.chest.into); else this.b.set(0, 0, 0);
      const now = {} as { -readonly [K in keyof BoxShown]: number[] };
      for (const [vector, name] of this.vectors) now[name] = vector.toArray();
      const d = boxMove(weights, this.q.toArray(), this.b.toArray(), this.field.shoulder, now);
      out.fromArray(d.head).applyMatrix3(this.head.out);
      if (this.chest) out.add(this.b.fromArray(d.body).applyMatrix3(this.chest.out));
      const size = out.length();
      return size > 0 ? out.multiplyScalar(this.cap * Math.tanh(size / this.cap) / size) : out; // the small limit, as the layer holds the sum to it
    },
  };

  tryOut(_side: 1 | -1, keep = false): boolean {
    if (!this.knobs.enabled || this.drive.trial >= 0) return false;
    this.drive.start(keep);
    return true;
  }

  trialTurn(): number { return trialTurn(this.drive.trial); }

  cut(drop: boolean): void { this.drive.cut(drop); this.head.forget(); this.chest?.forget(); if (drop) this.pinned.release(); }
  /** Off and eased away: exactly nothing, and no history (the next time on starts anew). */
  private rest(): void { this.cut(true); for (const [vector] of this.vectors) vector.set(0, 0, 0); }

  state(): Record<string, number> { return { ...this.drive.state(), body: this.chest ? 1 : 0, pinned: this.pinned.count }; }
}

export const BOX_KIND: DeformToolKind = {
  name: 'box',
  missing: ({ parts }) => !parts.head.part ? 'no-head' : null,
  make: context => BoxTool.make(context),
};
