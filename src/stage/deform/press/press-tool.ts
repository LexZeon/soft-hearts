/**
 * Tool "press" (贴, docs/claude/2026-12-04-deform-press.md): a kiss, a hug or a close look brings her face to the screen, and what of it would
 * go through the screen's glass is pressed flat on it, spreading a little along it. Off unless its own switch is on.
 *
 * One number does both halves: `PressNow.depth`, how much closer than usual the director brought her face now (src/unbound/director/
 * close-target.ts asks `reach()` of this tool through her figure, and asks it no more than the camera guard leaves). The glass is put `depth`
 * in front of her face's frontmost skin as it is now (press-shape.ts frontOf): her skin then ends where it would have been without the press, so
 * it never comes nearer the camera than it did before. Off, or on a model whose face was not found, `reach()` is 0: the stop is as before and
 * nothing is drawn differently.
 *
 * Tier 'held' (it has its own limit: never more than `depth`, which is never more than the setting). Depth 'before': the pushed skin is
 * counted where it was, so what lies under it (her teeth, the inside of her eyes) never comes through. It reads where her head is and the
 * camera, never writes a bone, a morph, an event or a file.
 */
import { Vector3, Vector4, type Camera } from 'three';
import { defaultDeformKnobs, type DeformKnobs, type PressKnobs } from '../../../../shared/stage/deform-tuning';
import { springTo } from '../grab/grab-spring';
import { physicsOwned } from '../owned';
import type { PartWeights } from '../parts/types';
import type { DeformContext, DeformFrame, DeformTool, DeformToolKind } from '../tool';
import { PRESS_SLACK, SPREAD_CORE, allowedDepth, edgeOf, frontOf } from './press-shape';
import { pressField, type PressField } from './press-field';
import { PRESS_FOG } from './press-fog';

/** What the director asks this frame: how much closer than usual her face is (world units), and the camera that sees her. */
export interface PressNow { readonly depth: number; readonly camera: Camera | null }

/** How the pressed depth follows what is asked (exact spring: 30, 60 and 144 frames a second show the same). */
const FOLLOW = { hz: 6, damping: 1 };
/** 「试一下」: she leans in, holds her face to the glass, leans back (s); how far she leans (rad, the figure adds it to her upper body). */
export const PRESS_TRIAL = Object.freeze({ inS: 0.8, holdS: 1.4, outS: 0.8, leanRad: 0.14 });
/** The contact centre glides over this much of her head's width when another place becomes the frontmost. */
const CENTRE_SOFT = 0.01;
/** Less than this much closer allowed (head widths, about 1.7 mm) is no press: none, eased in up to twice it. */
export const LEAST_CLOSER = 0.01;

/** The shader's lines (press-shape.ts flatOf and pressMove, line for line). */
const DECLARE = `uniform vec4 shDeformPressGlass;
uniform vec4 shDeformPressSize;
uniform vec3 shDeformPressAt;
float shDeformPressRamp(float x, float a, float b) {
  float l = b - a;
  if (x <= a) return 0.0;
  if (x >= b) return 0.5 * l + (x - b);
  float t = (x - a) / l;
  return l * t * t * t * t * (t * (t - 3.0) + 2.5);
}`;
const BODY = `      if (shDeformPress > 0.0 && shDeformPressSize.x > 0.0) {
        vec3 shDeformPressP = (modelMatrix * vec4(shDeformBase, 1.0)).xyz;
        float shDeformPressPen = dot(shDeformPressGlass.xyz, shDeformPressP) - shDeformPressGlass.w;
        float shDeformPressFlat = shDeformPress * (shDeformPressRamp(shDeformPressPen, -shDeformPressSize.y, shDeformPressSize.y)
          - shDeformPressRamp(shDeformPressPen, shDeformPressSize.x - shDeformPressSize.y, shDeformPressSize.x + shDeformPressSize.y));
        vec3 shDeformPressSide = shDeformPressP - shDeformPressAt;
        shDeformPressSide -= dot(shDeformPressSide, shDeformPressGlass.xyz) * shDeformPressGlass.xyz;
        shDeformMove += -shDeformPressGlass.xyz * shDeformPressFlat
          + shDeformPressSide * (shDeformPressSize.z * shDeformPressFlat * inversesqrt(dot(shDeformPressSide, shDeformPressSide) + shDeformPressSize.w * shDeformPressSize.w));
      }`;

export class PressTool implements DeformTool {
  readonly name = 'press';
  readonly tier = 'held';
  readonly depth = 'before';
  readonly declare = DECLARE;
  readonly body = BODY;
  /** glass: toward the viewer (xyz) and where the plane is along it (w); size: depth, the corner's rounding, spread, the spread's core; at: the contact centre (all world). */
  readonly uniforms: { shDeformPressGlass: { value: Vector4 }; shDeformPressSize: { value: Vector4 }; shDeformPressAt: { value: Vector3 } } = {
    shDeformPressGlass: { value: new Vector4(0, 0, 1, 0) }, shDeformPressSize: { value: new Vector4() }, shDeformPressAt: { value: new Vector3() } };
  readonly attribute: { name: string; size: 1; values: (Float32Array | null)[]; version: number };
  readonly reach: PartWeights;
  private knobs: PressKnobs = defaultDeformKnobs().press;
  /** The depth shown (world units) and its speed, and what was asked last frame. */
  private shown = 0;
  private speed = 0;
  private asked = 0;
  /** Cut since the last frame: the spring does not step this frame (it starts from zero, eased). */
  private fresh = false;
  private trial: { time: number; keep: boolean } | null = null;
  private worldWidth = 0;
  private readonly points: Float32Array;
  private readonly world: Float32Array;
  private readonly along: Float32Array;
  /** How much closer her face may come as it is turned now (world units; press-shape.ts allowedDepth); 0 until measured. */
  private allowed = 0;
  private readonly toward = [0, 0, 1];
  private readonly up = [0, 1, 0];
  /** Counts hard cuts (cut()): the glass fog (press-fog.ts) is wiped when it changes. */
  private cuts = 0;
  private readonly at = [0, 0, 0];
  private readonly v = new Vector3();
  private readonly w = new Vector3();

  static make({ source, owned = physicsOwned(source) }: DeformContext): PressTool | null {
    const field = pressField(source, owned);
    return field ? new PressTool(field) : null;
  }

  private constructor(readonly field: PressField) {
    this.attribute = { name: 'shDeformPress', size: 1, values: field.weights, version: 1 };
    this.reach = field.weights;
    this.points = field.points;
    this.world = new Float32Array(field.points.length);
    this.along = new Float32Array(field.pointWeights.length);
  }

  configure(knobs: DeformKnobs): void { this.knobs = knobs.press; }

  update(frame: DeformFrame): boolean {
    const { dt, head } = frame;
    this.worldWidth = head.worldWidth;
    const press = frame.press ?? null, setting = this.knobs.enabled ? this.knobs.amount * head.worldWidth : 0;
    // Where her face's front is now, seen from the camera, and how much closer it may come (measured while the press is on or still shows).
    const front = setting > 0 || this.shown > 0 ? this.measure(head, press?.camera ?? null) : -Infinity;
    const limit = setting > 0 ? this.closer() : 0;
    let level = 0;
    const trial = this.trial;
    if (trial) {
      trial.time += dt;
      level = trialLevel(trial.time, trial.keep);
      if (!trial.keep && trial.time >= PRESS_TRIAL.inS + PRESS_TRIAL.holdS + PRESS_TRIAL.outS) this.trial = null;
      if (!this.knobs.enabled) this.trial = null;
    }
    const asked = Number.isFinite(press?.depth) ? Math.max(0, Math.min(limit, press!.depth)) : 0;
    const goal = Math.max(asked, level * limit);
    // Right after a cut (a hard cut, hidden, a pause longer than the layer's step) the spring starts from zero next frame: a long dt never jumps it in.
    const step = this.fresh ? 0 : dt;
    this.fresh = false;
    if (step > 0) { [this.shown, this.speed] = springTo(this.shown, this.speed, this.asked, goal, FOLLOW, step); this.asked = goal; }
    else if (!(this.shown > 0)) this.asked = goal;
    if (this.shown < 1e-5 * head.worldWidth && Math.abs(this.speed) < 1e-3 * head.worldWidth && goal === 0) { this.shown = 0; this.speed = 0; }
    // Never more than the setting allows now (switched off: what shows eases away from where it is).
    const depth = Math.max(0, limit > 0 ? Math.min(limit, this.shown) : this.shown) * frame.gain;
    const size = this.uniforms.shDeformPressSize.value;
    if (!(depth > 0) || !Number.isFinite(front)) { size.set(0, 0, 0, 0); return goal > 0; }
    this.uniforms.shDeformPressGlass.value.set(this.toward[0], this.toward[1], this.toward[2], front - depth);
    this.uniforms.shDeformPressAt.value.set(this.at[0], this.at[1], this.at[2]);
    size.set(depth, edgeOf(depth, head.worldWidth), this.knobs.spread, SPREAD_CORE * head.worldWidth);
    return true;
  }

  /**
   * Her face's sample points as her head carries them now, seen along `toward` (from the camera's own view, square to the screen; without a
   * camera, her face's own front): the frontmost (returned), the contact centre (`at`), and how much closer she may come (`allowed`, world units).
   */
  private measure(head: DeformFrame['head'], camera: Camera | null): number {
    if (camera) { camera.updateMatrixWorld(); this.v.setFromMatrixColumn(camera.matrixWorld, 2).normalize(); }
    else this.v.setFromMatrixColumn(head.toWorld, 2).normalize();
    this.toward[0] = this.v.x; this.toward[1] = this.v.y; this.toward[2] = this.v.z;
    if (camera) this.v.setFromMatrixColumn(camera.matrixWorld, 1).normalize(); else this.v.setFromMatrixColumn(head.toWorld, 1).normalize();
    this.up[0] = this.v.x; this.up[1] = this.v.y; this.up[2] = this.v.z;
    const p = this.points, out = this.world, along = this.along;
    for (let i = 0; i < p.length; i += 3) {
      this.w.set(p[i], p[i + 1], p[i + 2]).applyMatrix4(head.toWorld); out[i] = this.w.x; out[i + 1] = this.w.y; out[i + 2] = this.w.z;
      along[i / 3] = this.w.x * this.toward[0] + this.w.y * this.toward[1] + this.w.z * this.toward[2];
    }
    const front = frontOf(out, this.toward, CENTRE_SOFT * head.worldWidth, this.at);
    this.allowed = Number.isFinite(front) ? allowedDepth(along, this.field.pointWeights, front, PRESS_SLACK * head.worldWidth) : 0;
    return front;
  }

  /** How much closer her face may come now (world units): what the setting says, less where a part of her face that is not pressed (her eyes) would come nearer. */
  closer(): number {
    if (!this.knobs.enabled) return 0;
    // A millimetre or two is no press at all (a hug turns her face so far that the corner of her eye leads): then none, eased in above that.
    const least = LEAST_CLOSER * this.worldWidth, u = Math.min(1, Math.max(0, (this.allowed - least) / least));
    return Math.min(this.knobs.amount * this.worldWidth, this.allowed * u * u * (3 - 2 * u));
  }

  tryOut(_side: 1 | -1, keep = false): boolean {
    if (!this.knobs.enabled || this.trial) return false;
    this.trial = { time: 0, keep };
    return true;
  }
  /** Her lean toward the screen in a 「试一下」 (rad, forward): her figure adds it to her upper body; the layer writes no bone. */
  trialLean(): number { return this.trial ? PRESS_TRIAL.leanRad * trialLevel(this.trial.time, this.trial.keep) : 0; }

  cut(drop: boolean): void {
    if (drop) this.trial = null;
    this.shown = 0; this.speed = 0; this.asked = 0; this.fresh = true; this.cuts++;
    this.uniforms.shDeformPressSize.value.set(0, 0, 0, 0);
  }

  /**
   * Where the glass fog (press-fog.ts, drawn by the window) forms: in front of her nose and mouth (the contact centre, a little below it along the
   * camera's up), only while a press really shows (a kiss, or the 「试一下」): null otherwise, and always for a hug (it never presses). World units.
   * `epoch` changes at every hard cut. `share`: how much closer she came, in head widths.
   */
  fog(): { epoch: number; spot: { at: readonly number[]; width: number; share: number } | null } {
    const width = this.worldWidth, depth = this.uniforms.shDeformPressSize.value.x;
    if (!(width > 0) || !(depth >= LEAST_CLOSER * width)) return { epoch: this.cuts, spot: null };
    const down = PRESS_FOG.down * width;
    return { epoch: this.cuts, spot: { at: [this.at[0] - this.up[0] * down, this.at[1] - this.up[1] * down, this.at[2] - this.up[2] * down], width, share: depth / width } };
  }

  /** For the lab and tests: the depth shown and asked as a share of her head's width, the glass's place, and whether a trial is on. */
  state(): Record<string, number> {
    const width = Math.max(1e-12, this.worldWidth);
    return { depth: this.uniforms.shDeformPressSize.value.x / width, shown: this.shown / width, asked: this.asked / width, allowed: Math.min(1, this.allowed / width),
      glass: this.uniforms.shDeformPressGlass.value.w, trial: this.trial ? 1 : 0 };
  }
}

/** 0..1 through a 「试一下」 at `t` s: in, held, out (quintic both ways). */
export function trialLevel(t: number, keep = false): number {
  const { inS, holdS, outS } = PRESS_TRIAL, q = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (x * (x * 6 - 15) + 10); };
  if (t < inS) return q(t / inS);
  if (keep || t < inS + holdS) return 1;
  return 1 - q((t - inS - holdS) / outS);
}

export const PRESS_KIND: DeformToolKind = {
  name: 'press',
  missing: ({ parts }) => !parts.head.part ? 'no-head' : null,
  make: context => PressTool.make(context),
};
