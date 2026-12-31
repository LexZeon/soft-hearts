/**
 * I-281 step 1: a loaded model's blink, made to stop where its lids meet (docs/claude/2026-12-05-one-close-eyes.md). Where they meet is
 * read off the model's own face (shared/behaviors/part-mix/lid-closing.ts); the blink's morph targets are then scaled in memory by that
 * weight, so a blink of 1 is exactly shut for every writer (her natural blinks, held and soft closures, a motion file's まばたき, a kiss) and
 * no lid sinks past the other. The file's bytes are not touched (like the textures' mipmaps, src/stage/model-adapter/vrm-texture-sampling.ts);
 * the share of a lid shape against the blink (I-280) is read off the scaled blink, so it follows by itself. Nothing is changed when the
 * point is not read (lidClosingPoint's null: no rim, unsure, too early, or the model already shuts at about 1).
 * I-281 step 2: a blink that sinks far past shut (read under LID_RESHAPE.reshapeBelow) is reshaped instead of scaled: its targets get the
 * new offsets lidReshape works out from the same eye openings (shared/behaviors/part-mix/lid-reshape.ts), in memory too. Where they cannot
 * be written back as they are (a mesh with two of the slot's targets bound, weights that differ, a target already changed) it is scaled as
 * step 1 does. With the 体检's 闭眼修整 off for this model (`asAuthored`; the owner, 12-06: "改成完全原样") nothing is changed at all:
 * the lids are only read (the row says what it found) and she closes her eyes as the file has them.
 *
 * Called once per load by loadFigureBody (./figure-body.ts), the one way the companion window and full screen load her body: an MMD model's
 * blink morph, or a VRM's blink expression binds (every face mesh they move, read side by side); the two winks the same way, each on its
 * own (a wink is the same lid on one side). A target already scaled (a wink bound to the blink's own morph) is never scaled twice.
 * I-281 step 3: only a lid morph's own normal offsets are rewritten (ownNormal). three's glTF loader hands a target written without normals
 * the mesh's base normal attribute itself, the same object for every such target (a VRoid face's iris, skin, whites and lashes): that is her
 * face's own normals, never rewritten, and no reason to scale the next lid morph instead of reshaping it (One's winks were scaled so).
 */
import type { BufferAttribute, BufferGeometry, InterleavedBufferAttribute } from 'three';
import { MORPH_ALIASES, type MorphSlot } from '../../../shared/foundation/universal-skeleton';
import { readLids, type LidClosing } from '../../../shared/behaviors/part-mix/lid-closing';
import { LID_RESHAPE, reshapeLids } from '../../../shared/behaviors/part-mix/lid-reshape';

/** The blink morph's names tried first on an MMD model, exactly (the intent layer's blink cue, src/unbound/intent-layer.ts). */
// ui-zh-ok: the models' own morph names, not interface text
export const BLINK_MORPH_NAMES: readonly string[] = ['まばたき', 'eyeBlink', '瞬き', 'blink', 'Blink'];

/** One morph target the blink moves, as a VRM expression binds it (an MMD model: its blink morph, weight 1). */
export interface BlinkBind { readonly mesh: { readonly geometry: BufferGeometry }; readonly index: number; readonly weight: number }

type Attribute = BufferAttribute | InterleavedBufferAttribute;

/** The lid morphs made to stop where the lids meet: the blink and the two winks. */
export const LID_SLOTS = ['blink', 'blinkLeft', 'blinkRight'] as const satisfies readonly MorphSlot[];
export type LidSlot = (typeof LID_SLOTS)[number];

/** A lid morph of an MMD mesh as the intent layer finds it: for the blink an exact name first; then the slot's aliases (any case). */
export function mmdLidBinds(mesh: { readonly geometry: BufferGeometry; readonly morphTargetDictionary?: Record<string, number> }, slot: MorphSlot): BlinkBind[] {
  const dictionary = mesh.morphTargetDictionary ?? {}, keys = Object.keys(dictionary);
  const exact = slot === 'blink' ? BLINK_MORPH_NAMES.find(name => dictionary[name] !== undefined) : undefined;
  let index = exact !== undefined ? dictionary[exact] : undefined;
  if (index === undefined) for (const alias of MORPH_ALIASES[slot]) { const key = keys.find(k => k.toLowerCase() === alias.toLowerCase()); if (key) { index = dictionary[key]; break; } }
  return index === undefined ? [] : [{ mesh, index, weight: 1 }];
}

/** What was read of a lid morph, and whether it was reshaped (step 2) rather than scaled. */
export type LidRead = LidClosing & { readonly reshaped: boolean };

export interface LidOptions {
  /** Reshape a blink that sinks far past shut (step 2); false: scale it as step 1 does (step 1's own sheet and tests). Default true. */
  readonly reshape?: boolean;
  /** 闭眼修整 off for this model: read the lids and change nothing (neither reshaped nor scaled). Default false. */
  readonly asAuthored?: boolean;
}

/** Every lid morph of a model made to stop where its lids meet (`bindsOf`: the binds of a slot). What was read, per slot. */
export function shutLidsAtClosingPoint(bindsOf: (slot: LidSlot) => readonly BlinkBind[], options: LidOptions = {}): Record<LidSlot, LidRead> {
  const scaled = new Set<Attribute>(), out = {} as Record<LidSlot, LidRead>;
  for (const slot of LID_SLOTS) out[slot] = shutBlinkAtClosingPoint(bindsOf(slot), scaled, options);
  return out;
}

/** Reads where the blink shuts the eye and, when read, scales its targets so a blink of 1 is exactly that. Returns what was read.
 *  `scaled`: targets scaled already, never scaled again: by another lid morph of this model (a wink bound to the blink's own morph reads
 *  about 1 then and is left anyway), or within this one (a VRoid face's primitives share one morph target, bound once per primitive). */
export function shutBlinkAtClosingPoint(binds: readonly BlinkBind[], scaled = new Set<Attribute>(), { reshape = true, asAuthored = false }: LidOptions = {}): LidRead {
  const blocks = new Map<Attribute, { geometry: BufferGeometry; offset: number; count: number }>();
  let total = 0;
  for (const bind of binds) {
    const position = bind.mesh.geometry.getAttribute('position') as Attribute | undefined;
    if (!position || blocks.has(position)) continue;
    blocks.set(position, { geometry: bind.mesh.geometry, offset: total, count: position.count });
    total += position.count;
  }
  const rest = new Float32Array(total * 3), dx = new Float32Array(total), dy = new Float32Array(total), dz = new Float32Array(total);
  const index: number[] = [], groups: { start: number; count: number }[] = [];
  for (const [position, block] of blocks) {
    for (let v = 0; v < block.count; v++) { const at = (block.offset + v) * 3; rest[at] = position.getX(v); rest[at + 1] = position.getY(v); rest[at + 2] = position.getZ(v); }
  }
  // Every geometry's triangles, each material group its own (a glTF mesh's primitives may share one position attribute: each brings its own).
  const laid = new Set<BufferGeometry>();
  for (const bind of binds) {
    const geometry = bind.mesh.geometry, position = geometry.getAttribute('position') as Attribute | undefined, block = position ? blocks.get(position) : undefined;
    if (!block || laid.has(geometry)) continue;
    laid.add(geometry);
    const start = index.length, own = geometry.index;
    if (own) for (let i = 0; i < own.count; i++) index.push(own.getX(i) + block.offset);
    else for (let v = 0; v < block.count; v++) index.push(v + block.offset);
    const length = index.length - start, parts = geometry.groups.length ? geometry.groups : [{ start: 0, count: length }];
    for (const part of parts) if (part.start < length) groups.push({ start: start + part.start, count: Math.min(part.count, length - part.start) });
  }
  // A VRM expression may bind one target of a mesh twice (weights add up when it is shown, body-transfer.ts): its weight is the sum.
  const weightOf = summedWeights(binds);
  const added = new Set<string>();
  for (const bind of binds) {
    const geometry = bind.mesh.geometry, position = geometry.getAttribute('position') as Attribute | undefined, block = position ? blocks.get(position) : undefined;
    const target = ownPosition(geometry, bind.index);
    if (!position || !block || !target || target.count !== block.count) continue;
    const key = `${block.offset}:${bind.index}`;
    if (added.has(key)) continue; // one target through two primitives of a mesh counts once (standard-face.ts)
    added.add(key);
    const relative = geometry.morphTargetsRelative === true;
    const weight = weightOf(bind);
    for (let v = 0; v < block.count; v++) {
      const at = block.offset + v;
      dx[at] += (target.getX(v) - (relative ? 0 : position.getX(v))) * weight;
      dy[at] += (target.getY(v) - (relative ? 0 : position.getY(v))) * weight;
      dz[at] += (target.getZ(v) - (relative ? 0 : position.getZ(v))) * weight;
    }
  }
  const face = {
    count: total, index, groups,
    x: (v: number) => rest[v * 3], y: (v: number) => rest[v * 3 + 1], z: (v: number) => rest[v * 3 + 2],
    blinkDx: (v: number) => dx[v], blinkDy: (v: number) => dy[v], blinkDz: (v: number) => dz[v],
  };
  const lids = readLids(face), read = lids.closing;
  if (read.point === null || asAuthored) return { ...read, reshaped: false }; // nothing to act on, or the owner keeps the file's own
  // Whether a blink is worth reshaping (read under reshapeBelow, a seam that fits, a result that reads shut) is reshapeLids' alone to say.
  const shaped = reshape ? reshapeLids(face, LID_RESHAPE, lids).reshape : null, writes = shaped && reshapeWrites(binds, blocks, scaled, weightOf);
  if (shaped && writes) {
    for (const w of writes) {
      for (const t of w.positions) {
        for (let v = 0; v < w.count; v++) {
          const at = w.offset + v, b = w.base;
          if (w.relative) t.setXYZ(v, shaped.dx[at] / w.weight, shaped.dy[at] / w.weight, shaped.dz[at] / w.weight);
          else t.setXYZ(v, b!.getX(v) + shaped.dx[at] / w.weight, b!.getY(v) + shaped.dy[at] / w.weight, b!.getZ(v) + shaped.dz[at] / w.weight);
        }
        t.needsUpdate = true; scaled.add(t);
      }
      for (const t of w.normals) {
        const b = w.normalBase;
        for (let v = 0; v < w.count; v++) {
          const k = shaped.keep[w.offset + v];
          if (w.relative) t.setXYZ(v, t.getX(v) * k, t.getY(v) * k, t.getZ(v) * k);
          else if (b) t.setXYZ(v, b.getX(v) + k * (t.getX(v) - b.getX(v)), b.getY(v) + k * (t.getY(v) - b.getY(v)), b.getZ(v) + k * (t.getZ(v) - b.getZ(v)));
        }
        t.needsUpdate = true; scaled.add(t);
      }
    }
    return { ...read, reshaped: true };
  }
  const k = read.point;
  for (const bind of binds) {
    const geometry = bind.mesh.geometry, position = geometry.getAttribute('position') as Attribute | undefined, relative = geometry.morphTargetsRelative === true;
    for (const [target, base] of [[ownPosition(geometry, bind.index), position], [ownNormal(geometry, bind.index), geometry.getAttribute('normal')]] as const) {
      const t = target as Attribute | undefined, b = base as Attribute | undefined;
      if (!t || scaled.has(t) || (!relative && (!b || b.count !== t.count))) continue;
      scaled.add(t);
      for (let v = 0; v < t.count; v++) {
        if (relative) t.setXYZ(v, t.getX(v) * k, t.getY(v) * k, t.getZ(v) * k);
        else t.setXYZ(v, b!.getX(v) + k * (t.getX(v) - b!.getX(v)), b!.getY(v) + k * (t.getY(v) - b!.getY(v)), b!.getZ(v) + k * (t.getZ(v) - b!.getZ(v)));
      }
      t.needsUpdate = true;
    }
  }
  return { ...read, reshaped: false };
}

/** Each bind's weight as it is shown: a target one mesh binds twice counts by the sum of its weights (DeepSeek C-470). */
function summedWeights(binds: readonly BlinkBind[]): (bind: BlinkBind) => number {
  const sums = new Map<object, Map<number, number>>();
  for (const bind of binds) { const own = sums.get(bind.mesh) ?? new Map<number, number>(); own.set(bind.index, (own.get(bind.index) ?? 0) + bind.weight); sums.set(bind.mesh, own); }
  return bind => sums.get(bind.mesh)!.get(bind.index)!;
}

/** Where step 2's new offsets go, block by block: possible only when each block's binds name one target index with one weight (a target
 *  bound twice by one mesh: their sum, as it is shown), none of the targets has been changed yet and each covers the block (else null: the
 *  blink is scaled instead). */
/** A morph's own normal offsets, or none: not the mesh's base normal attribute (glTF's loader gives it to a target written without normals)
 *  and not an attribute another morph of the mesh uses too (then it is no one morph's own). */
function ownNormal(geometry: BufferGeometry, index: number): Attribute | undefined {
  const normals = geometry.morphAttributes.normal as Attribute[] | undefined, normal = normals?.[index];
  if (!normal || normal === geometry.getAttribute('normal')) return undefined;
  return normals!.some((other, i) => i !== index && other === normal) ? undefined : normal;
}

/** A morph's own position offsets, or none: not the mesh's base position attribute (glTF's loader gives it to a target written without
 *  positions, the same object every such target gets; scaling or reshaping it would move her whole face). A target two morphs share is
 *  written once, as any other: its offsets are the same data for both, unlike a normal shared only for the loader's filling. */
function ownPosition(geometry: BufferGeometry, index: number): Attribute | undefined {
  const positions = geometry.morphAttributes.position as Attribute[] | undefined, position = positions?.[index];
  return !position || position === geometry.getAttribute('position') ? undefined : position;
}

function reshapeWrites(binds: readonly BlinkBind[], blocks: ReadonlyMap<Attribute, { geometry: BufferGeometry; offset: number; count: number }>, scaled: ReadonlySet<Attribute>,
  weightOf: (bind: BlinkBind) => number) {
  const out = new Map<Attribute, { offset: number; count: number; index: number; weight: number; relative: boolean; base: Attribute | undefined; normalBase: Attribute | undefined; positions: Set<Attribute>; normals: Set<Attribute> }>();
  const targetBlock = new Map<Attribute, number>(); // a target the same morph holds across two meshes' blocks: only one block's offsets fit it
  for (const bind of binds) {
    const geometry = bind.mesh.geometry, position = geometry.getAttribute('position') as Attribute | undefined, block = position ? blocks.get(position) : undefined;
    // A target written without positions (the loader's base-attribute filling) carries no offsets of its own: skip it, but let the other
    // targets of the block be reshaped (its normals, when it brings any, are still written).
    const target = ownPosition(geometry, bind.index), normal = ownNormal(geometry, bind.index);
    if (!position || !block || (!target && !normal) || (target && (target.count !== block.count || scaled.has(target))) || (normal && (scaled.has(normal) || normal.count !== block.count))) return null;
    if ((target && targetBlock.has(target) && targetBlock.get(target) !== block.offset) || (normal && targetBlock.has(normal) && targetBlock.get(normal) !== block.offset)) return null;
    const relative = geometry.morphTargetsRelative === true, normalBase = geometry.getAttribute('normal') as Attribute | undefined, weight = weightOf(bind);
    if (!relative && normal && (!normalBase || normalBase.count !== normal.count)) return null;
    if (target) targetBlock.set(target, block.offset);
    if (normal) targetBlock.set(normal, block.offset);
    const write = out.get(position);
    if (!write) out.set(position, { offset: block.offset, count: block.count, index: bind.index, weight, relative, base: position, normalBase, positions: new Set(target ? [target] : []), normals: new Set(normal ? [normal] : []) });
    else if (write.index !== bind.index || write.weight !== weight || write.relative !== relative) return null;
    else { if (target) write.positions.add(target); if (normal) write.normals.add(normal); }
  }
  return out.size && [...out.values()].every(w => w.weight > 0 && (w.positions.size > 0 || w.normals.size > 0)) ? [...out.values()] : null;
}
