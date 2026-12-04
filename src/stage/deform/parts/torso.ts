/**
 * The soft layer's parts, step 3: the rib cage and the shoulders, what breathing moves. Everything the upper-body bones carry
 * (skin, and the coat, scarf or bust bones hung on them) minus the neck, head and arms, fading to 0 towards the belly below, the
 * neck above and the arms at the sides, so the breath leaves no step at any of them.
 */
import { groupMean, prepOf, smoothstep, type Prep } from './prep';
import type { Found, PartFrame, PartSource, TorsoPart } from './types';

const cache = new WeakMap<PartSource, Found<TorsoPart>>();

export function findTorso(source: PartSource): Found<TorsoPart> {
  let found = cache.get(source);
  if (!found) { found = computeTorso(prepOf(source)); cache.set(source, found); }
  return found;
}

const none = (why: string): Found<TorsoPart> => ({ part: null, sure: 0, why });

function computeTorso(prep: Prep): Found<TorsoPart> {
  const { source } = prep;
  const spine = source.bone('upperBody'), chest = source.bone('upperBody2'), neck = source.bone('neck');
  const armL = source.bone('armLeft'), armR = source.bone('armRight');
  const missing = ([['上半身骨', spine], ['脖子关节', neck], ['左上臂骨', armL], ['右上臂骨', armR]] as const).filter(([, i]) => i < 0).map(([name]) => name); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  if (missing.length) return none(`没有找到${missing.join('、')}`); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  const a = source.bones[armL].rest, b = source.bones[armR].rest, n = source.bones[neck].rest, s = source.bones[spine].rest;
  const span = Math.abs(a[0] - b[0]);
  if (!(span > prep.height * 0.05) || !(n[1] - s[1] > prep.height * 0.04)) return none('肩宽或上身高度和身高对不上，骨头位置不可信'); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  // Bones the rib cage owns: the spine bones, their other children (bust, coat, scarf bones), the shoulders; not neck, head, arms, legs.
  const stop = new Set<number>();
  for (const slot of ['neck', 'head', 'armLeft', 'armRight', 'lowerBody', 'legLeft', 'legRight', 'waist', 'center', 'root'] as const) { const i = source.bone(slot); if (i >= 0) stop.add(i); }
  const owned = prep.subtree(spine, stop);
  if (chest >= 0 && !owned[chest]) owned[chest] = 1;
  for (const slot of ['shoulderLeft', 'shoulderRight'] as const) { const i = source.bone(slot); if (i >= 0) owned[i] = 1; }
  const hips = source.bone('lowerBody'), hipY = hips >= 0 ? source.bones[hips].rest[1] : -Infinity;
  const carried = groupMean(prep, p => prep.weightOn(p, owned));
  // The envelope in the model's own proportions: the shoulder line is the arm joints' height, the waist the spine bone's.
  const shoulderY = (a[1] + b[1]) / 2, waistY = s[1], height = Math.max(1e-6, Math.max(shoulderY, n[1]) - waistY), half = span / 2;
  const values = new Float32Array(prep.groups), p3: [number, number, number] = [0, 0, 0];
  let count = 0, sum = 0;
  for (let g = 0; g < prep.groups; g++) {
    if (!(carried[g] > 0.001)) continue;
    prep.groupPos(g, p3);
    const [x, y, z] = p3;
    const belly = smoothstep(waistY + 0.05 * height, waistY + 0.45 * height, y);                    // 0 at the waist, 1 at the lower ribs
    const toNeck = Math.hypot(x - n[0], y - n[1], 0.5 * (z - n[2])) / half;                           // the neck's column, in half shoulder spans
    const neckFade = smoothstep(0.12, 0.55, toNeck);
    const side = 1 - smoothstep(1.0, 1.35, Math.abs(x - (a[0] + b[0]) / 2) / half);                   // 1 out to the arm joints, 0 on the arm itself
    const top = 1 - smoothstep(shoulderY + 0.1 * height, shoulderY + 0.4 * height, y);                // nothing above the shoulders but the neck's skin
    const w = carried[g] * belly * neckFade * side * top * smoothstep(hipY, hipY + 0.1 * height, y); // strictly 0 at the hips and below: feet stay planted
    values[g] = w;
    if (w > 0.2) { count++; sum += w; }
  }
  if (count < 50) return none(`上半身骨带着的点只有 ${count} 个，认不出胸腔`); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  const origin = source.bones[chest >= 0 ? chest : spine].rest;
  const frame: PartFrame = { bone: chest >= 0 ? chest : spine, origin, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], size: span };
  // Sure: the bones are all there; a model with no chest bone still breathes from the spine, a little less sure.
  const sure = Math.min(chest >= 0 ? 1 : 0.8, Math.min(1, count / 300));
  return { part: { frame, weights: prep.spread(values) }, sure, why: `${count} 个位置（权重和 ${sum.toFixed(0)}），${chest >= 0 ? '有胸骨' : '没有胸骨，用上半身骨'}` }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
}
