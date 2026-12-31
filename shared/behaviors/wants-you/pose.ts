/** The look at one moment (wantsPose, easedPose) and what of it the loaded model can show (fitWants). What comes after what: beats.ts. Pure. */
import type { MorphSlot } from '../../actions';
import { DOWN_SHAPES, fitTaste, SIDE_SHAPES, TASTE_CHANNELS, WIDE_SHAPES, type TasteModel, type TasteSample } from '../taste-face/curves';
import { looksOver, WANTS_BEATS, type WantsBeat } from './beats';
import type { WantsDrive } from './drive';
import { WANTS_CHANNELS, WANTS_LOOK as K, WANTS_WAY, WANTS_WAYS, type WantsChannel, type WantsPart, type WantsPose } from './knobs';

const BODY: readonly WantsChannel[] = ['pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw', 'torsoPitch', 'torsoYaw', 'trunk', 'curve', 'hipForward', 'shouldersUp', 'shouldersForward', 'pairSide', 'pairUp', 'pairOut', 'pairTip', 'hold'];
const TURN: ReadonlySet<WantsChannel> = new Set(['yaw', 'neckYaw', 'torsoYaw']), TIP: ReadonlySet<WantsChannel> = new Set(['roll', 'trunk', 'curve', 'pairSide']), HANDS: ReadonlySet<WantsChannel> = new Set(['pairUp', 'pairOut', 'pairTip', 'hold', 'fidget']);
const FACE = ['pout', 'aside', 'puff', 'blush', 'knit', 'worry', 'narrow', 'lids', 'browUp', 'wide', 'open'] as const, FACES: ReadonlySet<WantsChannel> = new Set(FACE), EYES: ReadonlySet<WantsChannel> = new Set(['eyeYaw', 'eyePitch']);
/** Which way she tips and stands; and which way she turns, and draws her mouth. One and the same, unless somebody is beside her. */
const TIPPED = ['roll', 'trunk', 'curve', 'pairSide'] as const, TURNED = ['aside', 'yaw', 'neckYaw', 'torsoYaw', 'eyeYaw'] as const;
export const restingWants = (): WantsPose => ({ ...Object.fromEntries(WANTS_CHANNELS.map(c => [c, 0])) as WantsPose, atUser: 1, recenter: K.usualRecenter });
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
/** 0 → 1 over [a, b], soft at both ends. */
const ramp = (x: number, a: number, b: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
type Way = (typeof WANTS_WAY)[keyof typeof WANTS_WAY];
const blend = (d: WantsDrive, of: (way: Way) => number): number => WANTS_WAYS.reduce((sum, w) => sum + d.weights[w] * of(WANTS_WAY[w]), 0);
function mix(d: WantsDrive, of: (way: Way) => WantsPart): WantsPose {
  const out = Object.fromEntries(WANTS_CHANNELS.map(c => [c, 0])) as WantsPose;
  for (const w of WANTS_WAYS) for (const [c, v] of Object.entries(of(WANTS_WAY[w])) as [WantsChannel, number][]) out[c] += d.weights[w] * v;
  return out;
}

const wave = (t: number, [a, b]: readonly number[]) => (Math.sin(2 * Math.PI * a * t) + 0.6 * Math.sin(2 * Math.PI * b * t + 1.1)) / 1.6;
/** The twist: her shoulders go, her face stays with you, her hands swing the other way. `share`: what is left of it now. Her hands' and head's own small life with it. */
function alive(out: WantsPose, age: number, share: number, body: number): void {
  const S = K.sway, t = age % S.every, a = out.sway * share * ramp(t, 0, 0.6) * (1 - ramp(t, S.on - 0.9, S.on)), turn = Math.sin(2 * Math.PI * S.hz * t);
  out.torsoYaw += a * S.turn * turn; out.neckYaw -= 0.7 * a * S.turn * turn; out.curve += a * S.hip * turn; out.pairSide -= a * S.pair * turn; out.sway = 0;
  const F = K.fidget, D = K.drift, w = wave(age, F.hz), hands = out.fidget * share;
  out.pairSide += hands * F.side * w; out.pairUp += hands * F.up * wave(age + 0.4, F.hz); out.pairTip += hands * F.tip * wave(age + 0.9, F.hz); out.fidget = 0;
  out.roll += body * D.roll * wave(age, D.hz); out.pitch += body * D.pitch * wave(age + 2, D.hz);
}
export interface WantsMoment {
  drive: WantsDrive;
  /** Which way the sided ones go (1: her left, −1: her right); in between as her weight goes over to her other leg: upright on the way, then the other way. */
  side: number;
  /** Which way her face goes, in the same terms: to whoever is beside her, whatever leg she is on (absent: her side). */
  turn?: number;
  /** What she is doing about it, seconds into it, and how long it is (beats.ts); seconds since it came up on her. */
  beat: WantsBeat; t: number; s: number; age: number;
  /** Where "over there" is (rad from facing you; her left +); null: nobody there, a little past you. */
  there: number | null;
  body: number; face: number; away: number;
  eyes: boolean;
}

/**
 * Her eyes at you over her own turn: it is taken off them, so they stay on you while her face does not. Of the turn she has now (the player asks each
 * frame), not of the one she is going to: the gaze gives a share of any look to her head, and eyes ahead of the turn would swing it the wrong way first.
 */
export function overHerTurn(p: Readonly<WantsPose>): { yaw: number; pitch: number } { return { yaw: -0.92 * (p.yaw + p.neckYaw + p.torsoYaw), pitch: -0.55 * (p.pitch + p.neckPitch + p.torsoPitch) }; }
function finish(out: WantsPose, m: WantsMoment, over: number): WantsPose {
  const turn = m.turn ?? m.side;
  if (m.side !== 1) for (const c of TIPPED) out[c] *= m.side;
  if (turn !== 1) for (const c of TURNED) out[c] *= turn;
  out.recenter = K.usualRecenter * (1 - Math.min(1, 6 * Math.abs(out.yaw + out.neckYaw + out.torsoYaw)) * m.body);
  if (over > 0) {
    const far = m.there === null ? turn * K.there.yaw : clamp(m.there, -K.there.most, K.there.most);
    out.atUser = 1 - 0.95 * over; out.eyeYaw += over * far; out.eyePitch += over * K.there.pitch; out.yaw += over * far * K.there.head;
  }
  // fallback: no eye bones: the head turns the way her eyes would.
  if (!m.eyes) { const own = overHerTurn(out); out.yaw += 0.7 * (out.eyeYaw + own.yaw); out.pitch += 0.5 * (out.eyePitch + own.pitch); out.eyeYaw = 0; out.eyePitch = 0; out.recenter = K.usualRecenter; }
  return out;
}

/** Curious: a small round mouth that comes and goes, eyes that go about over you, a little give of her head and chest with each thought. */
function wondering(out: WantsPose, m: WantsMoment): void {
  const W = K.wonders, L = W.look, at = W.open[m.beat], end = at ? at[0] + at[1] : 0;
  out.open *= Math.max(W.shut, at ? at[2] * ramp(m.t, at[0], at[0] + 0.2) * (1 - ramp(m.t, end, end + 0.35)) : 0);
  const [x, y] = L.places[Math.floor(m.age / L.every) % L.places.length], still = m.beat === 'notice' ? 0 : 1;
  out.eyeYaw += still * L.yaw * x; out.eyePitch += still * L.pitch * y; out.pitch += still * 0.4 * L.pitch * y;
  const give = m.beat === 'low' || m.beat === 'notice' ? 0 : bump(m.t, 1.2, 0.8); out.pitch += W.bob.head * give; out.torsoPitch += W.bob.chest * give; out.roll += W.bob.roll * give * Math.sign(out.roll);
}

/** `blink`: her lids over the natural ones (a blink as it catches her, the "hmph" with her eyes shut). */
export function wantsPose(kind: 'jealous' | 'curious', m: WantsMoment): WantsPose & { blink: number } {
  const d = m.drive, jealous = kind === 'jealous', B = WANTS_BEATS[m.beat], out = mix(d, w => w[kind]), body = d.size * m.body, face = Math.min(1.25, jealous ? 1 + K.face * (d.size - 1) : d.size) * m.face;
  const own = m.beat === 'hmph' ? mix(d, w => w.hmph) : m.beat === 'ask' ? mix(d, w => w.ask) : null, rock = m.beat === 'hmph' ? blend(d, w => w.rock) : 1;
  for (const c of WANTS_CHANNELS) out[c] = out[c] * (FACES.has(c) ? B.face : TURN.has(c) ? B.turn : TIP.has(c) ? B.tip * rock : HANDS.has(c) ? B.hands : B.body) + (own?.[c] ?? 0) + (B.add?.[c] ?? 0);
  if (!jealous) wondering(out, m);
  for (const c of BODY) out[c] *= body * (jealous && (TURN.has(c) || c === 'curve') ? 1 - K.coaxed.turn * d.coaxed : 1);
  for (const c of EYES) out[c] *= m.body;
  for (const c of ['torsoPitch', 'hipForward', 'neckPitch'] as const) out[c] *= d.near;
  const cheek = jealous ? 1 - (1 - K.coaxed.cheek) * d.coaxed : 1;
  for (const c of FACE) out[c] = clamp(out[c] * face * (c === 'pout' || c === 'aside' || c === 'puff' ? cheek : 1), 0, 1);
  out.narrow = Math.min(0.8, out.narrow * d.tense); out.lids = Math.min(0.5, out.lids + d.heavy * m.face);
  alive(out, m.age, m.body * (1 - d.coaxed) * B.body, m.body * d.size);
  out.hush = m.face; out.atUser = 1;
  const shut = m.beat === 'hmph' ? blend(d, w => w.shut) * (m.s / WANTS_BEATS.hmph.s) : 0; // only as far as this is her way: a shorter one, or none
  const blink = m.face < 0.5 ? 0 : m.beat === 'notice' ? bump(m.t, 0.12, 0.16) : m.beat === 'other' ? bump(m.t, 0.5, 0.16) + bump(m.t, 0.8, 0.16) : shut > 0.25 ? ramp(m.t, 0.25, 0.45) * (1 - ramp(m.t, 0.45 + shut, 0.7 + shut)) : 0;
  const over = jealous && looksOver(m.beat, m.t) ? m.away * (1 - K.coaxed.away * d.coaxed) : 0;
  return { ...finish(out, m, over), blink: Math.min(1, blink) };
}
const bump = (t: number, at: number, s: number) => t > at && t < at + s ? Math.sin(Math.PI * (t - at) / s) ** 2 : 0;

/** Made up with, `t` seconds ago: her eyes come back first, the cheek lets go, a small pride with a slow blink, and she stays a little nearer. */
export function easedPose(m: WantsMoment, t: number, left: number): WantsPose & { blink: number } {
  const d = m.drive, [a, b, c0, c1] = K.eased.pride, pride = ramp(t, a, b) * (1 - ramp(t, c0, c1)), out = mix(d, w => w.eased), E = K.eased;
  for (const c of BODY) out[c] *= pride * m.body * d.size;
  out.pitch += K.eased.nod * (bump(t, 1.5, 0.9) + 0.5 * bump(t, 2.5, 0.8)) * m.body; // a small nod to you: all right then
  out.smile = Math.min(1, out.smile * pride * Math.max(m.face, 0.6) * d.glad); out.lids *= pride * m.face; out.eyePitch *= pride * m.body;
  const near = ramp(t, E.nearFrom, E.nearFrom + 2) * Math.min(1, Math.max(0, left) / E.nearFade) * m.body * d.near;
  for (const [c, v] of Object.entries(E.near) as [WantsChannel, number][]) out[c] += v * near;
  alive(out, Math.max(0, t - a), m.body * (1 - ramp(t, c0, c1)), m.body * d.size * pride);
  out.atUser = 1;
  // The one who says nothing of it looks off once more, as if it had been nothing.
  const off = m.away * d.weights.stubborn * ramp(t, E.stubbornLook[0], E.stubbornLook[0] + 0.12) * (1 - ramp(t, E.stubbornLook[1], E.stubbornLook[1] + 0.2));
  const s = (t - E.blinkAt) / E.blink, blink = s > 0 && s < 1 ? Math.sin(Math.PI * s) ** 2 * (m.face > 0.5 ? 1 : 0) : 0;
  return { ...finish(out, { ...m, there: null }, off > 0.02 ? off : 0), blink };
}

/** However she stands already (`around`: where her face points without this, rad), her face stays to be seen: less of her own turn is left then. Changes `p`. */
export function keepTowardYou(p: WantsPose, around: number): void {
  const own = p.yaw + p.neckYaw + p.torsoYaw; if (Math.abs(own) < 1e-6) return;
  const share = clamp((K.furthest - Math.sign(own) * around) / Math.abs(own), K.least, 1);
  p.yaw *= share; p.neckYaw *= share; p.torsoYaw *= share;
}

export interface FittedWants { slots: Partial<Record<MorphSlot, number>>; named: Record<string, number>; lids: number; head: { pitch: number; yaw: number; roll: number } }
const FUNNEL = 'mouthFunnel|mouth_funnel|う', NARROW_MOUTH = '口横狭め', CHEEKS = 'cheekPuff|cheek_puff|ぷくー|ぷく|頬膨らみ';
/** VRoid's own shut mouth with its corners down. By itself: its 'u' is an open 'oh', and its down moves the whole mouth to her chin. */
const SULKY = 'mouthSulk|Fcl_MTH_Angry';
/** VRoid's angry brows by themselves are only level, and on a face whose brows rest a little sad they still read as sad (Mumi, six readings of six, 2026-12-27): more of them, and lifted by as much as they came down, is a frown. */
export const FROWN = Object.freeze({ more: 'browFrown|Fcl_BRW_Angry', lift: 'browFrownLift|Fcl_BRW_Surprised' });
/** The mouth drawn to one side: her left, her right. */
export const ASIDE_SHAPES = Object.freeze({ left: 'mouthLeft|mouth_left|mouth_L|口左|左寄せ', right: 'mouthRight|mouth_right|mouth_R|口右|右寄せ' });
const NONE = Object.fromEntries(TASTE_CHANNELS.map(c => [c, 0])) as TasteSample;

/** The face on this model: a missing shape is said by another one, then by the lids and the head. The cheek itself is the soft layer's (or the model's own). */
export function fitWants(p: WantsPose, model: TasteModel): FittedWants {
  const side = p.aside < 0 ? -1 : 1, pair = SIDE_SHAPES.down.every(n => model.named(n)), corners = model.named(DOWN_SHAPES) || pair;
  const sulky = model.named(SULKY), small = sulky || corners, lips = sulky || model.slot('mouthPucker') || model.slot('u') || model.named(FUNNEL);
  const eyes = model.named(WIDE_SHAPES) || SIDE_SHAPES.wide.every(n => model.named(n)); // the 'surprised' shape draws the pupils small: a fright, so only a touch of it
  const fit = fitTaste({ ...NONE, angry: p.knit, sad: p.worry, narrow: p.narrow, lids: p.lids, wide: eyes ? p.wide : 0.3 * p.wide, browUp: p.browUp, smile: p.smile, smileEyes: 0.5 * p.smile, down: corners && !sulky ? (pair && model.named(DOWN_SHAPES) ? 0.5 : 0.95) * p.pout : 0 }, model, side);
  const out: FittedWants = { slots: { ...fit.slots }, named: { ...fit.named }, lids: fit.lids, head: { ...fit.head } };
  if (p.knit > 0.001 && model.named(FROWN.more) && model.named(FROWN.lift)) { out.named[FROWN.more] = Math.min(1, K.frown.more * p.knit); out.named[FROWN.lift] = Math.min(1, Math.max(out.named[FROWN.lift] ?? 0, K.frown.lift * p.knit)); }
  const raise = (slot: MorphSlot, v: number) => { if (v > 0 && model.slot(slot)) out.slots[slot] = Math.min(1, Math.max(out.slots[slot] ?? 0, v)); };
  // A small round mouth: half way to an 'o' most mouths are a wide flat gap, a smile; the 'u' draws it in.
  if (p.open > 0.001) { if (model.slot('u') && model.slot('o')) { raise('u', Math.min(0.68, 1.4 * p.open)); raise('o', 0.56 * Math.max(0, p.open - 0.3) / 0.7); } else if (model.slot('o')) raise('o', 0.8 * p.open); else raise('a', 0.4 * p.open); }
  if (p.pout > 0.001) {
    // A shut, pushed-out mouth; a bare 'u' reads as an 'oh', so it is the last resort. In the small window her whole face is forty pixels and a shut mouth is
    // half a line: corners down over a little of an open one is a small arch, which is seen from there (tried on three models, 2026-12-27). Over VRoid's own
    // sulk that is its 'o' (its 'u' is an 'oh'); over corners it is the 'u', drawn in and nearly shut. Both ways to draw the corners down, where a model has both.
    if (sulky) raise('o', K.arch.o * p.pout); else if (corners) { raise(model.slot('u') ? 'u' : 'o', (model.slot('u') ? K.arch.u : 0.7 * K.arch.o) * p.pout); if (pair) for (const names of SIDE_SHAPES.down) out.named[names] = Math.max(out.named[names] ?? 0, p.pout); }
    if (!small) out.named[CHEEKS] = 0.5 * p.puff; // a small mouth says it; this shape draws many a mouth wide again
    if (sulky) out.named[SULKY] = p.pout;
    else { if (!corners) raise('mouthPucker', 0.6 * p.pout); if (!model.slot('mouthPucker') && !corners) raise('u', 0.45 * p.pout); out.named[NARROW_MOUTH] = 0.6 * p.pout; }
    if (!lips) { out.lids = Math.max(out.lids, 0.25 * p.pout); out.head.roll += 0.06 * p.pout * side; } // fallback: no mouth for it: half lids and a tipped head
  }
  const aside = Math.abs(p.aside);
  if (aside > 0.001 && !small) out.named[side > 0 ? ASIDE_SHAPES.left : ASIDE_SHAPES.right] = 0.6 * aside;
  return out;
}
