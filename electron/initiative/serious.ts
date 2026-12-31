/**
 * I-313: while you are in danger, and for a while after (shared/mood worrySerious), she does not begin anything playful or beside the point: no game, no
 * gift, no memorial invitation, no offer to do a task, no word about the screen or what plays, no small slip, nothing she left for you, no small feeling of hers that wants you, nothing else taken up;
 * nor does she reach out for its own sake (impulse), raise a moment she recognised (moments), ask about a plan, take what happened lately for a topic, or come up to the lens. What stays hers: her own words to you
 * (they are asked with your last talk before her), her hand reaching for yours, the time she chose to come back to something, and a reminder you set. Whoever asks for a thing yourself gets it.
 */
import { worrySerious, type MoodView } from '../../shared/mood';

export const seriousNow = (mood: { get(): Pick<MoodView, 'expressions'> } | null | undefined): boolean => { try { return worrySerious(mood?.get() as MoodView | undefined); } catch { return false; } };

/** She keeps from coming up to the lens by herself (PeekPorts.beside): she sits beside you already, or it is no time for it. */
export const staysBack = (mood: { get(): Pick<MoodView, 'expressions' | 'beside'> } | null | undefined): boolean => { try { return !!mood?.get().beside || seriousNow(mood); } catch { return false; } };

const PLAYFUL = ['memorial', 'r20', 'vision', 'ambient'] as const;
/** The takers of her speech cue: the playful ones are not there while it is serious. */
export function seriousTakers<T extends { [K in typeof PLAYFUL[number]]?: unknown }>(takers: T, view: unknown): T {
  if (!worrySerious(view as MoodView)) return takers;
  const out = { ...takers };
  for (const name of PLAYFUL) delete out[name];
  return out;
}

/** What the opening choice and the inner loop ask before she begins (createInnerLoopHost's options; only what is wrapped here is named). */
interface LoopAsks {
  needReady?(id: string): boolean;
  give?: { peek(id: string): unknown };
  keepsake?: { peek(id: string): unknown };
  play?: { eligible(id: string, quiet: never): boolean };
  context: { need?(): string; realer?(): boolean; expression?(id: string, available: never): object | null };
}
type Asked = (...args: never[]) => unknown;
/** The same options, and each of these answers "nothing now" while it is serious: a small feeling that wants you, a gift, a thing of her own to tell, a game, a slip, a sulk. Read each time. */
export function seriousLoop<T extends object>(mood: () => { get(): MoodView } | null | undefined, options: T): T {
  const calm = <F extends Asked>(ask: F | undefined, nothing: unknown): F | undefined => ask && ((...args: never[]) => seriousNow(mood()) ? nothing : ask(...args)) as F;
  const of = options as LoopAsks, { give, keepsake, play, context } = of, slip = context.expression;
  return { ...options, needReady: calm(of.needReady, false),
    ...(give ? { give: { ...give, peek: calm(give.peek, null) } } : {}), ...(keepsake ? { keepsake: { ...keepsake, peek: calm(keepsake.peek, null) } } : {}),
    ...(play ? { play: { ...play, eligible: calm(play.eligible, false) } } : {}),
    context: { ...context, need: calm(context.need, ''), realer: calm(context.realer, false),
      ...(slip ? { expression: (id: string, available: never) => { const how = slip(id, available); return how && seriousNow(mood()) ? { ...how, slip: null, topic: null } : how; } } : {}) } };
}
