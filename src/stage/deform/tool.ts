/**
 * What a tool of the soft layer is (README.md says how to add one). Types only, plus the frame it reads.
 *
 * Space: a tool adds to `shDeformMove`, a vector in the world (scene units), after skinning and after the jelly; soft-layer.ts limits the sum
 * of every tool and the jelly in one place. A tool never sees or writes a bone, a morph weight, an event or a file.
 */
import type { Camera, IUniform, Matrix4, Vector3 } from 'three';
import type { DeformReason } from '../../../shared/stage/deform-settings';
import type { DeformKnobs, DeformToolName } from '../../../shared/stage/deform-tuning';
import type { PartSource, PartWeights, ModelParts } from './parts/types';
import type { PuffInput } from './puff/puff-drive';
import type { BoxInput } from './box/box-drive';
import type { PressNow } from './press/press-tool';

/** Her head as posed this frame: a point of the model at rest (model space) → where the head carries it now (world). */
export interface HeadNow {
  readonly toWorld: Matrix4;
  readonly fromWorld: Matrix4;
  /** Model units, and the same in the world. */
  readonly width: number;
  readonly worldWidth: number;
}
/** The canvas she is drawn on (CSS px) and the camera that draws her. */
export interface DeformView { readonly camera: Camera; readonly width: number; readonly height: number }

/** Where in the cheek's ellipse a pinch was pressed (src/mood/CheekPinch.ts CheekSpot): frozen, one object per press. */
export interface PinchSpot { readonly x: number; readonly y: number; readonly u: number; readonly v: number; readonly width: number }
/** The pinch the touch input reports now (read only): how far the hand is from the press, in the spot's frozen head widths, y down. */
export interface PinchNow { readonly pinching: boolean; readonly x: number; readonly y: number; readonly spot?: PinchSpot | null }

/**
 * Your hand on her body (src/unbound/figure-soft.ts): one `grip` per press, and where the hand is on the canvas now (CSS px of `frame.view`).
 * A tool that holds that grip reads where its spot is AS THE BONES CARRY IT NOW (the pull's own bones included, spot/skin-pick.ts): what the
 * bones have already gone toward the hand is thereby out of what is left, and the soft part takes only what is left.
 */
export interface PullNow { readonly grip: object; readonly x: number; readonly y: number }
/** A press on her that a tool may take: where on the canvas, and how strong a plain press dents (the touch strength knob, 0: not). */
export interface SoftPress { readonly grip: object; readonly view: DeformView; readonly x: number; readonly y: number; readonly strength: number }

/** What a frame gives the tools. Everything is already final: the pose as drawn, the pinch as judged. */
export interface DeformFrame {
  readonly dt: number;
  /** 0..1: the soft layer easing in and out (its switch); a tool multiplies what it shows by this. */
  readonly gain: number;
  readonly head: HeadNow;
  readonly view: DeformView | null;
  readonly pinch: PinchNow | null;
  /** Kept for the tools to come, null until something hands them over: her breath's own oscillator, her head's angular acceleration (rad/s², world). */
  readonly breath: number | null;
  readonly headSpin: Vector3 | null;
  /** The press on her body that a tool took and that is still held (null: none). */
  readonly pull: PullNow | null;
  /** What her face is doing that swells the cheeks (puff/puff-drive.ts): read only, null when nothing hands it over. */
  readonly puff: PuffInput | null;
  /** What her face and body are doing that gives the boxes a shape (box/box-drive.ts): read only, null when nothing hands it over. */
  readonly box: BoxInput | null;
  /** How much closer than usual a kiss, a hug or a close look brought her face now, and the camera (press/press-tool.ts): read only, null: none. */
  readonly press?: PressNow | null;
}

/** `owned`: per vertex how much of it a physics part moves (hair, skirt, chest), switched on or not (owned.ts): a tool leaves that share alone. */
export interface DeformContext { readonly source: PartSource; readonly parts: ModelParts; readonly owned?: PartWeights }

/**
 * Which limit a tool is under. 'acted': what she does on purpose for a moment (the puff); all of these together stay within ACTED_LIMIT.
 * 'always': it moves by itself; all of these together stay within ALWAYS_LIMIT of her head (what she is touched,
 * kissed and framed by never sees the soft layer). 'held': only while a hand is on her; the tool keeps its own limit. The total limit is over both.
 */
export type DeformTier = 'always' | 'acted' | 'held';

export interface DeformTool {
  /** In the cache key and as the prefix of everything it declares in the shader (`shDeform<Name>…`). */
  readonly name: DeformToolName;
  readonly tier: DeformTier;
  /**
   * GLSL declarations (its uniforms; the attribute is declared by the layer) and the body: adds to `vec3 shDeformMove`, may read its own names and
   * `vec3 shDeformBase` (where skinning put the vertex, the mesh's space) only.
   */
  readonly declare: string;
  readonly body: string;
  /** One object per tool for its whole life: values change, the object never does (no recompile, see soft-shader.ts). */
  readonly uniforms: Readonly<Record<string, IUniform>>;
  /** One vertex attribute, filled by the tool: an array per PartSource.meshes entry (null: none of that mesh). */
  readonly attribute: { readonly name: string; readonly size: 1 | 2 | 3 | 4; readonly values: readonly (Float32Array | null)[]; version: number };
  /** Where it can move anything at all (which meshes and materials get the patch, and which programs are compiled ahead). */
  readonly reach: PartWeights;
  /** Its reach is most of her: only the materials that draw a vertex its attribute holds now get the patch. */
  readonly local?: boolean;
  /**
   * Where a moved vertex is counted in depth. 'behind': a little farther than it is drawn (a cheek pulled out stays behind the side locks).
   * 'before': never farther than it was (cloth pushed in stays in front of what is under it). Absent: where it is.
   */
  readonly depth?: 'behind' | 'before';
  configure(knobs: DeformKnobs): void;
  /** A press on her, between two frames (her pose is the drawn one): true when this tool takes it (nothing else may then answer it). */
  takePress?(press: SoftPress): boolean;
  /** The spot tool only: how far (CSS px on `view`) a hand dragged from the press goes before the soft piece reaches its limit, for the press `grip` took; null: it holds nothing for that grip. */
  span?(grip: object, view: DeformView): number | null;
  /** One frame. True while anything of it shows (or is about to: it may ask for the patch a frame early). */
  update(frame: DeformFrame): boolean;
  /** Hidden, another model, a hard cut: zero at once, no impulse. `drop`: what is held is forgotten too. */
  cut(drop: boolean): void;
  /** She does it by herself once (no hand, no event, no reward); `keep`: until told otherwise (the frame-time comparison). False: it cannot. */
  tryOut(side: 1 | -1, keep?: boolean): boolean;
  /** A tap on her cheek (no pinch): a small give that rings back; only the grab tool has it. */
  poke?(side: 1 | -1): boolean;
  /** A turn of her head the tool asks for while she shows it off by herself (rad, + her left): her figure adds it to her pose, the layer writes no bone. */
  trialTurn?(): number;
  /** A lean of her upper body toward the screen the tool asks for while she shows it off by herself (rad, forward): added by her figure, like trialTurn. */
  trialLean?(): number;
  /** The press only: how much closer than usual her face may come now (world units; 0: none), for the director (soft-layer.ts pressReach). */
  closer?(): number;
  /** The press only: where the glass fog forms (press-tool.ts fog), for the window that draws it (soft-layer.ts pressFog). */
  fog?(): { epoch: number; spot: { at: readonly number[]; width: number; share: number } | null };
  /** For the lab and tests. */
  state(): Record<string, number>;
  /** The pinch tool only: how far the hand dragged in the pinch now or last pressed, 0–1 (dragStrength; null: it is off). Read while held (steps) and at the release. */
  strength?(): number | null;
}

/** A tool as it is registered: what a model has not got for it (null: it has everything), and the tool for a model (null: it found no place to work). */
export interface DeformToolKind {
  readonly name: DeformToolName;
  missing(context: DeformContext): DeformReason | null;
  make(context: DeformContext): DeformTool | null;
}
