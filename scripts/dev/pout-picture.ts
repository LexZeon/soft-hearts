// Pictures of her face by the small software renderer (no app, no window), shared by the pout look scripts (pout-talk-look.ts, pout-still-sheet.ts).
import { resolveObjectURL } from 'node:buffer';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Vector3, type SkinnedMesh } from 'three';
import { decodePng, renderMeshes, type Picture } from '../../tests/helpers/soft-render';
import { FACE_PX, drawnFace, view, setVrmTextures, type PoutModel, type PoutRig } from '../../tests/helpers/pout-talk-run';
export const out = path.join(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'), '.local', 'pout-talk');
export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
mkdirSync(out, { recursive: true });
const GENE_DIR = path.join(root, 'assets/bundled/mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model'), DIR = { Gene: GENE_DIR, Mumi: path.join(root, 'assets/bundled/mumi'), One: null } as const;
/** A VRM's own pictures, decoded from its embedded bytes. */
export const pending: Promise<unknown>[] = [];
setVrmTextures((url, texture) => { const blob = resolveObjectURL(url); if (blob) pending.push(blob.arrayBuffer().then(bytes => { texture.userData.picture = decodePng(Buffer.from(bytes)); })); });

/** The puff the way its shader adds it, through the meshes' own vertex reader (drawn pictures only). */
export function withPuff(rig: PoutRig): () => void {
  const drawn = drawnFace(rig), undo: (() => void)[] = [];
  rig.source.meshes.forEach((part, m) => {
    const mesh = part.mesh, base = new Float32Array(part.rest), influences = mesh.morphTargetInfluences ?? [], dictionary = mesh.morphTargetDictionary ?? {};
    for (const name of part.morphNames) { const w = influences[dictionary[name]] ?? 0, o = w ? part.morph(name) : null; if (o) for (let k = 0; k < base.length; k++) base[k] += w * o[k]; }
    const extra = drawn[m], move = new Vector3(), own = mesh.getVertexPosition;
    if (!extra.some((v, k) => v !== base[k])) return;
    const head = mesh.skeleton.bones.find(b => /頭|head/iu.test(b.name))!, turn = head.matrixWorld.clone().multiply(mesh.skeleton.boneInverses[mesh.skeleton.bones.indexOf(head)]);
    mesh.getVertexPosition = function (this: SkinnedMesh, v: number, target: Vector3) {
      own.call(this, v, target);
      move.set(extra[v * 3] - base[v * 3], extra[v * 3 + 1] - base[v * 3 + 1], extra[v * 3 + 2] - base[v * 3 + 2]);
      if (move.lengthSq() > 0) { if (rig.standard) move.transformDirection(rig.source.root.matrixWorld).multiplyScalar(Math.hypot(extra[v * 3] - base[v * 3], extra[v * 3 + 1] - base[v * 3 + 1], extra[v * 3 + 2] - base[v * 3 + 2])); else move.transformDirection(turn).multiplyScalar(Math.hypot(extra[v * 3] - base[v * 3], extra[v * 3 + 1] - base[v * 3 + 1], extra[v * 3 + 2] - base[v * 3 + 2])); target.add(move); }
      return target;
    } as typeof mesh.getVertexPosition;
    undo.push(() => { mesh.getVertexPosition = own; });
  });
  return () => undo.forEach(u => u());
}
export const W = 260, H = 260;
/** A picture and the box of her drawn mouth in it (pixels on the user's window: the picture is doubled). */
export type Drawn = Picture & { readonly mouth: { readonly w: number; readonly h: number; readonly area: number } };
export function picture(rig: PoutRig, quiet = false, yaw = 0): Drawn {
  const meshes = rig.drawn.filter(m => m.visible);
  rig.body.figure.mesh.updateMatrixWorld(true);
  const { unit, mouth } = view(rig), center = mouth.add(new Vector3(0, unit * 0.2, 0));
  const camera = new PerspectiveCamera(2 * Math.atan(H / 2 / FACE_PX * unit / (unit * 8)) * 180 / Math.PI, W / H, unit, unit * 30);
  camera.position.copy(center).add(new Vector3(Math.sin(yaw) * unit * 8, 0, Math.cos(yaw) * unit * 8)); camera.lookAt(center); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  const undo = withPuff(rig);
  const big = renderMeshes(meshes, camera, W * 2, H * 2, { modelDir: DIR[rig.model], background: [154, 160, 171], flat: true } as Parameters<typeof renderMeshes>[4]);
  undo();
  // The mouth as drawn: the box of its largest piece of red or dark-lined pixels (the picture is doubled: half of it is pixels on her window).
  const p = view(rig).mouth.project(camera), mx = Math.round((p.x + 1) * W), my = Math.round((1 - p.y) * H), at = (x: number, y: number) => big.rgba.subarray((y * big.width + x) * 4, (y * big.width + x) * 4 + 3);
  const on = new Map<number, number>(); // pixel → its piece (0: not seen yet)
  for (let y = my - 34; y < my + 30; y++) for (let x = mx - 64; x < mx + 64; x++) { const c = at(x, y); if (c[0] - c[1] > 55 || Math.max(c[0], c[1], c[2]) < 130) on.set(y * big.width + x, 0); }
  let best: number[] = [], piece = 0;
  for (const start of on.keys()) { // the largest piece (pixels up to 4 apart are one): the mouth, not a shadow of the chin
    if (on.get(start)) continue;
    const list = [start]; on.set(start, ++piece);
    for (let k = 0; k < list.length; k++) for (let dy = -2; dy <= 2; dy++) for (let dx = -4; dx <= 4; dx++) { const q = list[k] + dy * big.width + dx; if (on.get(q) === 0) { on.set(q, piece); list.push(q); } }
    if (list.length > best.length) best = list;
  }
  const xs = best.map(q => q % big.width), ys = best.map(q => Math.floor(q / big.width)), span = (v: number[]) => v.reduce((m, k) => Math.max(m, k), -1) - v.reduce((m, k) => Math.min(m, k), 1e9) + 1;
  const mouthBox = { w: span(xs) / 2, h: span(ys) / 2, area: best.length / 4 };
  if (!quiet) console.log(rig.model, `mouth ${mouthBox.w.toFixed(1)} x ${mouthBox.h.toFixed(1)} px, area ${mouthBox.area.toFixed(0)}`);
  return { ...big, mouth: mouthBox };
}
export function row(pictures: Picture[]): Picture {
  const w = pictures.reduce((n, p) => n + p.width, 0), h = pictures[0].height, rgba = new Uint8Array(w * h * 4);
  let x0 = 0;
  for (const p of pictures) { for (let y = 0; y < h; y++) rgba.set(p.rgba.subarray(y * p.width * 4, (y + 1) * p.width * 4), (y * w + x0) * 4); x0 += p.width; }
  return { width: w, height: h, rgba };
}
export const stack = (rows: Picture[]): Picture => { const width = rows[0].width, height = rows.reduce((n, r) => n + r.height, 0), rgba = new Uint8Array(width * height * 4); let y = 0; for (const r of rows) { rgba.set(r.rgba, y * width * 4); y += r.height; } return { width, height, rgba }; };
