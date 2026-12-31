/**
 * VRM 0.x MToon materials → the VRM 1.0 MToon extension (VRMC_materials_mtoon), so one MToon loader shows both (I-152 step 1; the
 * user agreed to show 0.x models in step 1). VRM 0.x keeps each MToon material's Unity shader properties in
 * extensions.VRM.materialProperties; this writes the equivalent 1.0 material definition into the glTF JSON before the materials
 * are read. Our own translation of the two published specifications (vrm-c/vrm-specification: 0.x materialProperties, 1.0
 * VRMC_materials_mtoon and its migration notes); nothing copied. Pure JSON in, JSON out: the input object is changed in place.
 *
 * Only "VRM/MToon" materials are translated. The 0.x unlit shaders (VRM/UnlitTexture …) already carry a glTF material with
 * KHR_materials_unlit, which the glTF loader shows as it is.
 */

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Obj : null;
const num = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const vec4 = (value: unknown, fallback: [number, number, number, number]): [number, number, number, number] =>
  Array.isArray(value) && value.length >= 4 && value.slice(0, 4).every(v => typeof v === 'number' && Number.isFinite(v)) ? [value[0], value[1], value[2], value[3]] : fallback;
/** 0.x colours are gamma (sRGB) values; 1.0 factors are linear. */
const linear = (value: number) => Math.pow(Math.max(0, value), 2.2);
const linearRgb = (color: readonly number[]): [number, number, number] => [linear(color[0]), linear(color[1]), linear(color[2])];
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Where _MainTex lies on her, and with it every texture of the material. A 0.x file writes the OFFSET first and the scale after it ([0, 0, 1, 1]: left as
 * it is; every exporter's files do), not in the order of Unity's own _MainTex_ST, and counts v from the bottom, glTF from the top.
 * Read the other way round (until 2026-12-28) that was a scale of nothing: one point of the picture all over her, no eyes, no mouth, one colour.
 * A scale of nothing is never meant: the two are taken as swapped if the first pair could be a scale, and as left alone otherwise.
 */
function textureTransform(value: unknown): Obj {
  let [offsetX, offsetY, scaleX, scaleY] = vec4(value, [0, 0, 1, 1]);
  if (scaleX === 0 && scaleY === 0) [offsetX, offsetY, scaleX, scaleY] = offsetX && offsetY ? [0, 0, offsetX, offsetY] : [0, 0, 1, 1];
  if (offsetX === 0 && offsetY === 0 && scaleX === 1 && scaleY === 1) return {};
  return { extensions: { KHR_texture_transform: { offset: [offsetX, 1 - scaleY - offsetY], scale: [scaleX, scaleY] } } };
}

/** The properties lie in the order of the glTF's own materials; two of them may bear one name. -1: there is no such material. */
export function vrm0MaterialIndex(materials: readonly unknown[], at: number, name: unknown): number {
  return obj(materials[at])?.name === name ? at : materials.findIndex(material => obj(material)?.name === name);
}

/**
 * Which of her see-through parts is drawn after which. A 0.x file numbers them as it likes (2501, 3000, 4500 …); 1.0 knows ten steps, -9 to 0, and
 * ten more for those that also write depth, 0 to 9. So each group keeps its order, not its numbers: the last of the plain ones is 0, the first of the
 * others. Cut to nine from 3000 on (until 2026-12-28) all below 2992 became one step. A group of more than ten shares its last step.
 */
function queueSteps(properties: readonly unknown[]): (property: Obj) => number {
  const plain = new Set<number>(), deep = new Set<number>();
  const groupOf = (property: Obj) => { const mode = num(obj(property.floatProperties)?._BlendMode, 0); return mode === 2 ? plain : mode === 3 ? deep : null; };
  const queueOf = (property: Obj) => num(property.renderQueue, 3000);
  for (const value of properties) { const property = obj(value); if (property?.shader === 'VRM/MToon') groupOf(property)?.add(queueOf(property)); }
  const inOrder = new Map([plain, deep].map(group => [group, [...group].sort((a, b) => a - b)]));
  return property => {
    const group = groupOf(property);
    if (!group) return 0;
    const order = inOrder.get(group)!, at = order.indexOf(queueOf(property));
    return group === plain ? Math.max(-9, at - order.length + 1) : Math.min(9, at);
  };
}

export interface Vrm0MtoonResult { translated: number; skipped: number }

/** Translates every 0.x MToon material of `json` (a parsed glTF with extensions.VRM) in place. */
export function translateVrm0Materials(json: Obj): Vrm0MtoonResult {
  const vrm = obj(obj(json.extensions)?.VRM);
  const materials = Array.isArray(json.materials) ? json.materials as unknown[] : [];
  const properties = Array.isArray(vrm?.materialProperties) ? vrm!.materialProperties as unknown[] : [];
  const textureCount = Array.isArray(json.textures) ? json.textures.length : 0;
  const queueStep = queueSteps(properties);
  let translated = 0, skipped = 0;
  for (const [at, value] of properties.entries()) {
    const property = obj(value);
    if (!property || property.shader !== 'VRM/MToon') { skipped++; continue; }
    const index = vrm0MaterialIndex(materials, at, property.name);
    if (index < 0) { skipped++; continue; }
    const floats = obj(property.floatProperties) ?? {}, vectors = obj(property.vectorProperties) ?? {}, textures = obj(property.textureProperties) ?? {};
    const texture = (key: string, extra: Obj = {}): Obj | undefined => {
      const at = textures[key];
      return Number.isInteger(at) && (at as number) >= 0 && (at as number) < textureCount ? { index: at, ...extra } : undefined;
    };
    const transform = textureTransform(vectors._MainTex);
    const withTransform = (key: string, extra: Obj = {}) => texture(key, { ...transform, ...extra });

    const blendMode = num(floats._BlendMode, 0); // 0 opaque, 1 cutout, 2 transparent, 3 transparent with z-write
    const transparent = blendMode === 2 || blendMode === 3, cutout = blendMode === 1;
    const color = vec4(vectors._Color, [1, 1, 1, 1]);
    const shadeShift = num(floats._ShadeShift, 0), shadeToony = num(floats._ShadeToony, 0.9);
    // 1.0's shading shift and toony factors from 0.x's (the specification's migration formulas).
    const shadingToonyFactor = clamp01(shadeToony + (1 - shadeToony) * (0.5 + 0.5 * shadeShift));
    const shadingShiftFactor = -shadeShift - (1 - shadingToonyFactor);
    const outlineMode = num(floats._OutlineWidthMode, 0);
    const outlineWidthMode = outlineMode === 1 ? 'worldCoordinates' : outlineMode === 2 ? 'screenCoordinates' : 'none';
    // World widths are centimetres; screen widths a hundredth of half the picture's height, which is how the MToon shader takes the 1.0 factor too.
    const outlineWidthFactor = outlineWidthMode === 'none' ? 0 : num(floats._OutlineWidth, 0) * 0.01;
    const mtoon: Obj = {
      specVersion: '1.0',
      transparentWithZWrite: blendMode === 3,
      renderQueueOffsetNumber: queueStep(property),
      shadeColorFactor: linearRgb(vec4(vectors._ShadeColor, [0.97, 0.81, 0.86, 1])),
      ...(texture('_ShadeTexture') ? { shadeMultiplyTexture: withTransform('_ShadeTexture') } : {}),
      shadingShiftFactor, shadingToonyFactor,
      giEqualizationFactor: clamp01(1 - num(floats._IndirectLightIntensity, 0.1)),
      ...(texture('_SphereAdd') ? { matcapFactor: [1, 1, 1], matcapTexture: texture('_SphereAdd') } : { matcapFactor: [0, 0, 0] }),
      parametricRimColorFactor: linearRgb(vec4(vectors._RimColor, [0, 0, 0, 1])),
      ...(texture('_RimTexture') ? { rimMultiplyTexture: withTransform('_RimTexture') } : {}),
      rimLightingMixFactor: num(floats._RimLightingMix, 0),
      parametricRimFresnelPowerFactor: num(floats._RimFresnelPower, 1),
      parametricRimLiftFactor: num(floats._RimLift, 0),
      outlineWidthMode, outlineWidthFactor,
      ...(texture('_OutlineWidthTexture') ? { outlineWidthMultiplyTexture: withTransform('_OutlineWidthTexture') } : {}),
      outlineColorFactor: linearRgb(vec4(vectors._OutlineColor, [0, 0, 0, 1])),
      outlineLightingMixFactor: num(floats._OutlineColorMode, 0) === 1 ? num(floats._OutlineLightingMix, 1) : 0,
      ...(texture('_UvAnimMaskTexture') ? { uvAnimationMaskTexture: withTransform('_UvAnimMaskTexture') } : {}),
      uvAnimationScrollXSpeedFactor: num(floats._UvAnimScrollX, 0),
      uvAnimationScrollYSpeedFactor: -num(floats._UvAnimScrollY, 0), // Unity's v runs the other way
      uvAnimationRotationSpeedFactor: num(floats._UvAnimRotation, 0),
    };
    const emission = linearRgb(vec4(vectors._EmissionColor, [0, 0, 0, 1]));
    const material: Obj = {
      name: property.name,
      alphaMode: transparent ? 'BLEND' : cutout ? 'MASK' : 'OPAQUE',
      ...(cutout ? { alphaCutoff: num(floats._Cutoff, 0.5) } : {}),
      doubleSided: num(floats._CullMode, 2) === 0,
      pbrMetallicRoughness: { baseColorFactor: [...linearRgb(color), color[3]], ...(texture('_MainTex') ? { baseColorTexture: withTransform('_MainTex') } : {}), metallicFactor: 0, roughnessFactor: 0.9 },
      ...(texture('_BumpMap') ? { normalTexture: withTransform('_BumpMap', { scale: num(floats._BumpScale, 1) }) } : {}),
      emissiveFactor: emission,
      ...(texture('_EmissionMap') ? { emissiveTexture: withTransform('_EmissionMap') } : {}),
      extensions: { VRMC_materials_mtoon: mtoon },
    };
    materials[index] = material;
    translated++;
  }
  if (translated) {
    const used = Array.isArray(json.extensionsUsed) ? json.extensionsUsed as unknown[] : (json.extensionsUsed = []) as unknown[];
    for (const name of ['VRMC_materials_mtoon', 'KHR_texture_transform']) if (!used.includes(name)) used.push(name);
  }
  return { translated, skipped };
}
