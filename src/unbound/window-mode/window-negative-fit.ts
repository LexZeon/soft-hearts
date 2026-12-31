/** What of a cross or a sorry face the loaded model has shapes for (crossShapes), and the two arms folded (foldedArm). Pure. */
import type { MorphSlot } from '../../../shared/actions';
import { DOWN_SHAPES, FROWN, SIDE_SHAPES, type TasteModel } from '../../../shared/mood';
import { mixShape, type HandShapeTable, type HandTarget, type V3 } from '../arm-reach-types';

/** Whole, or a left and a right (both or neither): VRoid's parts, a VRM's standard names for them, and what MMD and ARKit faces call it. */
const EYES_CROSS = 'eyesCross|Fcl_EYE_Angry', EYES_CROSS_PAIR = ['eye_angry_geo_L', 'eye_angry_geo_R'] as const, EYES_SAD = 'eyesSad|Fcl_EYE_Sorrow', EYES_SAD_PAIR = ['eye_sad_geo_L', 'eye_sad_geo_R'] as const;
const EYES_DOWN_PAIR = ['eye_downcast_geo_L', 'eye_downcast_geo_R'] as const, VROID_SULK = 'mouthSulk|Fcl_MTH_Angry', MOUTH_CROSS = 'mouthSulk|Fcl_MTH_Angry|∧|∧口|mouth_angry_geo_C', MOUTH_SAD = 'mouthSad|Fcl_MTH_Sorrow', MOUTH_SAD_WHOLES = ['mouth_sad_geo_C', 'mouth_sed_geo_C'], MOUTH_LARGE = 'mouthLarge|Fcl_MTH_Large', BROW_SAD = 'browSorry|Fcl_BRW_Sorrow', CHEEKS = 'cheekPuff|cheek_puff|ぷくー|ぷく|頬膨らみ'; // ui-zh-ok: 模型里形变的名字
/** How much more of VRoid's angry brows, and how much lifted back (measured on two of them: 0 lifted lay over the eyes like glasses, 0.75 read as sorry, or as nothing). */
const BROWS = { more: 0.75, lift: 0.5 } as const;
export interface CrossFace { /** Her eyes are on you, by this much. */ looks: number; sad: number; down: number; crossEyes: number; crossMouth: number; sadEyes: number; sadMouth: number; pout: number; puff: number; angry: number }

export function crossShapes(f: CrossFace, model: TasteModel): { named: Record<string, number>; lids: number; pucker: number; mouthDone: boolean } {
  const named: Record<string, number> = {}; let lids = 0, pucker = 0;
  const put = (name: string, value: number) => { if (value > 0) named[name] = Math.min(1, Math.max(named[name] ?? 0, value)); };
  const whole = (list: string, pair: readonly [string, string] | null, value: number): boolean => { if (model.named(list)) { put(list, value); return true; } if (pair?.every(n => model.named(n))) { for (const n of pair) put(n, value); return true; } return false; };
  if (whole(EYES_CROSS, EYES_CROSS_PAIR, f.crossEyes)) { if (SIDE_SHAPES.squint.every(n => model.named(n))) for (const n of SIDE_SHAPES.squint) put(n, 0.45 * f.crossEyes); } // wide open under cross brows they looked calm from where you sit
  else { if (SIDE_SHAPES.squint.every(n => model.named(n))) for (const n of SIDE_SHAPES.squint) put(n, 0.8 * f.crossEyes); else lids = 0.3 * f.crossEyes; } // fallback: a squint, else lower lids
  if (f.angry > 0 && model.named(FROWN.more)) { put(FROWN.more, BROWS.more * f.angry); if (model.named(FROWN.lift)) put(FROWN.lift, BROWS.lift * f.angry); } // VRoid's angry brows: more of them, and lifted off her eyes (I-312)
  if (EYES_DOWN_PAIR.every(n => model.named(n))) for (const n of EYES_DOWN_PAIR) put(n, 0.35 * f.sadEyes * (1 - f.looks)); // her lids cast down, not round and pleading, unless she looks up
  whole(EYES_SAD, EYES_SAD_PAIR, f.sadEyes * (EYES_DOWN_PAIR.every(n => model.named(n)) ? 0.8 : 1));
  if (f.sad > 0) whole(BROW_SAD, null, f.sad); // VRoid's sad brows once more: the expression alone hardly moves them
  const MOUTH_SAD_WHOLE = MOUTH_SAD_WHOLES.find(n => model.named(n)) ?? MOUTH_SAD_WHOLES[0], own = f.sadMouth > 0 && model.named(MOUTH_SAD_WHOLE), vroid = model.named(VROID_SULK), frowns = SIDE_SHAPES.down.every(n => model.named(n));
  if (own) { put(MOUTH_SAD_WHOLE, f.sadMouth); if (frowns) for (const n of SIDE_SHAPES.down) put(n, f.down); } else if (f.sadMouth > 0 && model.named(MOUTH_SAD)) put(MOUTH_SAD, 0.3 * f.sadMouth);
  if (vroid && f.down > 0) put(VROID_SULK, f.down); // VRoid's Fcl_MTH_Down moves the whole mouth: its shut sulking one has the corners down
  const cross = Math.max(f.crossMouth, 0.9 * f.pout), bent = f.crossMouth > 0 && frowns && model.named(MOUTH_SAD_WHOLE); if (bent) { put(MOUTH_SAD_WHOLE, f.crossMouth); for (const n of SIDE_SHAPES.down) put(n, f.crossMouth); } // a whole bent mouth where it has one: its ∧ is a flat line
  const crossed = bent || whole(MOUTH_CROSS, null, cross); if (vroid && cross > 0) { if (model.named(MOUTH_LARGE)) put(MOUTH_LARGE, 0.8 * f.crossMouth); if (model.named(MOUTH_SAD)) put(MOUTH_SAD, 0.7 * cross); } // VRoid's sulk is a flat line, from where you sit a smile: bent down with its sad one, and wide
  if (!crossed && Math.max(f.crossMouth, f.pout) > 0) { const v = Math.max(f.crossMouth, f.pout); if (model.named(DOWN_SHAPES)) put(DOWN_SHAPES, v); else if (SIDE_SHAPES.down.every(n => model.named(n))) for (const n of SIDE_SHAPES.down) put(n, v); else pucker = 0.6 * v; } // fallback: the corners down, else pursed
  if (f.puff > 0) put(CHEEKS, 0.8 * f.puff);
  return { named, lids, pucker, mouthDone: own || vroid || (crossed && f.crossMouth > 0.05) };
}

const V = (x: number, y: number, z: number): V3 => ({ x, y, z });
const CLOSED: HandShapeTable = (() => { const finger = [[82, 0], [96, 0], [66, 0]] as const; return { thumb: [[40, -20], [70, 0], [50, 0]], fingers: [finger, finger, finger, finger], thumbTo: { by: 1, to: [V(0.3,0.92,0.25), V(-0.3,0.85,0.42), V(-0.75,0.5,0.42)] } }; })(); // the thumb over her fingers: turned as far as they are, it stood out of the fist like a hook
const RESTING: HandShapeTable = (() => { const finger = [[14, 0], [22, 0], [14, 0]] as const; return { thumb: [[20, -8], [12, 0], [10, 0]], fingers: [finger, finger, finger, finger] }; })();
const LIMP: HandShapeTable = { ...RESTING, thumb: [[34, 6], [14, 0], [10, 0]], thumbTo: { by: 1, to: [V(0.45, 0.85, 0.28), V(0.2, 0.95, 0.25), V(0.1, 0.97, 0.25)] } }; // the thumb along the hand: standing off it, it looked like a claw
const HOLDING: HandShapeTable = (() => { const finger = [[34, 0], [40, 0], [26, 0]] as const; return { thumb: [[20, -4], [14, 0], [12, 0]], fingers: [finger, finger, finger, finger] }; })();
const OPEN: HandShapeTable = { thumb: [[0, -14], [6, 0], [4, 0]], fingers: [[[4, 8], [10, 0], [8, 0]], [[2, 2], [8, 0], [6, 0]], [[4, -4], [10, 0], [8, 0]], [[8, -10], [14, 0], [10, 0]]] };
const aimed = (weight: number, fingers: HandShapeTable, upper: V3, fore: V3, hand: V3, palm: V3, off = 0): HandTarget => ({ pose: 'aim', weight, wave: 0, mood: true, fingers, aim: { upper, fore, hand, palm, ...(off > 0 ? { off } : {}) } });
type Side = 'left' | 'right';

/** One arm of the two folded: elbows a little out, the forearms across her; `over` 1: this hand lies on her other arm; 0: it goes in under that one; between, when she changes them. In her chest's frame (x her left, y up, z before her). */
export function foldedArm(side: Side, weight: number, over: number): HandTarget {
  const s = side === 'left' ? 1 : -1;
  const above = aimed(weight, RESTING, V(0.42 * s, -0.8, 0.42), V(-0.95 * s, 0.13, 0.3), V(-0.92 * s, 0.3, -0.2), V(-0.2 * s, -0.25, -0.95)),
    below = aimed(weight, RESTING, V(0.42 * s, -0.84, 0.28), V(-0.96 * s, 0.13, 0.1), V(-0.88 * s, 0.34, -0.3), V(-0.3 * s, -0.1, -0.95));
  return betweenArms(side, below, above, over, weight);
}
/** An arm held stiff at her side, the hand shut; `before` 0: straight and a little behind her … 1: drawn in before her thighs. */
export function shutHand(side: Side, weight: number, before: number): HandTarget {
  const s = side === 'left' ? 1 : -1, b = Math.min(1, Math.max(0, before, 1 - weight)), out = 0.3 * Math.sin(Math.PI * Math.min(1, Math.max(0, weight))); // from before her, out round her thigh, to her side
  return aimed(weight, CLOSED, V((0.33 + 0.02 * b + out) * s, -0.93, 0.02 + 0.1 * b), V((0.14 - 0.1 * b) * s, -0.95, 0.3 + 0.04 * b), V((0.1 - 0.1 * b) * s, -0.97, 0.1 + 0.15 * b), V(-1 * s, 0, 0.2 - 0.7 * b), 1);
}
/** An arm let hang, no strength in it. */
export function limpArm(side: Side, weight: number): HandTarget {
  const s = side === 'left' ? 1 : -1, out = 0.22 * Math.sin(Math.PI * Math.min(1, Math.max(0, weight)));
  return aimed(weight, LIMP, V((0.28 + out) * s, -0.94, 0.16), V(0.05 * s, -0.93, 0.4), V(0, -0.98, 0.18), V(-0.45 * s, 0, -0.9), 1);
}
/** The arm the other hand has hold of: hanging, drawn in to her. */
export function heldArm(side: Side, weight: number): HandTarget {
  const s = side === 'left' ? 1 : -1;
  return aimed(weight, LIMP, V(0.13 * s, -0.95, 0.24), V(0.04 * s, -0.95, 0.3), V(0, -0.98, 0.18), V(-0.6 * s, 0, -0.8), 1);
}
/** The hand that has hold of her other arm, just under its elbow: this elbow out before her, not in her side. */
export function holdingHand(side: Side, weight: number): HandTarget {
  const s = side === 'left' ? 1 : -1, out = 0.3 * Math.sin(Math.PI * Math.min(1, Math.max(0, weight))); // round before her, not through her
  return aimed(weight, HOLDING, V(-0.06 * s, -0.84, 0.52), V(-0.96 * s, -0.12, 0.02 + out), V(-0.86 * s, -0.04, -0.4 + out), V(-0.42 * s, -0.1, -0.9));
}
/** A hand caught to her chest; `high`: the one above, when both are. */
export function handToChest(side: Side, weight: number, high: boolean): HandTarget {
  const s = side === 'left' ? 1 : -1;
  return aimed(weight, RESTING, V(0.36 * s, -0.86, 0.3), V(-0.66 * s, high ? 0.62 : 0.46, 0.5), V(-0.72 * s, high ? 0.66 : 0.5, -0.12), V(-0.1 * s, -0.12, -0.98));
}
/** A hand jerked up low before her waist, close to her, half open, the palm down: caught at whatever she was doing. Higher or flat to you it said "stop" or "hello". */
export function caughtHand(side: Side, weight: number, high: boolean): HandTarget {
  const s = side === 'left' ? 1 : -1;
  return aimed(weight, OPEN, V(0.34 * s, -0.92, -0.16), V(-0.12 * s, high ? 0.2 : 0.02, 0.95), V(-0.16 * s, high ? 0.62 : 0.4, 0.76), V(-0.42 * s, -0.7, 0.55));
}
const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z, cross = (a: V3, b: V3) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
const mix = (a: V3, b: V3, u: number) => V(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, a.z + (b.z - a.z) * u), unit = (a: V3) => { const l = Math.hypot(a.x, a.y, a.z) || 1; return V(a.x / l, a.y / l, a.z / l); };
const flat = (palm: V3, fingers: V3) => unit(mix(palm, V(palm.x - fingers.x, palm.y - fingers.y, palm.z - fingers.z), dot(palm, fingers)));
/** `v` turned about the unit axis by `angle`. */
const about = (v: V3, axis: V3, angle: number): V3 => { const c = Math.cos(angle), n = Math.sin(angle), k = dot(axis, v) * (1 - c), x = cross(axis, v); return V(v.x * c + x.x * n + axis.x * k, v.y * c + x.y * n + axis.y * k, v.z * c + x.z * n + axis.z * k); };
/** Which way round a palm is being turned, kept while it is: with both ends moving, the nearer way may become the other one. */
export interface PalmTurn { by?: number }
/** From one direction to another at an even turn (mixed straight, two that point apart cross in a frame). */
const swing = (a: V3, b: V3, u: number): V3 => { const from = unit(a), to = unit(b), axis = cross(from, to), l = Math.hypot(axis.x, axis.y, axis.z); return l < 1e-6 ? unit(mix(from, to, u)) : about(from, unit(axis), u * Math.atan2(l, dot(from, to))); };
/** From one such arm to another, `u` of the way: the arm and the fingers by the straightest way, the palm turned about them, by her own middle: the two directions mixed stood still and then turned the hand over in one frame. */
export function betweenArms(side: Side, a: HandTarget, b: HandTarget, u: number, weight: number, turn: PalmTurn = {}): HandTarget {
  if (!(u > 0) || u >= 1) { turn.by = undefined; return { ...(u > 0 ? b : a), weight }; }
  const p = a.aim!, q = b.aim!, from = unit(p.hand), to = unit(q.hand), hand = swing(from, to, u), bring = (v: V3, end: V3) => { const axis = cross(from, end), l = Math.hypot(axis.x, axis.y, axis.z); return l < 1e-6 ? v : about(v, unit(axis), Math.atan2(l, dot(from, end))); };
  const start = flat(p.palm, from), carried = bring(start, to), end = flat(q.palm, to), by = Math.atan2(dot(cross(carried, end), to), dot(carried, end)), inward = side === 'left' ? -1 : 1;
  const other = by > 0 ? by - 2 * Math.PI : by + 2 * Math.PI, way = turn.by !== undefined ? by + 2 * Math.PI * Math.round((turn.by - by) / (2 * Math.PI)) : Math.abs(by) > 2.6 && about(carried, to, other / 2).x * inward > about(carried, to, by / 2).x * inward ? other : by; turn.by = way;
  return aimed(weight, mixShape(a.fingers as HandShapeTable, b.fingers as HandShapeTable, u), swing(p.upper, q.upper, u), swing(p.fore, q.fore, u), hand, about(bring(start, hand), hand, way * u), (p.off ?? 0) * (1 - u) + (q.off ?? 0) * u);
}
/** Two of her looks asking for the same arm: `over` by its weight, what is left of it `under`'s; one goes as the other comes. */
export function overArm(side: Side, under: HandTarget | null, over: HandTarget | null, turn: PalmTurn = {}): HandTarget | null {
  if (!over || over.weight <= 0 || !under || under.weight <= 0) { turn.by = undefined; return over && over.weight > 0 ? over : under; }
  const both = over.weight + under.weight * (1 - over.weight); return betweenArms(side, under, over, over.weight / both, both, turn);
}
