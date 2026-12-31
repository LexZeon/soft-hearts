/**
 * Tool "eyes": how open each of her eyes is right now, read (never written) from the weights of the model's own lid shapes (blink, wink, the
 * squinting smile). A lid that cannot be told gives "open", and the tool then shows its small moves as it would for an open eye.
 */
import { MORPH_ALIASES, normalizeProfileName, type MorphSlot } from '../../../../shared/foundation/universal-skeleton';
import type { PartSource } from '../parts/types';

/** Per slot: who it closes (0 her left, 1 her right, 2 both), and how much of a closed eye a full weight is. */
const SLOTS: readonly { slot: MorphSlot; eyes: readonly (0 | 1)[]; share: number }[] = [
  { slot: 'blink', eyes: [0, 1], share: 1 }, { slot: 'blinkLeft', eyes: [0], share: 1 }, { slot: 'blinkRight', eyes: [1], share: 1 }, { slot: 'smileEyes', eyes: [0, 1], share: 0.8 },
];

// A lid shape the profile aliases do not list (Gene's ウィンク２, T-749) is told by measuring, never by its name: per eye it must move that
// eye's lid like this mesh's own full blink does (0.90..1.08 of its size, within 12% error). Reading cannot move the eyelids.
type Eye = 0 | 1;
type Reading = { index: number; eyes: readonly Eye[]; share: number };

function measured(source: PartSource, part: PartSource['meshes'][number], blink: number, known: Set<number>): Reading[] {
  const a = source.bones[source.bone('eyeLeft')]?.rest, b = source.bones[source.bone('eyeRight')]?.rest;
  if (!a || !b) return [];
  const span = a[0] - b[0];
  if (!(span > 0) || !Number.isFinite(span)) return [];
  const geometry = part.mesh.geometry, targets = geometry.morphAttributes.position, rest = geometry.getAttribute('position');
  if (!targets?.[blink] || !rest || rest.count * 3 !== part.rest.length) return [];
  const label = part.morphNames[blink];
  if (part.morphNames.indexOf(label) !== part.morphNames.lastIndexOf(label)) return [];
  const ref = part.morph(label);
  if (!ref || ref.length !== part.rest.length) return [];
  const result: Reading[] = [], invalid = new Set<number>();
  for (const eye of [0, 1] as const) {
    const origin = eye === 0 ? a : b, sample: number[] = [];
    // Vertices selected in model space. Exclude the bridge, opposite eye and
    // points with negligible vertical movement. Do not assume both lids move.
    for (let i = 0; i < ref.length; i += 3) {
      if (Math.abs(part.rest[i] - origin[0]) < .46 * span && Math.abs(part.rest[i + 1] - origin[1]) < .35 * span
        && Math.abs(ref[i + 1]) > .01 * span) sample.push(i / 3);
    }
    if (sample.length < 8) continue;
    // Compare the two displacements on identical vertices in mesh-local space,
    // after subtracting common motion. Only the sparse subset is read per target.
    const vector = (index: number, out: Float64Array): boolean => {
      const target = targets[index];
      if (!target || target.itemSize !== 3 || target.count !== rest.count) return false;
      const relative = geometry.morphTargetsRelative;
      let x = 0, y = 0, z = 0;
      for (let i = 0; i < sample.length; i++) {
        const v = sample[i], j = 3 * i;
        x += out[j] = target.getX(v) - (relative ? 0 : rest.getX(v));
        y += out[j + 1] = target.getY(v) - (relative ? 0 : rest.getY(v));
        z += out[j + 2] = target.getZ(v) - (relative ? 0 : rest.getZ(v));
      }
      if (!Number.isFinite(x + y + z)) return false;
      for (let j = 0; j < out.length; j += 3) {
        out[j] -= x / sample.length; out[j + 1] -= y / sample.length; out[j + 2] -= z / sample.length;
      }
      return true;
    };
    const full = new Float64Array(3 * sample.length), other = new Float64Array(full.length);
    if (!vector(blink, full)) continue;
    let energy = 0;
    for (let i = 0; i < full.length; i++) energy += full[i] * full[i];
    if (!(energy > 1e-15)) continue;
    for (let index = 0; index < targets.length; index++) {
      if (known.has(index) || invalid.has(index)) continue;
      if (!vector(index, other)) { invalid.add(index); continue; }
      let dot = 0, error = 0;
      for (let i = 0; i < full.length; i++) {
        dot += full[i] * other[i];
        error += (full[i] - other[i]) ** 2;
      }
      // A half lid or a different curve does not become a second blink. Record
      // the fitted fraction, never promote a weaker movement to full strength.
      const share = dot / energy;
      if (share >= .90 && share <= 1.08 && error <= .12 ** 2 * energy)
        result.push({index, eyes: [eye], share: Math.min(1, share)});
    }
  }
  return result.filter(r => !invalid.has(r.index));
}

export class LidReader {
  private readonly reads: { influences: () => ArrayLike<number> | undefined; index: number; eyes: readonly (0 | 1)[]; share: number }[] = [];

  constructor(source: PartSource) {
    for (const mesh of source.meshes) {
      const start = this.reads.length;
      for (const { slot, eyes, share } of SLOTS) {
        // Named slots always take priority, including the smile’s existing share.
        const aliases = new Set(MORPH_ALIASES[slot].map(name => normalizeProfileName(name)));
        mesh.morphNames.forEach((name, index) => {
          if (name && aliases.has(normalizeProfileName(name))) this.reads.push({ influences: () => mesh.mesh.morphTargetInfluences, index, eyes, share });
        });
      }
      const named = this.reads.slice(start);
      const reference = named.find(r => r.eyes.length === 2 && r.share === 1);
      if (!reference) continue;
      for (const reading of measured(source, mesh, reference.index, new Set(named.map(r => r.index))))
        this.reads.push({ influences: () => mesh.mesh.morphTargetInfluences, ...reading });
    }
  }

  get count(): number { return this.reads.length; }

  /** 1 open .. 0 closed, her left eye first. */
  read(out: [number, number] = [1, 1]): [number, number] {
    const closed = [0, 0];
    for (const { influences, index, eyes, share } of this.reads) {
      const weight = influences()?.[index];
      if (typeof weight !== 'number' || !Number.isFinite(weight)) continue;
      for (const e of eyes) closed[e] = Math.max(closed[e], Math.min(1, Math.max(0, weight)) * share);
    }
    out[0] = 1 - closed[0]; out[1] = 1 - closed[1];
    return out;
  }
}
