/**
 * Each point's own numbers for her cloth on the floor (sleep-ground.ts), in a texture (I-308, the walk through in the real app, docs/claude/2026-12-28-sleepy-way-round13.md).
 *
 * A draw has sixteen vertex attributes and no more: her own take five, a pulled lock of hair one, the jelly two, the soft layer seven. Two of ours on
 * top made seventeen, the graphics card refused the shader, and in the app (never on a render page, which has not all of them) Mumi's hair was not
 * drawn at all. So ours come out of a texture, by the number the point has in its mesh. Only meshes that share a material cannot be told apart that
 * way (a uniform is the material's): those have one attribute, where each point is in the texture.
 */
import { BufferAttribute, DataTexture, FloatType, NearestFilter, RGBAFormat, type Material, type SkinnedMesh } from 'three';

/** Which point, for meshes that share a material. */
export const AT = 'shClothAt';
const WIDE = 1024;
/** Two texels a point: its shares, and where it hangs as she stands. */
export const CLOTH_MAP = `uniform highp sampler2D shCloth; uniform int shClothFrom;
vec4 shOfPoint(int at) { return texelFetch(shCloth, ivec2(at % ${WIDE}, at / ${WIDE}), 0); }`;
/** `shared`: more than one mesh is drawn with it. */
export const clothDeclared = (shared: boolean): string => `${CLOTH_MAP}\n${shared ? `attribute float ${AT};\n` : ''}`;
export const clothPlace = (shared: boolean): string => shared ? `int(${AT} + 0.5)` : 'shClothFrom + gl_VertexID';

export interface ClothPart { readonly mesh: SkinnedMesh; readonly hem: BufferAttribute; readonly worn?: BufferAttribute }

export class ClothMap {
  readonly texture: DataTexture;
  private readonly from: number[] = [];
  private readonly given = new Map<SkinnedMesh, BufferAttribute>();
  constructor(private readonly parts: readonly ClothPart[]) {
    let points = 0; for (const { hem } of parts) { this.from.push(points); points += hem.count; }
    const high = Math.max(1, Math.ceil(points * 2 / WIDE)), data = new Float32Array(WIDE * high * 4);
    parts.forEach(({ hem, worn }, m) => { for (let v = 0; v < hem.count; v++) {
      const at = (this.from[m] + v) * 8; for (let k = 0; k < 4; k++) data[at + k] = hem.getComponent(v, k);
      if (worn) for (let k = 0; k < 3; k++) data[at + 4 + k] = worn.getComponent(v, k);
    } });
    this.texture = new DataTexture(data, WIDE, high, RGBAFormat, FloatType); this.texture.minFilter = this.texture.magFilter = NearestFilter; this.texture.needsUpdate = true;
  }
  /** A material as it is drawn now: whether meshes share it, and where in the texture its mesh starts. */
  use(material: Material): { shared: boolean; from: number } {
    const its = this.parts.flatMap(({ mesh }, m) => ([] as Material[]).concat(mesh.material).includes(material) ? [m] : []);
    if (its.length > 1) for (const m of its) this.number(m);
    return { shared: its.length > 1, from: this.from[its[0]] ?? 0 };
  }
  private number(m: number): void {
    const { mesh, hem } = this.parts[m]; if (this.given.has(mesh)) return;
    const at = new BufferAttribute(Float32Array.from({ length: hem.count }, (_, v) => this.from[m] + v), 1); this.given.set(mesh, at); mesh.geometry.setAttribute(AT, at);
  }
  dispose(): void {
    for (const [mesh, at] of this.given) if (mesh.geometry.getAttribute(AT) === at) mesh.geometry.deleteAttribute(AT);
    this.given.clear(); this.texture.dispose();
  }
}
