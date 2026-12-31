// I-318: a made-up MMD body for the guessed springs (src/stage/mmd-spring/): a standing skeleton with standard names, and what each test hangs on
// it. Every bone carries a small tube of its own vertices toward its first child (or `tip`), so its shape can be read. Written as PMX bytes and read
// by the app's own parser.
import { meshFromBytes } from '../public-gene-fixture';
import { writePmx, type PmxWriteBone, type PmxWriteModel, type PmxSkin } from './pmx-write';

export interface LooseBone { name: string; on: string; at: readonly [number, number, number]; tip?: readonly [number, number, number]; /** No vertices of its own. */ bare?: boolean; /** Its tube's radius (units). */ thick?: number; grant?: PmxWriteBone['grant'] }
const BODY: readonly LooseBone[] = [
  { name: '全ての親', on: '', at: [0, 0, 0], bare: true }, { name: 'センター', on: '全ての親', at: [0, 8, 0], bare: true },
  { name: '下半身', on: 'センター', at: [0, 12, 0], tip: [0, 10.5, 0], thick: 1.1 }, { name: '上半身', on: 'センター', at: [0, 12.2, 0], tip: [0, 14, 0], thick: 1 },
  { name: '上半身2', on: '上半身', at: [0, 14, 0], tip: [0, 16.3, 0], thick: 1.1 }, { name: '首', on: '上半身2', at: [0, 16.4, 0], tip: [0, 17.3, 0], thick: 0.45 },
  { name: '頭', on: '首', at: [0, 17.4, 0], tip: [0, 19.6, 0], thick: 1.1 },
  ...(['左', '右'] as const).flatMap((side): LooseBone[] => { const s = side === '左' ? 1 : -1; return [
    { name: `${side}肩`, on: '上半身2', at: [0.4 * s, 16, 0], tip: [1.3 * s, 16, 0], thick: 0.4 }, { name: `${side}腕`, on: `${side}肩`, at: [1.4 * s, 15.9, 0], tip: [3.2 * s, 14, 0], thick: 0.35 },
    { name: `${side}ひじ`, on: `${side}腕`, at: [3.2 * s, 14, 0], tip: [5 * s, 12.2, 0], thick: 0.3 }, { name: `${side}手首`, on: `${side}ひじ`, at: [5 * s, 12.2, 0], tip: [5.6 * s, 11.6, 0], thick: 0.25 },
    { name: `${side}足`, on: '下半身', at: [0.9 * s, 11, 0], tip: [0.9 * s, 6.2, 0], thick: 0.75 }, { name: `${side}ひざ`, on: `${side}足`, at: [0.9 * s, 6, 0], tip: [0.9 * s, 1.4, 0], thick: 0.5 },
    { name: `${side}足首`, on: `${side}ひざ`, at: [0.9 * s, 1.2, 0], tip: [0.9 * s, 0.3, -1], thick: 0.4 }]; }),
];
/** A string of `n` bones straight along `step` from `at`. */
export function strand(name: string, on: string, at: readonly [number, number, number], step: readonly [number, number, number], n: number, thick = 0.12): LooseBone[] {
  return Array.from({ length: n }, (_, k) => ({ name: `${name}${k + 1}`, on: k ? `${name}${k}` : on, thick,
    at: [0, 1, 2].map(i => at[i] + step[i] * k) as [number, number, number], tip: [0, 1, 2].map(i => at[i] + step[i] * (k + 1)) as [number, number, number] }));
}
/** Her long hair down her back, her bangs, a skirt all round, a tail. */
export const DRESSED: readonly LooseBone[] = [
  ...strand('後髪', '頭', [0, 18.6, 1.3], [0, -1.3, 0.05], 5), ...strand('左横髪', '頭', [1.25, 18, 0], [0, -1.1, 0], 3), ...strand('前髪', '頭', [0.2, 19, -1.25], [0, -0.7, -0.03], 2),
  ...strand('スカート前', '下半身', [0.8, 12.1, -1.05], [0, -1.2, -0.25], 3), ...strand('スカート後', '下半身', [0.5, 11.4, 1.15], [0.05, -1.5, 0.1], 2), ...strand('しっぽ', '下半身', [0, 11, 1.2], [0, -0.7, 0.7], 4),
];
export function loosePmx(extra: readonly LooseBone[] = DRESSED, more: Partial<PmxWriteModel> = {}): Uint8Array {
  // Written here as PMX has it (she faces -Z); pmx-write takes the app's space (she faces +Z).
  const turned = (p: readonly number[]) => [p[0], p[1], -p[2]] as [number, number, number];
  const all = [...BODY, ...extra].map(bone => ({ ...bone, at: turned(bone.at), ...(bone.tip ? { tip: turned(bone.tip) } : {}) })), index = new Map(all.map((bone, i) => [bone.name, i]));
  const positions: number[] = [], skin: PmxSkin[] = [], faces: number[] = [];
  all.forEach((bone, i) => {
    if (bone.bare || !bone.tip) return;
    const [ax, ay, az] = bone.at, [bx, by, bz] = bone.tip, r = bone.thick ?? 0.12, d = [bx - ax, by - ay, bz - az], long = Math.hypot(...d);
    const side = Math.abs(d[1]) > long * 0.7 ? [1, 0, 0] : [0, 1, 0], u = cross(d, side), v = cross(d, u), first = positions.length / 3;
    for (let ring = 0; ring < 4; ring++) for (let k = 0; k < 6; k++) {
      const a = k / 6 * Math.PI * 2, t = ring / 3;
      for (let c = 0; c < 3; c++) positions.push([ax, ay, az][c] + d[c] * t + r * (Math.cos(a) * u[c] + Math.sin(a) * v[c]));
      skin.push({ deform: 0, bones: [i], weights: [1] });
      if (ring < 3) { const p = first + ring * 6 + k, q = first + ring * 6 + (k + 1) % 6; faces.push(p, q, p + 6, q, q + 6, p + 6); }
    }
  });
  return writePmx({ positions, skin, faces, morphs: [], bones: all.map(bone => ({ name: bone.name, parent: bone.on ? index.get(bone.on)! : -1, position: bone.at, ...(bone.grant ? { grant: bone.grant } : {}) })), ...more });
}
function cross(a: readonly number[], b: readonly number[]): number[] { const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...c) || 1; return c.map(x => x / l); }
/** Loaded as the app loads it (no textures). */
export async function looseModel(extra?: readonly LooseBone[], more?: Partial<PmxWriteModel>) {
  const f = await meshFromBytes(Buffer.from(loosePmx(extra, more))), bone = (name: string) => { const b = f.mesh.skeleton.bones.find(x => x.name === name); if (!b) throw new Error(`no ${name}`); return b; };
  f.mesh.updateMatrixWorld(true);
  return { ...f, bone };
}
