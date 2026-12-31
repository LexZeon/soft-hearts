/**
 * A VRM whose HEAD bone's own axes are turned: the head node is rotated 180 degrees about Y and moved forward by `headZ`, and everything
 * under it (the eye bones, the hair chain) keeps its place in the world (counter-rotated), so she still faces +Z and looks exactly as
 * before. Only the head's local frame changes: its local +Z points to her back, and her eyes sit at local z = -(0.05 - headZ).
 * With headZ near the eyes' depth the eyes are about as deep as the head's pivot, which is what a Charakuru export looks like.
 * Takes the bytes of tests/helpers/synthetic-vrm.ts (VRM 1.0). Nothing here comes from a real model.
 */
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function turnHead(bytes: Uint8Array, headZ = 0): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const jsonLength = view.getUint32(12, true);
  const json: Json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLength)));
  const binStart = 20 + jsonLength + 8, binLength = view.getUint32(20 + jsonLength, true);
  const bin = Uint8Array.from(bytes.subarray(binStart, binStart + binLength));
  const nodes: Json[] = json.nodes;
  const head = nodes.findIndex(node => node.name === 'J_Bip_C_Head');
  const children: number[] = nodes[head].children ?? [];
  // Rotation of 180 degrees about Y: (x, y, z) -> (-x, y, -z). Its own inverse.
  nodes[head].rotation = [0, 1, 0, 0];
  nodes[head].translation = [nodes[head].translation[0], nodes[head].translation[1], nodes[head].translation[2] + headZ];
  for (const child of children) {
    const [x, y, z] = nodes[child].translation as number[];
    // Was relative to the head at its old place (world offset); now relative to the head at z + headZ, in the head's turned axes.
    nodes[child].translation = [-x, y, -(z - headZ)];
    nodes[child].rotation = [0, 1, 0, 0];
  }
  // The head joint's inverse bind matrix: R * T(-p) with p the head's new world position.
  const skin = json.skins[0], slot = (skin.joints as number[]).indexOf(head);
  const accessor = json.accessors[skin.inverseBindMatrices], at = json.bufferViews[accessor.bufferView].byteOffset + (accessor.byteOffset ?? 0) + slot * 64;
  const matrices = new DataView(bin.buffer);
  const world = [0, 1.45, headZ];
  const values = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, world[0], -world[1], world[2], 1];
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
