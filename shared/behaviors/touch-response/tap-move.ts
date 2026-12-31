/**
 * How her body answers a tap in the small window (2026-12-22, docs/claude/2026-12-22-small-window-tap.md): her eyes go to the touched
 * place, her head turns and tilts (toward the hand or away from it, by her temperament), a touched shoulder or body gives a little, she
 * looks at you, and all of it is back within three seconds. The face she picked (face.ts) lies on top.
 *
 * Sizes are what is SEEN: a share of her head's height on the screen. `tapAngles` turns a share into this model's own angles from where
 * her eyes sit on her head, so a big head on a short neck and a small one move the same on the screen and no model is named here.
 * Pure: goals over time, no bones, no DOM. src/unbound/window-mode/window-tap-move.ts plays it.
 */
import type { TouchFaceId } from './interface';
import { TAP_MOVE_KNOBS as K } from './tap-move-knobs';
import { gain, liftOf, type HerMood } from '../../mood/reading';

/** What her character adds (0..100 each, 50 = usual): the I-037 dispositions. */
export interface TapCharacter { readonly shy: number; readonly clingy: number; readonly lively: number; readonly restrained: number }
export interface TapTemper {
  /** -1 away from the hand .. 1 toward it; never near 0 (a tap always gets a clear answer). */
  readonly toward: number;
  readonly size: number;
  /** 1: the usual pace; above: quicker. */
  readonly pace: number;
}
/** Where the tap landed, from between her eyes, in heads (x: your right, y: up). */
export interface TapSpot { readonly x: number; readonly y: number; readonly body: boolean; readonly side: 'left' | 'right' | null }
/** This model's measures (m): her head's height, how far her eyes are in front of and above her head's joint, and her waist to head. */
export interface TapReach { readonly headM: number; readonly forwardM: number; readonly upM: number; readonly waistM: number }
export interface TapPose { pitch: number; yaw: number; roll: number }

const clamp = (v: number, low: number, high: number) => Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : low;
const s5 = (u: number) => { const x = clamp(u, 0, 1); return x * x * x * (10 + x * (6 * x - 15)); };
const off = (v: number) => clamp((v - 50) / 50, -1, 1);

/**
 * Her temperament's answer, in her present mood (I-306; null or at her baseline with no longing: temperament alone). Closer than usual
 * (O) or missing you (M) she answers more clearly, the same way she would anyway (never turned round, never past 1); in better spirits
 * than usual (E) the answer is a little bigger, in worse a little smaller. A wince always draws away, whoever she is.
 */
export function tapTemper(c: TapCharacter | null, face: TouchFaceId | null, mood: Readonly<HerMood> | null = null): TapTemper {
  const shy = c ? off(c.shy) : 0, clingy = c ? off(c.clingy) : 0, lively = c ? off(c.lively) : 0, restrained = c ? off(c.restrained) : 0;
  const lean = face === 'wince' ? -1 : K.towardBase + K.towardClingy * clingy + K.towardLively * lively - K.towardShy * shy - K.towardRestrained * restrained;
  const size = clamp(1 + K.sizeLively * lively - K.sizeRestrained * restrained, K.sizeLow, 1 + K.sizeLively);
  const own = clamp(Math.abs(lean), K.towardLeast, 1), near = clamp(K.nearO * Math.max(0, liftOf(mood, 'O')) + K.nearM * clamp(((mood?.M ?? 0) - K.nearMFrom) / (100 - K.nearMFrom), 0, 1), 0, 1);
  return { toward: Math.sign(lean || 1) * (own + (1 - own) * near), size: size * gain(liftOf(mood, 'E'), K.spiritsSize, K.spiritsLow, K.spiritsHigh), pace: clamp((1 + K.paceLively * lively - K.paceRestrained * restrained) * (face === 'drowsy' ? K.paceDrowsy : 1), 0.6, 1.3) };
}

/** Her measures from her face (metres from her head's joint), or a usual head for her height when it could not be measured. */
export function tapReach(face: { eyes: { y: number; z: number }; mouthDropM: number; eyeSizeM: number } | null, heightM: number): TapReach {
  const h = Number.isFinite(heightM) && heightM > 0 ? heightM : 1.6, usual = h * K.headOfHeight;
  // Chin to crown from her eyes and mouth: an ornament or long hair on the head bone would make it anything.
  const headM = face ? clamp(face.mouthDropM * K.headOfMouthDrop, usual * 0.6, usual * 1.8) : usual;
  return { headM, forwardM: clamp(face?.eyes.z ?? 0, headM * 0.25, headM * 0.6), upM: clamp((face?.eyes.y ?? 0) + headM * 0.5, headM * 0.5, headM * 1.2), waistM: h * K.waistOfHeight };
}

/** Shares of her head's height → this model's angles (rad): a turn or nod carries her eyes across, a tilt her crown, a lean her whole head. */
export const tapAngles = (reach: TapReach) => ({
  turn: (share: number) => Math.sign(share) * Math.min(K.maxTurn, Math.asin(clamp(Math.abs(share) * reach.headM / reach.forwardM, 0, 0.9))),
  tilt: (share: number) => Math.sign(share) * Math.min(K.maxTilt, Math.asin(clamp(Math.abs(share) * reach.headM / reach.upM, 0, 0.9))),
  lean: (share: number) => Math.sign(share) * Math.min(K.maxLean, Math.asin(clamp(Math.abs(share) * reach.headM / reach.waistM, 0, 0.9))),
});

/** Which side of her the tap is on for you (1: your right = her left): by the touched arm, else by where it landed; in the middle, `other`. */
export function tapSide(spot: TapSpot, other: 1 | -1): 1 | -1 {
  if (spot.side) return spot.side === 'left' ? 1 : -1;
  return Math.abs(spot.x) < K.middle ? other : spot.x > 0 ? 1 : -1;
}

/** One tap's goals `t` seconds in. `glance`: how much of her look is this answer's (0..1). */
export interface TapGoals { glance: number; eyes: { yaw: number; pitch: number }; head: TapPose; torso: TapPose; face: number }

export function tapGoals(t: number, spot: TapSpot, side: 1 | -1, temper: TapTemper, face: TouchFaceId | null, reach: TapReach): TapGoals {
  const at = t * temper.pace, angle = tapAngles(reach), row = K.poses[face ?? 'smile'], toward = temper.toward;
  // Eyes first: to the place, then to you.
  const seen = (1 - (1 - K.eyesKept) * s5((at - K.eyesFullS) / K.eyesEaseS)) * (1 - s5((at - K.glanceS) / K.glanceBackS)), y = clamp(spot.y / K.farY, -1, 1), x = Math.abs(spot.x) < K.middle && !spot.body ? 0 : side;
  const glance = s5(at / K.eyesInS) * (1 - s5((at - K.backAtS) / K.backS));
  // The head a moment later; back before the face has gone.
  const up = s5((at - K.headDelayS) / K.headInS), back = 1 - s5((at - K.backAtS) / K.backS), first = 1 - s5((at - K.glanceS) / K.settleS);
  const amount = up * back * temper.size, turn = K.turn * (K.turnKept + (1 - K.turnKept) * first) * row.turn * (x === 0 ? K.middleTurn : 1);
  const give = spot.body ? s5(at / K.giveInS) * (1 - s5((at - K.giveHoldS) / K.giveBackS)) * temper.size : 0;
  return {
    glance, eyes: { yaw: x * K.eyesYaw * seen, pitch: (y > 0 ? -K.eyesUp : K.eyesDown) * Math.abs(y) * seen },
    head: { pitch: angle.turn((row.nod - K.nodToward * y * first * toward) * amount), yaw: angle.turn(side * toward * turn * amount), roll: angle.tilt(side * toward * row.tilt * K.tilt * amount) },
    torso: { pitch: angle.lean(-K.givePitch * give), yaw: side * K.giveYaw * give, roll: angle.lean(-side * K.give * give) },
    face: up * back,
  };
}
