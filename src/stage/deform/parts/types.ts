/**
 * The soft layer (I-238 + I-256, docs/claude/2026-11-30-i256-i238-soft-layer-plan.md): what the parts of a model look like to it.
 * This file is the contract between the two halves: `parts/` finds the parts (reads the model once, changes nothing), the rest of
 * `src/stage/deform/` moves vertices with them. Types only.
 *
 * Space: "model space" is the local space of `PartSource.root` in the rest (bind) pose. Her front is +z, up +y, her left +x
 * (shared/foundation/universal-skeleton.ts). MMD: root is the mesh; VRM: root is the model's object.
 */
import type { Object3D, SkinnedMesh } from 'three';
import type { StandardBone } from '../../../../shared/foundation/universal-skeleton';

export type Xyz = readonly [number, number, number];

export interface PartBone {
  readonly name: string;
  /** Index in PartSource.bones, -1 for a root. */
  readonly parent: number;
  readonly rest: Xyz;
  readonly standard: StandardBone | null;
  /** A physics part simulates it (MMD rigid bodies, VRM springs): hair, skirt, chest. */
  readonly physics: boolean;
}

/** One drawn mesh. Every array is per vertex of its own geometry, in that geometry's order. */
export interface PartMesh {
  readonly mesh: SkinnedMesh;
  readonly rest: Float32Array; // xyz, model space
  readonly bone: Uint16Array; // 4 per vertex, index into PartSource.bones
  readonly weight: Float32Array; // 4 per vertex, adding up to 1 (or all 0)
  /** Which vertices each material draws, by its name. */
  readonly materials: readonly { readonly name: string; readonly vertices: Uint32Array }[];
  /** Rest offsets of the morphs the parts need, by the model's own name (read only when asked for). */
  morph(name: string): Float32Array | null;
  readonly morphNames: readonly string[];
}

export interface PartSource {
  readonly format: 'mmd' | 'vrm';
  readonly root: Object3D;
  readonly meshes: readonly PartMesh[];
  readonly bones: readonly PartBone[];
  /** Standard bone → index in `bones`, or -1. */
  bone(slot: StandardBone): number;
}

/** A frame carried by one bone: where a tool works. Its x axis is her left at rest (+x), y up, z her front. */
export interface PartFrame {
  /** Index in PartSource.bones: the bone that carries it. */
  readonly bone: number;
  readonly origin: Xyz;
  readonly x: Xyz;
  readonly y: Xyz;
  readonly z: Xyz;
  /** The part's size in model units (a head: its width without the hair). */
  readonly size: number;
}

/** Per vertex how much of it belongs to a part (0..1), one array per PartSource.meshes entry; null: none of that mesh. */
export type PartWeights = readonly (Float32Array | null)[];

/** A part that was found, or why it was not. Unsure means not found: the model then stays exactly as it is. */
export type Found<T> = { readonly part: T; readonly sure: number; readonly why: string } | { readonly part: null; readonly sure: 0; readonly why: string };

export interface HeadPart {
  readonly frame: PartFrame;
  /** The neck joint: the head box is pinned there (rest, model space). */
  readonly neck: Xyz;
  /** All that the head carries: face, hair, ears, hair pins (1), fading to 0 down the neck. */
  readonly weights: PartWeights;
  /** Hair that hangs: how much later it follows (0 at the scalp, 1 at the tips). */
  readonly hang: PartWeights;
}
export interface CheekPart {
  readonly side: -1 | 1; // 1 her left
  readonly center: Xyz;
  readonly radius: number;
  /** The corner of the mouth on this side (rest, model space), found from the mouth's own shapes; none: not found (the puff then stays where the part's centre puts it). */
  readonly corner?: Xyz | null;
  /** What a pinch may move: the soft front of the face on this side; 0 at the eyes, brows, nose ridge, hair and past the chin. */
  readonly weights: PartWeights;
}
export interface TorsoPart { readonly frame: PartFrame; /** Rib cage and shoulders (1), fading to 0 at the belly, the neck and the arms. */ readonly weights: PartWeights }
/** A spot anywhere on her that a pull can take (sleeve, coat, hair, skirt): found when she is grabbed, from the vertex under the pointer. */
export interface SpotPart { readonly center: Xyz; readonly radius: number; readonly bone: number; readonly weights: PartWeights }
export interface EyePart { readonly side: -1 | 1; readonly center: Xyz; /** The highlight's own vertices. */ readonly highlight: PartWeights; readonly size: number }
/** Hair or cloth that no physics bone moves. */
export interface LoosePart { readonly kind: 'hair' | 'skirt' | 'cloth'; readonly frame: PartFrame; readonly weights: PartWeights; /** 0 where it is fixed, 1 at the free end. */ readonly hang: PartWeights }

export interface ModelParts {
  readonly head: Found<HeadPart>;
  readonly cheeks: Found<readonly CheekPart[]>;
  readonly torso: Found<TorsoPart>;
  readonly eyes: Found<readonly EyePart[]>;
  readonly loose: Found<readonly LoosePart[]>;
}
