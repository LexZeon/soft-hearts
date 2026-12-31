// What she is told while something still hurts (I-263), as a fact; how it shows is hers. `brief` is the default (the user's
// choice of 2026-12-23, docs/claude/2026-12-23-hurt-reassure.md); SOFT_HEARTS_HURT_WORDS = now | ease | care asks for another: when the user is
// unsure of her, the user hears first that all is well, and her own hurt comes after. `+plain` (or `plain` alone, on today's wording) also
// keeps an answer about something else to that something. Each is told in the positive, one clause.
import type { MoodSnapshot } from '../../shared/foundation/mood';

type Hurt = NonNullable<MoodSnapshot['hurt']>;
export type HurtWording = 'now' | 'ease' | 'care' | 'brief';

export const HURT_WORDINGS: Readonly<Record<HurtWording, string>> = Object.freeze({
  now: '这是你心里的感受，怎么表现按你的性格，不用硬装没事，也不用故意为难用户；该听的、该答的照样认真',
  ease: '这是你心里的感受，怎么表现按你的性格，该听的、该答的照样认真；用户心里没底时，先给用户一句准话，再轻轻说你的',
  care: '会这样，是因为你在乎用户。用户也没底的时候，先稳住的那个是你，自己的那点跟在后面轻轻说。怎么表现按你的性格，该听的、该答的照样认真',
  brief: '怎么表现按你的性格；用户没底时，先让用户安心，再说你的',
});
/** 答事情时只答事情。 */
export const HURT_PLAIN = '；用户问别的事时，只答那件事，心里的话留到聊你们俩的时候';

/** What she reads without the switch: the user chose it on 2026-12-23. */
export const HURT_WORDS_DEFAULT = 'brief';

/** The switch, read at every turn; empty or unknown is what ships (`shipped`, the user's choice once made), and `now` asks for the old wording. */
export function hurtWordingAsked(env: Record<string, string | undefined> = process.env, shipped: string = HURT_WORDS_DEFAULT): { wording: HurtWording; plain: boolean } {
  const read = (value: string) => {
    const parts = value.split('+'), wording = (['ease', 'care', 'brief', 'now'] as const).find(id => parts.includes(id));
    return wording || parts.includes('plain') ? { wording: wording ?? 'now', plain: parts.includes('plain') } : null;
  };
  return read(env.SOFT_HEARTS_HURT_WORDS ?? '') ?? read(shipped) ?? { wording: 'now', plain: false };
}

/** `cause`: where the reader is told why; '' where the reason stands just before these words with no label (mood-situation.ts). */
export function hurtWords(hurt: Hurt, asked = hurtWordingAsked(), cause = '（缘由见最近原因）'): string {
  const minutes = hurt.causeMinutes ?? hurt.minutes;
  const when = minutes < 1 ? '刚才' : minutes < 60 ? '前一阵' : '过了挺久';
  const what = hurt.kind === 'cross' ? '让你不高兴' : '让你难过';
  const coaxed = hurt.coaxed > 0 ? '用户哄过你，心里的这一下在慢慢过去' : '还没哄好';
  return `${when}的事${what}${cause}，${coaxed}。${HURT_WORDINGS[asked.wording]}${asked.plain ? HURT_PLAIN : ''}`;
}
