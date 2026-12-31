/**
 * What each way looks like over about 3 seconds (sampleTaste), and how it lands on the model that is loaded (fitTaste). Sizes are by
 * what shows on the face at the small window's size; the head and the look carry it where a model's shapes are small or missing. Pure.
 */
import type { TasteWay } from './interface';
import type { MorphSlot } from '../../actions';

/** Face amounts 0–1; head and torso in rad (pitch + = down, yaw + = her left); eyes in rad; `side` is applied by the caller. */
export const TASTE_CHANNELS = ['wide', 'browUp', 'sad', 'angry', 'narrow', 'lids', 'smileEyes', 'smile', 'open', 'o', 'pucker', 'down', 'blush', 'blink',
  'pitch', 'yaw', 'roll', 'torso', 'eyeYaw', 'eyePitch', 'atUser'] as const;
export type TasteChannel = typeof TASTE_CHANNELS[number];
export type TasteSample = Record<TasteChannel, number>;

type Keys = readonly (readonly [s: number, value: number])[];
type Way = { readonly seconds: number } & { readonly tracks: Partial<Record<TasteChannel, Keys>> };

/** up at `from`, there by `to`, held until `until`, back by `end`. */
const hold = (value: number, from: number, to: number, until: number, end: number): Keys => [[from, 0], [to, value], [until, value], [end, 0]];

const WAYS: Readonly<Record<TasteWay, Way>> = Object.freeze({
  // Loved, openly: eyes wide and bright, brows up, the chin lifts; then the eyes melt into a smile.
  shine: { seconds: 3.4, tracks: {
    wide: [[0, 0], [0.22, 1], [1.2, 0.9], [1.55, 0]], browUp: [[0, 0], [0.22, 1], [1.2, 0.8], [1.8, 0.2], [2.8, 0]],
    open: hold(0.6, 0.05, 0.3, 1.3, 1.8), smile: hold(1, 0.05, 0.35, 2.8, 3.4), smileEyes: [[1.1, 0], [1.5, 1], [2.8, 1], [3.35, 0]],
    pitch: [[0, 0], [0.3, -0.15], [1.1, -0.11], [1.8, 0.04], [2.8, 0.02], [3.4, 0]], torso: hold(-0.05, 0, 0.35, 1.4, 2.4),
    roll: [[1.2, 0], [1.9, 0.11], [2.8, 0.1], [3.4, 0]], blush: hold(0.45, 0.2, 0.9, 2.6, 3.4), atUser: hold(1, 0, 0.2, 2.8, 3.4) } },
  // Loved, contentedly: eyes shut in a smile, the head tips to one side.
  beam: { seconds: 3.4, tracks: {
    wide: [[0, 0], [0.2, 0.7], [0.55, 0]], browUp: hold(0.6, 0, 0.25, 2.5, 3.2), smileEyes: hold(1, 0.4, 0.8, 2.6, 3.3), smile: hold(1, 0.1, 0.45, 2.8, 3.4),
    open: hold(0.3, 0.3, 0.6, 1.8, 2.4), roll: [[0.3, 0], [0.9, 0.2], [2.6, 0.18], [3.4, 0]], pitch: [[0, 0], [0.25, -0.1], [0.9, 0.03], [2.6, 0.02], [3.4, 0]],
    torso: hold(-0.035, 0, 0.3, 1.2, 2.4), blush: hold(0.55, 0.3, 1, 2.6, 3.4), atUser: hold(1, 0, 0.3, 2.8, 3.4) } },
  // Loved, shyly: a startle of the eyes, she looks down and aside with a blush, then peeks back with her eyes in a smile.
  bashful: { seconds: 3.4, tracks: {
    wide: [[0, 0], [0.2, 0.75], [0.6, 0]], browUp: hold(0.6, 0, 0.2, 0.5, 1), smile: hold(0.85, 0.3, 0.8, 2.7, 3.4), smileEyes: [[1.8, 0], [2.2, 1], [2.9, 1], [3.35, 0]],
    blush: hold(1, 0.2, 0.9, 2.7, 3.4), pitch: hold(0.14, 0.45, 1, 2.4, 3.3), yaw: hold(0.19, 0.45, 1, 2.3, 3.2),
    roll: hold(-0.15, 0.6, 1.2, 2.3, 3.2), eyeYaw: [[0.35, 0], [0.7, 0.14], [1.9, 0.14], [2.3, -0.02], [2.9, 0]], eyePitch: hold(0.13, 0.35, 0.7, 1.9, 2.3),
    atUser: hold(0.6, 0, 0.2, 2.8, 3.4) } },
  // Not to her taste: the brows knit, the mouth corners drop, the eyes narrow and the head draws back; then a small kind smile.
  wince: { seconds: 3.6, tracks: {
    sad: [[0, 0], [0.3, 1], [2, 0.9], [2.6, 0.55], [3.1, 0.5], [3.6, 0]], angry: hold(0.3, 0, 0.3, 1.2, 2), narrow: hold(0.75, 0, 0.3, 1.8, 2.4),
    lids: hold(0.4, 0, 0.3, 1.8, 2.4), down: hold(1, 0.05, 0.4, 1.9, 2.4), smile: [[2.2, 0], [2.75, 0.55], [3.15, 0.5], [3.6, 0]],
    pitch: [[0, 0], [0.35, -0.11], [1.6, -0.08], [2.4, 0.08], [2.9, 0.02], [3.6, 0]], yaw: hold(0.13, 0.1, 0.5, 1.7, 2.5), torso: hold(-0.07, 0, 0.45, 1.8, 2.7),
    atUser: [[0, 0], [2, 0], [2.6, 1], [3.1, 1], [3.6, 0]] } },
  // Not to her taste, politely: the mouth purses to one side of the head, a doubtful squint, then she looks back and smiles it off.
  wry: { seconds: 3.6, tracks: {
    pucker: hold(0.85, 0.1, 0.45, 1.9, 2.4), down: hold(0.55, 0.1, 0.45, 1.9, 2.4), sad: [[0, 0], [0.35, 0.65], [2.2, 0.6], [3, 0.45], [3.6, 0]],
    angry: hold(0.45, 0, 0.35, 1.8, 2.4), narrow: hold(0.55, 0, 0.35, 1.9, 2.5), lids: hold(0.32, 0, 0.35, 1.9, 2.5), roll: hold(0.17, 0.15, 0.7, 2, 2.8),
    pitch: [[0, 0], [0.4, -0.07], [1.8, -0.05], [2.5, 0.06], [3, 0], [3.6, 0]], eyeYaw: hold(-0.12, 0.3, 0.7, 1.7, 2.2), torso: hold(-0.04, 0, 0.5, 1.9, 2.8),
    smile: [[2.3, 0], [2.8, 0.5], [3.2, 0.45], [3.6, 0]], atUser: hold(0.7, 0, 0.3, 2.9, 3.6) } },
  // Not to her taste, shyly: she turns her face aside and hides it, then peeks back with a small smile.
  aside: { seconds: 3.6, tracks: {
    sad: hold(0.85, 0, 0.35, 2.5, 3.5), lids: hold(0.45, 0.2, 0.55, 1.8, 2.4), narrow: hold(0.4, 0.2, 0.55, 1.8, 2.4), down: hold(0.75, 0.1, 0.5, 1.8, 2.3),
    yaw: hold(0.3, 0.1, 0.75, 2, 2.8), pitch: hold(0.1, 0.2, 0.85, 2, 3), torso: hold(-0.05, 0, 0.5, 1.8, 2.7), eyeYaw: [[0.2, 0], [0.6, 0.13], [1.5, 0.13], [2, -0.14], [2.8, -0.08], [3.4, 0]],
    eyePitch: hold(0.08, 0.3, 0.7, 1.5, 2), smile: [[2.2, 0], [2.7, 0.45], [3.1, 0.4], [3.6, 0]] } },
  // Not food: what was that? The head goes over to one side, brows up, a round little mouth, a long look at you.
  tilt: { seconds: 3.4, tracks: {
    browUp: hold(1, 0.05, 0.35, 2.5, 3.2), wide: hold(0.55, 0.05, 0.35, 2.3, 3), o: hold(0.55, 0.2, 0.55, 2, 2.6), down: hold(0.35, 0.9, 1.5, 2.6, 3.2),
    roll: [[0, 0], [0.2, -0.03], [0.85, 0.27], [2.6, 0.26], [3.4, 0]], pitch: hold(-0.05, 0, 0.6, 2.4, 3.2), yaw: hold(-0.06, 0.2, 0.9, 2.4, 3.2),
    atUser: hold(1, 0, 0.3, 2.8, 3.4) } },
  // Not food, a double take: a blink, eyes wide, a second blink, then the head tips and she frowns a little, asking.
  double: { seconds: 3.4, tracks: {
    blink: [[0.1, 0], [0.2, 1], [0.32, 0], [0.62, 0], [0.72, 1], [0.84, 0]], wide: [[0.3, 0], [0.5, 0.9], [1.3, 0.6], [1.9, 0.2], [3, 0]],
    browUp: hold(0.9, 0.3, 0.55, 1.6, 2.2), sad: hold(0.55, 1.6, 2.2, 2.7, 3.3), pucker: hold(0.6, 0.9, 1.4, 2.6, 3.2), pitch: [[0, 0], [0.5, -0.11], [1.2, -0.05], [2.8, -0.02], [3.4, 0]],
    torso: hold(-0.045, 0.3, 0.6, 1.2, 2.2), roll: [[1, 0], [1.6, 0.22], [2.7, 0.2], [3.4, 0]], atUser: hold(1, 0, 0.3, 2.8, 3.4) } },
});

export const tasteSeconds = (way: TasteWay): number => WAYS[way].seconds;

const smooth = (u: number) => u * u * (3 - 2 * u);
function at(keys: Keys, t: number): number {
  if (t <= keys[0]![0] || t >= keys[keys.length - 1]![0]) return 0;
  let i = 1;
  while (t > keys[i]![0]) i++;
  const [t0, v0] = keys[i - 1]!, [t1, v1] = keys[i]!;
  return v0 + (v1 - v0) * smooth((t - t0) / (t1 - t0));
}

/** The way at `t` seconds (all zero before it starts and after it ends). */
export function sampleTaste(way: TasteWay, t: number): TasteSample {
  const out = {} as TasteSample, tracks = WAYS[way].tracks;
  for (const key of TASTE_CHANNELS) { const keys = tracks[key]; out[key] = keys && Number.isFinite(t) ? at(keys, t) : 0; }
  return out;
}

/** What the loaded model has: its expression slots, and whether any of `a|b|c` is a face shape of its own. */
export interface TasteModel { slot(slot: MorphSlot): boolean; named(names: string): boolean }

/** Eyes opened wider than at rest (MMD, ARKit, VRoid names). */
export const WIDE_SHAPES = 'eyeWide|見開き|Fcl_EYE_Spread';
/** Both mouth corners down (a VRM's standard face carries it as mouthCornersDown). */
export const DOWN_SHAPES = 'mouthCornersDown|口角下げ|∧';

/** ARKit faces carry these as a left and a right shape: both are written, or neither (one side alone is a crooked face). */
const sides = (name: string): readonly [string, string] => {
  const snake = name.replace(/[A-Z]/g, letter => '_' + letter.toLowerCase());
  return [`${name}Left|${name}_L|${snake}_left|${snake}_l`, `${name}Right|${name}_R|${snake}_right|${snake}_r`];
};
export const SIDE_SHAPES = Object.freeze({ wide: sides('eyeWide'), down: sides('mouthFrown'), smile: sides('mouthSmile'), squint: sides('eyeSquint'), knit: sides('browDown') });

export interface FittedTaste {
  slots: Partial<Record<MorphSlot, number>>;
  named: Record<string, number>;
  lids: number; blink: number; blush: number;
  head: { pitch: number; yaw: number; roll: number };
  torso: number; eyeYaw: number; eyePitch: number; atUser: number;
}

/** A sample on this model: where it has no such shape, another shape, the lids, the head or the look say it instead. */
/** `side`: 1 or -1; in between only while a caller eases from one to the other. */
export function fitTaste(s: TasteSample, model: TasteModel, side: number): FittedTaste {
  const out: FittedTaste = { slots: {}, named: {}, lids: s.lids, blink: s.blink, blush: s.blush, head: { pitch: s.pitch, yaw: s.yaw * side, roll: s.roll * side },
    torso: s.torso, eyeYaw: s.eyeYaw * side, eyePitch: s.eyePitch, atUser: s.atUser };
  const put = (slot: MorphSlot, value: number) => { if (value > 0) out.slots[slot] = Math.min(1, Math.max(out.slots[slot] ?? 0, value)); };
  const name = (names: string, value: number) => { if (value > 0) out.named[names] = Math.min(1, Math.max(out.named[names] ?? 0, value)); };
  /** The left and right pair, when the model has both. */
  const pair = (shape: keyof typeof SIDE_SHAPES, value: number): boolean => {
    const both = SIDE_SHAPES[shape];
    if (!both.every(names => model.named(names))) return false;
    for (const names of both) name(names, value);
    return true;
  };
  let browUp = s.browUp;
  if (s.wide > 0) {
    if (model.named(WIDE_SHAPES)) name(WIDE_SHAPES, s.wide);
    else if (pair('wide', s.wide)) { /* ARKit's two */ }
    else if (model.slot('surprise')) put('surprise', 0.9 * s.wide); // fallback: no wide-eye shape, the surprised one opens them
    else { browUp = Math.max(browUp, s.wide); out.head.pitch -= 0.06 * s.wide; } // fallback: the brows and the lifted chin
  }
  if (browUp > 0) { if (model.slot('browUp')) put('browUp', browUp); else out.head.pitch -= 0.05 * browUp; } // fallback: the head lifts
  if (s.sad > 0) {
    if (model.slot('sad')) put('sad', s.sad);
    else if (model.slot('angry')) put('angry', 0.5 * s.sad); // fallback: a light knit of the brows
    // fallback: the head tips and the lids come down (never a nod: it would undo the head drawing back)
    else if (!pair('knit', 0.5 * s.sad)) { out.head.roll += 0.09 * s.sad * side; out.lids = Math.max(out.lids, 0.3 * s.sad); }
  }
  if (s.angry > 0) { if (model.slot('angry')) put('angry', s.angry); else pair('knit', s.angry); }
  if (s.narrow > 0) { if (model.slot('jitome')) put('jitome', s.narrow); else { pair('squint', s.narrow); out.lids = Math.max(out.lids, 0.5 * s.narrow); } } // fallback: the lids lower
  // fallback: a squint and half lids
  if (s.smileEyes > 0) { if (model.slot('smileEyes')) put('smileEyes', s.smileEyes); else { pair('squint', s.smileEyes); out.lids = Math.max(out.lids, 0.35 * s.smileEyes); } }
  // fallback: ARKit's two corners, else she smiles with her eyes, once they are no longer held wide
  if (s.smile > 0) { if (model.slot('mouthSmile')) put('mouthSmile', s.smile); else if (!pair('smile', s.smile)) put('smileEyes', 0.8 * s.smile * (1 - s.wide)); }
  if (s.open > 0) put('a', s.open); // an opening: it gives way to speech (no shape: nothing, the eyes carry it)
  if (s.o > 0) { if (model.slot('o')) put('o', s.o); else put('a', 0.5 * s.o); }
  if (s.pucker > 0) { if (model.slot('mouthPucker')) put('mouthPucker', s.pucker); else put('u', 0.7 * s.pucker); } // fallback: the う mouth
  if (s.down > 0) {
    if (model.named(DOWN_SHAPES)) name(DOWN_SHAPES, s.down);
    else if (pair('down', s.down)) { /* ARKit's two */ }
    else if (model.slot('mouthPucker')) put('mouthPucker', 0.5 * s.down); // fallback: a pursed mouth
    else { out.head.yaw += 0.07 * s.down * side; out.lids = Math.max(out.lids, 0.4 * s.down); } // fallback: the face turns a little away, the lids
  }
  return out;
}
