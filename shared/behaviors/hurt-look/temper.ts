/** Which way she sulks, from her six dispositions (deriveDispositions(card)); never from who she is. Pure. */
import type { Dispositions } from '../reactions/dispositions';

/** 嘴硬 / 安静下来 / 转过身等人哄. */
export type HurtTemper = 'stubborn' | 'quiet' | 'turned';

/** The three leanings; the highest one wins (a tie: in this order). */
export function hurtLeanings(d: Dispositions): Readonly<Record<HurtTemper, number>> {
  return { stubborn: d.restrained + (100 - d.soothable), quiet: d.shy + (100 - d.lively), turned: d.lively + d.clingy };
}
export function hurtTemper(d: Dispositions): HurtTemper {
  const s = hurtLeanings(d);
  return s.stubborn >= s.quiet && s.stubborn >= s.turned ? 'stubborn' : s.quiet >= s.turned ? 'quiet' : 'turned';
}
