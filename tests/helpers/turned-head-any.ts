/**
 * C-482 test helper: a synthetic VRM whose HEAD bone's own axes are turned by an arbitrary angle about Y, while everything under it (the eye
 * bones, the hair chain) keeps its world place and world orientation. The face still faces +Z in the world; only the head bone's local frame
 * changes. `tests/helpers/turned-head-vrm.ts` is the 180° version of the same idea. Takes the bytes of tests/helpers/synthetic-vrm.ts (VRM 1.0).
 * Nothing here comes from a real model.
 */
type Json = Record<string, unknown>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** The synthetic model's head world place (metres; its neck/parent chain is fixed). */
const HEAD_WORLD: readonly [number, number, number] = [0, 1.45, 0];

/** Rotate the head node by `angle` radians about Y, keep its children where they are; returns GLB bytes (angle 0: the bytes unchanged). */
export function turnHeadBy(bytes: Uint8Array, angle: number): Uint8Array {
  if (!angle) return bytes;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength))) as { nodes: Json[]; skins: Json[]; accessors: Json[]; bufferViews: Json[] };
  const binStart = 20 + jsonLength + 8, binLength = view.getUint32(20 + jsonLength, true);
  const bin = Uint8Array.from(bytes.subarray(binStart, binStart + binLength));
  const head = json.nodes.findIndex(node => node.name === 'J_Bip_C_Head');
  const children = (json.nodes[head].children as number[] | undefined) ?? [];
  const c = Math.cos(angle), s = Math.sin(angle), hc = Math.cos(angle / 2), hs = Math.sin(angle / 2);
  // R^-1 about Y: (x, y, z) -> (c x - s z, y, s x + c z).
  const inverse = (x: number, y: number, z: number): [number, number, number] => [c * x - s * z, y, s * x + c * z];
  const p = HEAD_WORLD;
  json.nodes[head].rotation = [0, hs, 0, hc];
  for (const child of children) {
    const [x, y, z] = json.nodes[child].translation as [number, number, number];
    // The child's world place before the turn (the old head is at HEAD_WORLD), then back into the turned head's local axes.
    const [lx, ly, lz] = inverse(x, y + HEAD_WORLD[1] - p[1], z);
    json.nodes[child].translation = [lx, ly, lz];
    json.nodes[child].rotation = [0, -hs, 0, hc]; // R^-1: the child keeps its world orientation
  }
  // The head joint's inverse bind matrix = R^-1 * T(-p).
  const skin = json.skins[0], slot = (skin.joints as number[]).indexOf(head);
  const accessor = json.accessors[skin.inverseBindMatrices as number], at = (json.bufferViews[accessor.bufferView as number].byteOffset as number) +
    ((accessor.byteOffset as number | undefined) ?? 0) + slot * 64;
  const matrices = new DataView(bin.buffer);
  const t = inverse(-p[0], -p[1], -p[2]);
  const values = [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, t[0], t[1], t[2], 1];
  values.forEach((value, k) => matrices.setFloat32(at + k * 4, value, true));
  let text = new TextEncoder().encode(JSON.stringify(json));
  const pad = (4 - (text.length % 4)) % 4;
  if (pad) text = Uint8Array.from([...text, ...new Array(pad).fill(0x20)]);
  const out = new Uint8Array(12 + 8 + text.length + 8 + bin.length), outView = new DataView(out.buffer);
  out.set(bytes.subarray(0, 12)); outView.setUint32(8, out.length, true);
  outView.setUint32(12, text.length, true); outView.setUint32(16, 0x4e4f534a, true); out.set(text, 20);
  const next = 20 + text.length;
  outView.setUint32(next, bin.length, true); outView.setUint32(next + 4, 0x004e4942, true); out.set(bin, next + 8);
  return out;
}
