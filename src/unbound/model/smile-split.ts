/**
 * A model whose only smile is one shape for the whole face (docs/claude/2026-12-21-eyes-shut-while-talking.md, 用户自己的模型): many VRMs have just the
 * "happy" preset, lids, mouth, cheeks and brows in one. Her eyes could then only come back from a held laugh with the whole smile fading, and the
 * mouth smile (which such a model answers with the same preset, standard-skeleton.ts にやり) shut her eyes too. Once per load the shape is taken
 * apart in memory into its eyes and the rest (shared/behaviors/part-mix/smile-eyes.ts), two more morph targets on the same meshes; the two
 * together are the preset exactly. The standard face then has: the smile eyes = both, the mouth smile = the rest, and LIDS_BACK, which takes the eye
 * part away again (the figure's held lids write it, src/unbound/intent-layer.ts). The file's bytes and the preset itself are not touched.
 * Whether it is one shape for the whole face is read off the face, not off what the shape is called: a preset is asked of its geometry (smileEyePart),
 * and a shape found by an eye's name ("happy_eyes" is often the whole smile) is one too when it moves her mouth (smilesWithMouth). A model whose
 * eye shape moves only her eyes, and what lies round them, is left exactly as it was. When the mouth smile is found by its name to be that very
 * shape ("smile" is often the whole face too), it is the rest as well; a mouth smile that is only one of the shapes the preset is made of is her
 * own mouth smile, and stays (else she would smile with all of the preset: an open mouth, brows, cheeks).
 */
import { BufferAttribute, type BufferGeometry } from 'three';
import { LIDS_BACK, smileEyePart, smilesWithMouth } from '../../../shared/behaviors/part-mix/smile-eyes';
import type { LoadedModel, MorphBind } from '../../stage';
import { laidFace } from './standard-face';
import type { StandardMorphSpec } from './standard-skeleton';

/** `mouth`: her mouth smile without the eyes, when the model's mouth smile is this very shape; null: it is a shape of its own. */
export interface SmileSplit { readonly eyes: readonly MorphBind[]; readonly rest: readonly MorphBind[]; readonly mouth: readonly MorphBind[] | null }
const splits = new WeakMap<object, SmileSplit | null>();

/** The smile's two halves on this model, made on the first call; null: nothing to take apart. */
export function smileSplit(model: Pick<LoadedModel, 'expression' | 'wholeFace'>): SmileSplit | null {
  const known = splits.get(model);
  if (known !== undefined) return known;
  const blink = model.expression('blink'), smile = model.expression('smileEyes'), whole = model.wholeFace?.('smileEyes') || withMouth(model, blink, smile);
  const parts = whole ? split(blink, smile) : null, same = parts ? sameShape(smile, model.expression('mouthSmile')) : 0;
  const made = parts && { ...parts, mouth: same > 0 ? parts.rest.map(bind => ({ ...bind, weight: bind.weight * same })) : null };
  splits.set(model, made);
  return made;
}

/** How strongly `mouth` shows the very shape `smile` is: the same targets, all in one proportion (a bind drawn at nothing is none); 0: it is another shape. */
function sameShape(smile: readonly MorphBind[], mouth: readonly MorphBind[]): number {
  const drawn = (binds: readonly MorphBind[], at: MorphBind) => Math.min(1, Math.max(0, binds.reduce((sum, bind) => sum + (bind.mesh === at.mesh && bind.index === at.index ? bind.weight : 0), 0)));
  const first = smile.find(bind => drawn(smile, bind) > 0), strength = first ? drawn(mouth, first) / drawn(smile, first) : 0;
  return [...smile, ...mouth].every(bind => Math.abs(drawn(mouth, bind) - strength * drawn(smile, bind)) < 1e-3) ? strength : 0;
}

const reads = (a: BufferAttribute) => (v: number, axis: 0 | 1 | 2) => a.array[v * 3 + axis];

/** A shape found by an eye's name moves her mouth too. */
function withMouth(model: Pick<LoadedModel, 'expression'>, blink: readonly MorphBind[], smile: readonly MorphBind[]): boolean {
  if (!blink.length || !smile.length) return false;
  const { rest, morphs: [shut, whole, ...vowels] } = laidFace([blink, smile, ...(['a', 'i', 'u', 'e', 'o'] as const).map(slot => model.expression(slot))]);
  return smilesWithMouth({ count: rest.count, rest: reads(rest), blink: reads(shut), smile: reads(whole) }, vowels.map(reads));
}

function split(blink: readonly MorphBind[], smile: readonly MorphBind[]): Omit<SmileSplit, 'mouth'> | null {
  const { rest, morphs: [shut, whole], blocks } = laidFace([blink, smile]);
  const pieces = piecesOf([...blink, ...smile], rest, blocks), part = smileEyePart({ count: rest.count, rest: reads(rest), blink: reads(shut), smile: reads(whole), pieceOf: v => pieces[v] });
  if (!part) return null;
  const eyes: MorphBind[] = [], others: MorphBind[] = [], targets = new Map<unknown, readonly [BufferAttribute, BufferAttribute]>(), added = new Map<BufferGeometry, number>();
  for (const mesh of new Set(smile.map(bind => bind.mesh))) {
    const geometry = mesh.geometry, position = geometry.getAttribute('position'), block = blocks.get(position), relative = geometry.morphTargetsRelative === true;
    if (!block || !geometry.morphAttributes.position || !mesh.morphTargetInfluences) continue;
    let index = added.get(geometry);
    if (index === undefined) {
      let pair = targets.get(position); // primitives of one mesh may share their vertices
      if (!pair) {
        const half = (share: (v: number) => number) => {
          const out = new Float32Array(block.count * 3);
          for (let v = 0; v < block.count; v++) for (const axis of [0, 1, 2] as const)
            out[v * 3 + axis] = share(part[block.offset + v]) * whole.array[(block.offset + v) * 3 + axis] + (relative ? 0 : position.getComponent(v, axis));
          return new BufferAttribute(out, 3);
        };
        targets.set(position, pair = [half(share => share), half(share => 1 - share)]);
      }
      index = geometry.morphAttributes.position.length;
      geometry.morphAttributes.position.push(...pair);
      addNormals(geometry, smile.filter(bind => bind.mesh === mesh), block, part, index);
      added.set(geometry, index);
    }
    while (mesh.morphTargetInfluences.length < index + 2) mesh.morphTargetInfluences.push(0);
    eyes.push({ mesh, index, weight: 1 }); others.push({ mesh, index: index + 1, weight: 1 });
  }
  return eyes.length ? { eyes, rest: others } : null;
}

/** Which connected piece of the surface each vertex is of: through the triangles, and through vertices at one place (a seam in the texture parts them, not the surface). */
function piecesOf(binds: readonly MorphBind[], rest: BufferAttribute, blocks: ReadonlyMap<unknown, { offset: number; count: number }>): Int32Array {
  const root = Int32Array.from({ length: rest.count }, (_, v) => v), places = new Map<string, number>();
  const top = (v: number) => { while (root[v] !== v) v = root[v] = root[root[v]]; return v; };
  for (let v = 0; v < rest.count; v++) { const place = `${rest.getX(v)},${rest.getY(v)},${rest.getZ(v)}`, first = places.get(place); if (first === undefined) places.set(place, v); else root[top(v)] = top(first); }
  for (const geometry of new Set(binds.map(bind => bind.mesh.geometry))) {
    const block = blocks.get(geometry.getAttribute('position')), index = geometry.index;
    if (block) for (let i = 0; i + 2 < (index ? index.count : block.count); i += 3) for (const k of [1, 2]) root[top(block.offset + (index ? index.getX(i + k) : i + k))] = top(block.offset + (index ? index.getX(i) : i));
  }
  return root.map((_, v) => top(v));
}

/** three wants every kind of morph data as long as the positions: the smile's own normals by the same shares, else none (glTF's loader gives a target without normals the base ones: no offsets). */
function addNormals(geometry: BufferGeometry, binds: readonly MorphBind[], block: { offset: number; count: number }, part: Float32Array, length: number): void {
  const normals = geometry.morphAttributes.normal, base = geometry.getAttribute('normal'), relative = geometry.morphTargetsRelative === true;
  if (normals?.length === length) {
    const out = [new Float32Array(block.count * 3), new Float32Array(block.count * 3)];
    for (const [index, weight] of new Map(binds.map(bind => [bind.index, Math.min(1, Math.max(0, bind.weight))]))) {
      const own = normals[index];
      if (own === base || own.count !== block.count) continue;
      for (let v = 0; v < block.count; v++) for (const axis of [0, 1, 2] as const) {
        const d = weight * (own.getComponent(v, axis) - (relative ? 0 : base.getComponent(v, axis))), share = part[block.offset + v];
        out[0][v * 3 + axis] += share * d; out[1][v * 3 + axis] += (1 - share) * d;
      }
    }
    if (!relative) for (const half of out) for (let v = 0; v < block.count; v++) for (const axis of [0, 1, 2] as const) half[v * 3 + axis] += base.getComponent(v, axis);
    normals.push(...out.map(half => new BufferAttribute(half, 3)));
  }
  const colors = geometry.morphAttributes.color;
  if (colors?.length === length) for (let k = 0; k < 2; k++) colors.push(new BufferAttribute(new Float32Array(block.count * colors[0].itemSize), colors[0].itemSize));
}

/** The standard face with a taken-apart smile: every index stays, LIDS_BACK comes last. */
export function withSmileSplit(morphs: readonly StandardMorphSpec[], made: SmileSplit | null): readonly StandardMorphSpec[] {
  if (!made) return morphs;
  const smile = morphs.find(morph => morph.slot === 'smileEyes');
  return [...morphs.map(morph => morph.slot === 'mouthSmile' && made.mouth ? { ...morph, binds: made.mouth } : morph.slot !== 'smileEyes' ? morph : { ...morph, binds: morph === smile ? [...made.eyes, ...made.rest] : made.rest }),
    { name: LIDS_BACK, slot: null, binds: made.eyes.map(bind => ({ ...bind, weight: -bind.weight })) }];
}
