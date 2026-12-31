// 她的一天 (I-287 step 1e): the evening wrap-up rides on the diary call. The diary reads its answer strictly (only "entry" and "meme"), so the
// "evening" part is taken out of the answer BEFORE the diary reads it; what is left is what the diary would have got without the wrap-up. Pure.

export interface EveningSplit {
  /** The answer the diary reads: the same JSON without its "evening" key. Anything that is not a JSON object comes back untouched. */
  diary: string;
  /** What was under "evening", or the two fields "next" and "keep" when they stood beside "entry" (not yet read: answers.ts readEvening judges it). `undefined`: there was none. */
  evening: unknown;
}

/** Every key the wrap-up's question can bring into the answer (shared/memory/her-day/prompts.ts eveningPrompt): none of them reaches the diary. */
const WRAP_UP_KEYS = ['evening', 'next', 'keep'];

/** Answers longer than this are not taken apart (the diary refuses them on its own as before). */
const MAX_ANSWER_CHARS = 64_000;

export function splitEvening(raw: unknown): EveningSplit {
  if (typeof raw !== 'string' || raw.length > MAX_ANSWER_CHARS) return { diary: raw as string, evening: undefined };
  const text = raw.trim();
  if (!text.startsWith('{') || !text.endsWith('}')) return { diary: raw, evening: undefined };
  let data: unknown;
  try { data = JSON.parse(text); } catch { return { diary: raw, evening: undefined }; }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { diary: raw, evening: undefined };
  const has = (key: string): boolean => Object.prototype.hasOwnProperty.call(data, key);
  if (!WRAP_UP_KEYS.some(has)) return { diary: raw, evening: undefined };
  // The wrap-up's own two fields written beside "entry" instead of under "evening" are the same answer: taken the same way, so the diary is not refused for a
  // key that only the wrap-up asked for. Anything else the diary did not ask for is still the diary's to refuse.
  const { evening, next, keep, ...rest } = data as Record<string, unknown>;
  return { diary: JSON.stringify(rest), evening: has('evening') ? evening : { next, keep } };
}
