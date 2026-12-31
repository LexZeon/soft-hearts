// The small model's second look at a line that hurt her (docs/claude/2026-12-23-judge-down.md). She writes her own mood note on nearly every typed
// reply, and told off to her face she mostly writes "neutral". The same exchange is read once more anyway for whether she waits for an answer
// (judge-host.ts waitOnly, I-304), with the rule for what counts as a hurt (mood-hurt.ts HURT_JUDGE_LINE); that answer used to be thrown away.
// Here it may add the hurt she missed. A hurt that was not there is worse than one missed, so it only counts where her own note saw nothing:
// warm words are hers to judge (she knows the whole talk, the small model only this exchange), a worried note means it is the user who is hurting,
// and a hurt she noted herself is not noted twice. It also comes seconds late, so it has no say once the user did anything with her since the
// message it is about: making up counts from the user's line, not from when her reply was done.
import { MOOD_CHANNELS, type MoodContext, type MoodValues } from '../../../shared/foundation/mood';
import { hurtFeelingsOn } from '../../../shared/foundation/mood-hurt';
import { REPLY_NOTE_SHARE, type MoodHost } from '../../mood';
import type { SecondLook } from './judge-host';

type Read = { context?: MoodContext; delta?: Partial<MoodValues>; reason?: string; wants?: unknown };
/**
 * A letdown takes what she looked forward to (D) or how close she feels (O) down by at least this much, or it is not one: a promise broken, or being
 * pushed away. Of the 104 readings while this was measured D alone kept all 97 real ones; in the real app a plain "shut up" came back as a letdown with
 * only O down and was dropped. O lets in none of the ordinary lines D kept out (a short correction at work among them). Being snapped at need
 * lower neither (33 of 53 left D alone).
 */
const LETDOWN = -2;
export interface MissedHurt { context: 'offense' | 'disappointment'; delta: Partial<MoodValues>; reason: string }

/** What the second look adds to her own note, or null. Only what makes it worse, and only the share a reply's own note has. */
export function missedHurt(own: Read | null, second: Read | null): MissedHurt | null {
  if (!hurtFeelingsOn() || !own || !second || own.context !== 'neutral') return null;
  if (own.wants) return null; // I-312: she said herself what this was to her
  if (second.context !== 'offense' && second.context !== 'disappointment') return null;
  if (second.context === 'disappointment' && Math.min(second.delta?.D ?? 0, second.delta?.O ?? 0) > LETDOWN) return null;
  const delta: Partial<MoodValues> = {};
  for (const c of MOOD_CHANNELS) { const n = second.delta?.[c] ?? 0, worse = c === 'C' || c === 'N' ? n > 0 : n < 0; if (worse) delta[c] = n * REPLY_NOTE_SHARE; }
  return { context: second.context, delta, reason: second.reason ?? '' };
}

/**
 * Called as a line is accepted, before anything awaits. The function it gives back runs `take` (her mood taking the line in) and returns the time
 * making up counts from (`heardAt` below), or null when the user did something with her while the line was still being archived: taking the line in
 * moves that time past the pat, which would hide it.
 */
export function lineMark(mood: Pick<MoodHost, 'liveOf'>, characterId: string): (take: () => void) => number | null {
  const at = () => mood.liveOf(characterId)?.snapshot.lastInteractionAt ?? null, sent = at();
  return take => { const untouched = at() === sent; take(); return untouched ? at() : null; };
}

/**
 * The second look of one reply that counted. The answer takes seconds: a pat, a pinch or a snack since the message was heard, or anything said
 * since (typed or spoken), means the user has already made up or moved on, and she must not turn upset after it. Each of those moves the time of
 * the last thing the user did with her (her own mood's, so it is the turn's character who is read, on stage too): `heardAt` is that time as
 * her mood took the message in (lineMark). Unknown (null): no hurt is added.
 */
export function secondLook(mood: Pick<MoodHost, 'liveOf' | 'lift'>, turn: { id: string; characterId: string; heardAt: number | null; current(): boolean }, own: Read | null): SecondLook {
  return second => {
    if (!turn.current()) return;
    const hurt = missedHurt(own, second.appraisal);
    if (!hurt || turn.heardAt === null || mood.liveOf(turn.characterId)?.snapshot.lastInteractionAt !== turn.heardAt) return;
    mood.lift({ id: `second-${turn.id}`, ...hurt, hurt: true }, turn.characterId);
  };
}
