// 她的一天 in the inner loop (I-287 step 1c): the glue between the one call the loop already makes and the part that keeps her day (记忆, electron/memory/her-day/).
// The loop knows nothing about her day: it asks a source for a little extra for this one call (begin), and when the answer has arrived and the usual
// decision in it is valid it hands the extra fields over (settle). The source is wired in electron/wiring/initiative-inner-loop-wiring.ts, so this file
// imports nothing from 记忆. Rules the loop keeps with it:
//  - nothing is added without a source (and the source says nothing while its switch is off): the prompt, the answer's reading and the decision are as before;
//  - the extra fields are read only when something was added to the prompt; they are taken out of the answer before the usual reading, so the usual decision
//    is judged exactly as it always was; they are then taken on their own, whether or not that decision is valid (a void "speak or not" does not take her
//    entries down with it); an answer that is not a JSON object has no fields and stores nothing;
//  - an answer that arrives after a cancellation, a switch of character or the app quitting is dropped by the loop before it gets here; the source is told
//    (cancelled), because a call the user spoke over is not an ask that failed: a failure, a timeout and a void answer are, and the source is not told of those.

/** The two fields an answer may carry in addition to the usual decision. */
export interface InnerLoopDayFields {
  /** "day": one entry for the stretch of screen time that just ended. */
  day?: unknown;
  /** "away": the entries for the stretch nobody saw her. */
  away?: unknown;
  /** The answer had an "away" list (an empty one counts). */
  hasAway: boolean;
}

export interface InnerLoopDayCall {
  /** Facts and the shape of the extra field, added to this call's prompt. */
  text: string;
  /** Called at most once, for an answer that was a JSON object (its usual decision may be void: the entries are taken on their own). Never throws into the loop. */
  settle(fields: InnerLoopDayFields): Promise<unknown>;
  /**
   * The call was dropped for a reason that says nothing about her answer: the user spoke over it, the character was switched, the app is quitting.
   * Not called after a failure, a timeout or a void answer (those are asks that did not work). At most once, never after settle.
   */
  cancelled?(): void;
}

export interface InnerLoopDaySource {
  /** What this call may carry, for the character the call is made for; null: nothing. */
  begin(characterId: string): Promise<InnerLoopDayCall | null>;
  /** How long the loop waits for `begin` before it goes on without (ms). */
  waitMs?(): number;
}

const DEFAULT_WAIT_MS = 2000;

/** Asks the source; a source that fails or is slow gives nothing for this call (first-word speed comes first). */
export async function beginDay(source: InnerLoopDaySource, characterId: string): Promise<InnerLoopDayCall | null> {
  let wait = DEFAULT_WAIT_MS;
  try { const asked = source.waitMs?.(); if (typeof asked === 'number' && Number.isFinite(asked) && asked >= 0) wait = asked; } catch { /* the default */ }
  let timer: ReturnType<typeof setTimeout> | undefined, late = false;
  try {
    const asked = source.begin(characterId).catch(() => null);
    const slow = new Promise<null>(resolve => { timer = setTimeout(() => { late = true; resolve(null); }, wait); timer.unref?.(); });
    const call = await Promise.race([asked, slow]);
    if (late) { void asked.then(cancelDay); return null; } // it comes too late for this call: the call goes without it, and that was not an ask
    if (call && typeof call.text === 'string' && call.text.trim() !== '') return call;
    cancelDay(call); // nothing usable to add: not an ask either
    return null;
  } catch { return null; } finally { if (timer) clearTimeout(timer); }
}

/**
 * The answer without "day" and "away" (what the usual decision reading gets) and what was in them. Text that is not a JSON object comes back as it is
 * with no fields: the usual reading refuses it as it always did.
 */
export function splitDayAnswer(raw: string): { decision: string; fields: InnerLoopDayFields | null } {
  if (typeof raw !== 'string' || raw.length > 2000) return { decision: raw, fields: null };
  const source = raw.trim().replace(/^```(?:json)?\s*/u, '').replace(/\s*```$/u, '');
  let data: unknown;
  try { data = JSON.parse(source); } catch { return { decision: raw, fields: null }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { decision: raw, fields: null };
  const { day, away, ...rest } = data as Record<string, unknown>;
  return { decision: JSON.stringify(rest), fields: { ...(day !== undefined ? { day } : {}), ...(Array.isArray(away) ? { away } : {}), hasAway: Array.isArray(away) } };
}

/** Tells the source that the call was dropped for a reason that is not her answer's (InnerLoopDayCall.cancelled). Never throws into the loop. */
export function cancelDay(call: InnerLoopDayCall | null): void {
  try { call?.cancelled?.(); } catch { /* the loop goes on */ }
}

/** Hands the fields over without waiting for them: whatever happens there never changes what the loop does. */
export function settleDay(call: InnerLoopDayCall, fields: InnerLoopDayFields | null): void {
  try { void Promise.resolve(call.settle(fields ?? { hasAway: false })).catch(() => undefined); } catch { /* the loop goes on */ }
}
