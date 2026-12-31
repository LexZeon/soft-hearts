// A synthetic VRM 1.0 whose humanoid eye fields are rewritten in memory (Codex T-1550, research on the bridge, read only): each eye slot gets
// the model's own left (L) or right (R) eye node, the right eye moved onto her middle (C), or nothing (-). Its look-at ranges: inner 10°,
// outer 90°, up and down 90°, so a declaration that turns the eye inward reads differently from one that turns it outward.
import { syntheticVrm } from './synthetic-vrm';

export type EyePick = 'L' | 'R' | 'C' | '-';
/** The synthetic VRM with its humanoid eyes rewritten: each slot gets the model's left (L) or right (R) eye node, the right moved to her middle (C), or none. */
export function vrmWithEyes(left: EyePick, right: EyePick): Uint8Array {
  const range = (outputScale: number) => ({ inputMaxValue: 90, outputScale });
  return withEyes(syntheticVrm({ version: '1.0', lookAt: { type: 'bone', offsetFromHeadBone: [0, 0.06, 0], rangeMapHorizontalInner: range(10), rangeMapHorizontalOuter: range(90), rangeMapVerticalUp: range(90), rangeMapVerticalDown: range(90) } }), left, right);
}

/** Any VRM 1.0 file (GLB) with its humanoid eyes rewritten as above. */
export function withEyes(bytes: Uint8Array, left: EyePick, right: EyePick): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset), end = 20 + view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, end))), bones = json.extensions.VRMC_vrm.humanoid.humanBones;
  const own = { L: bones.leftEye, R: bones.rightEye, C: bones.rightEye } as Record<string, { node: number }>;
  for (const [slot, pick] of [['leftEye', left], ['rightEye', right]] as const) {
    if (pick === '-') { delete bones[slot]; continue; }
    bones[slot] = own[pick];
    if (pick === 'C') json.nodes[own[pick].node].translation[0] = 0;
  }
  const text = new TextEncoder().encode(JSON.stringify(json)), padded = Math.ceil(text.length / 4) * 4, out = new Uint8Array(20 + padded + bytes.length - end);
  out.set(bytes.subarray(0, 20)); out.fill(32, 20, 20 + padded); out.set(text, 20); out.set(bytes.subarray(end), 20 + padded);
  const v = new DataView(out.buffer); v.setUint32(8, out.length, true); v.setUint32(12, padded, true);
  return out;
}

