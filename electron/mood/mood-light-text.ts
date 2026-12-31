// The light line of her mood for the chat prompt (I-139): what of her card goes into it (shared/foundation/i139-texts.ts moodLightLine has the words).
// Moved out of mood.ts on 2026-12-27 so that file only shrinks; the text is byte for byte what it was.
import { moodLightLine, type I139Language } from '../../shared/brain';
import type { MoodParameters, MoodSnapshot } from '../../shared/foundation/mood';
import { welcomeBackLine } from '../../shared/mood/her-needs';
import type { FatigueHost } from './fatigue-host';
import { sinceKey } from './mood-situation';

interface Seen { readonly snapshot: MoodSnapshot; readonly parameters: MoodParameters }

/** L4: once she has been missing the user, and at the moment of the reunion, she is glad to see the user (never "伤感" + "don't force cheer", which invited reproach). '' : not now. */
export const welcomeOf = ({ snapshot: s, parameters }: Seen): string =>
  welcomeBackLine({ longing: s.longing, longingAt: parameters.longing.longingAt, lastInteractionAt: s.lastInteractionAt, reunion: !!s.reunion });

/** `phase`: how tired she is now (FatigueHost.tiredNow); `variant`: which of the two phrasings, so the same words do not come twice running. */
export function moodLightText(seen: Seen, phase: ReturnType<FatigueHost['tiredNow']>, now: number, variant: number, language?: I139Language | null): string {
  const s = seen.snapshot;
  return moodLightLine({ primary: s.primary, companion: s.companion, context: s.context, eventContext: s.event?.context ?? null, reason: s.reason, welcome: !!welcomeOf(seen),
    since: s.reunion ? null : sinceKey(s.lastInteractionAt, now), tired: phase && phase !== 'awake' ? phase : null, variant }, language);
}
