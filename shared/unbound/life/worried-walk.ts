/**
 * I-313: out in full screen, you are in danger and she comes to you: up to where you like her to stand, one more step when it is done or being done,
 * sooner and quicker then. Her own walk like any she chose (host.ts launchChosen: the gait, no jump, her body's ledger asked): what holds her gives
 * way first, and what cannot (she is still waking, a pull, a kiss under way) is asked again for a while. Never back, never away. For somebody else at the
 * computer she does not walk up. Her own small things wait meanwhile. Pure.
 */
import { worryHolds, worryShowing, type MoodView } from '../../mood';
import type { LifeSpot } from './action';

export const WORRIED_WALK = Object.freeze({
  /** 用户可能怎么说：她急的时候还慢悠悠地走过来／冲过来吓到我。怎么调：走过来的快慢（米每秒；急、担心），她有精神、性子活泼时更快一点。步子最快 0.8。 */
  speedMps: Object.freeze({ urgent: 0.7, worried: 0.55 }), livelier: 0.1,
  /** 用户可能怎么说：她贴得太近了。怎么调：急时比你设的默认位置再近几成；本来就在那么近时，急再近几成、担心不动。从不近过「只有脸」。 */
  nearer: 1.14,
  /** 差不到这么多就算已经在跟前（几成），不走。 */
  same: 0.05,
  /** 走过来以后，自己不换地方的时间（分钟）。 */
  stayMinutes: 45,
  /** 一时过不来（刚醒、被你拉着），这么久内一直再试（毫秒）。 */
  askForMs: 25_000,
  /** 她出来得晚、这一段早就开始了：过了这么久就不再特地走过来（毫秒）。 */
  freshMs: 60_000,
});

/** Where she walks; null: she is near enough already. `place`: how large she stands where you like her; `limit`: the nearest she goes by herself. */
export function worriedSpot(input: { here: LifeSpot; urgent: boolean; place: number | null; limit: number | null }, knobs = WORRIED_WALK): LifeSpot | null {
  const { here, urgent, place, limit } = input, base = Math.max(place ?? 0, here.size);
  const want = Math.min(urgent ? base * knobs.nearer : base, Math.max(limit ?? base, here.size));
  return want > here.size * (1 + knobs.same) ? { across: here.across, size: want } : null;
}
export const worriedSpeed = (urgent: boolean, energy: number, knobs = WORRIED_WALK): number =>
  Math.min(0.8, (urgent ? knobs.speedMps.urgent : knobs.speedMps.worried) + knobs.livelier * (Math.min(1, Math.max(0, energy)) - 0.5) * 2);

export class WorriedWalk {
  private seen: string | null = null;
  private want: { urgent: boolean; until: number } | null = null;
  /** Her mood view as it is now. The walk due (asked until `done`), or null. */
  due(view: unknown, now: number): { urgent: boolean } | null {
    const worry = worryShowing(view as MoodView | null);
    if (!worry || worry.beside || worry.visitor || (worry.stage !== 'worried' && worry.stage !== 'urgent')) { this.want = null; return null; }
    if (worry.id !== this.seen) {
      // Calming down from urgent to worried by itself is no reason to walk.
      const later = this.seen !== null && worry.stage === 'worried' && this.seen === worry.id.replace(/worried$/u, 'urgent');
      this.seen = worry.id; this.want = later || worry.ageMs > WORRIED_WALK.freshMs ? null : { urgent: worry.stage === 'urgent', until: now + WORRIED_WALK.askForMs };
    }
    if (this.want && (now > this.want.until || now < this.want.until - 2 * WORRIED_WALK.askForMs)) this.want = null;
    return this.want;
  }
  done(): void { this.want = null; }
  /** Nothing of her own begins now. */
  static holds(view: unknown): boolean { return worryHolds(view as MoodView | null); }
}
