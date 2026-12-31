/**
 * What of her mood goes into mood-state.json, and how it comes back. Pure; the file itself is electron/mood/mood-file.ts.
 *
 * What was written always reads back (2026-12-25: 31 lines of hers nobody had answered were written and then refused, and with them every
 * character's mood). So the bounds here are the ones the writing side keeps (MOOD_KEPT, used by both), and going past one costs nothing:
 *   a number out of its range        the nearest one inside it; a time no clock can show: the moment she was saved
 *                                    (of her wish and her hurt also one later than that: it would not fade until then)
 *   a list longer than it is kept    its newest part, as the next event would leave it
 *   a field that is not there        as in a new mood (an older version did not have it)
 *   something else than it should be a word for a number, no numbers of hers at all: refused (thrown), and only this character's
 */
import { advanceMood, createMoodState, DEFAULT_MOOD_PARAMETERS, MOOD_CHANNELS, MOOD_CONTEXTS, validateMoodParameters, type MoodParameters, type MoodState } from './mood';
import { hurtFeelingsOn, restoreHurt } from './mood-hurt';
import { restoreWants, wantsYouOn } from './mood-wants';
import { keptEase } from './mood-longing';
import { restoreTouchAnswers } from './mood-touch-answer';

/** How much of each list is kept, live and in the file. `hour`: speech times; `doses`: the deepest a source's freshness goes. */
export const MOOD_KEPT = Object.freeze({ ids: 256, chats: 64, sources: 32, doses: 64, hour: 30 });
/**
 * ddc3ef8c7 and earlier refuse the whole file, every character with it, for more unanswered lines than this. The count itself has no top,
 * so what is over goes beside it in `unansweredOver`, which they do not read.
 */
const UNANSWERED_BEFORE = 30;
type Saved = MoodState & { unansweredOver?: number };
/** The last moment a date can show: a later "time" is no time. */
const LAST_DATE = 8.64e15;

/** JSON-safe private state. Live gestures and already emitted cues do not resume after launch. */
export function serializeMoodState(state: MoodState): MoodState {
  const saved: Saved = structuredClone(state);
  if (saved.unansweredSpeech > UNANSWERED_BEFORE) {
    saved.unansweredOver = saved.unansweredSpeech - UNANSWERED_BEFORE;
    saved.unansweredSpeech = UNANSWERED_BEFORE;
  }
  saved.phase = "idle";
  saved.lastRuaAt = null;
  saved.trend = [];
  saved.cue = null;
  saved.reunion = null;
  saved.blushCue = null;
  if (!hurtFeelingsOn()) delete saved.hurt; // switched off, the file is as it was before there was a hurt
  if (!wantsYouOn()) delete saved.wants; // I-312, the same
  delete saved.waited;
  return saved;
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const refuse = (what = "state"): never => { throw new Error(`Invalid persisted mood ${what}`); };
/** Not there: `absent`. Not a number: refused. Outside: the nearest inside. */
function within(value: unknown, low: number, high: number, absent?: number): number {
  if (value === undefined && absent !== undefined) return absent;
  if (typeof value !== "number" || !Number.isFinite(value)) return refuse();
  return Math.min(high, Math.max(low, value));
}
function list(value: unknown): unknown[] { return value === undefined ? [] : Array.isArray(value) ? value : refuse(); }
function ids(value: unknown, kept: number): string[] {
  const all = list(value);
  return all.every(id => typeof id === "string") ? (all as string[]).filter(Boolean).slice(-kept) : refuse();
}

/** Checks every persisted field used by arithmetic. Throws only for what cannot be read as her mood; callers keep the original then. */
export function restoreMoodState(input: unknown, now: number, p: MoodParameters = DEFAULT_MOOD_PARAMETERS): MoodState {
  p = validateMoodParameters(p);
  if (!record(input)) throw new Error("Invalid mood state");
  if (input.version !== 1) throw new Error("Unsupported mood state version");
  const values = input.values;
  if (!record(values)) return refuse();
  const updatedAt = within(input.updatedAt, 0, Infinity) > LAST_DATE ? now : within(input.updatedAt, 0, LAST_DATE);
  const time = (value: unknown) => { const at = within(value, 0, Infinity); return at > LAST_DATE ? updatedAt : at; };
  const maybeTime = (value: unknown) => value === null || value === undefined ? null : time(value);

  const state = createMoodState(updatedAt, p);
  for (const channel of MOOD_CHANNELS) state.values[channel] = within(values[channel], 0, 100);
  state.lastInteractionAt = maybeTime(input.lastInteractionAt);
  state.onlineIdleMs = within(input.onlineIdleMs, 0, Number.MAX_SAFE_INTEGER, 0);
  state.boredom = within(input.boredom, 0, 100, 0);
  state.longing = within(input.longing, 0, 100, 0);
  if (input.longingEase !== undefined) state.longingEase = keptEase(within(input.longingEase, 0, Number.MAX_VALUE), state.longing);
  for (const key of ["lastCryingAt", "lastLookAt", "lastMotionAt", "lastSpeechAt", "lastBlushAt"] as const) state[key] = maybeTime(input[key]);
  state.speechTimes = list(input.speechTimes).map(time).slice(-MOOD_KEPT.hour);
  state.unansweredSpeech = Math.floor(within(input.unansweredSpeech, 0, Number.MAX_SAFE_INTEGER, 0)) // no top: it only lengthens the wait (I-039)
    + Math.floor(within(input.unansweredOver, 0, Number.MAX_SAFE_INTEGER, 0));
  state.recentEventIds = ids(input.recentEventIds, MOOD_KEPT.ids);
  state.recentChatIds = ids(input.recentChatIds, MOOD_KEPT.chats);
  state.appraisedChatIds = ids(input.appraisedChatIds, MOOD_KEPT.chats);
  state.freshness = freshness(input.freshness, time);
  state.reason = reason(input.reason, time);
  const answers = input.touchAnswers, last = input.lastTouchAnswerAt;
  if (!restoreTouchAnswers({ ...(answers === undefined ? {} : { touchAnswers: list(answers).map(time).slice(-MOOD_KEPT.hour) }),
    ...(last === undefined ? {} : { lastTouchAnswerAt: time(last) }) }, state)) return refuse();
  const hurt = restoreHurt(input.hurt, updatedAt);
  if (hurt) state.hurt = hurt;
  const wants = restoreWants(input.wants, updatedAt);
  if (wants) state.wants = wants;
  return advanceMood(state, now, { online: false }, p);
}

/** How used she is to each source. One this version does not know is left out; too many: those longest ago go first, a pat and a snack never. */
function freshness(value: unknown, time: (value: unknown) => number): MoodState["freshness"] {
  if (value === undefined) return {};
  if (!record(value)) return refuse("freshness");
  const own = (source: string) => source === "rua" || source === "food";
  const rows = Object.entries(value).filter(([source]) => own(source) || source.startsWith("chat:")).map(([source, row]) => {
    if (!record(row)) return refuse("freshness");
    return [source, { doses: within(row.doses, 0, MOOD_KEPT.doses), lastEventAt: time(row.lastEventAt), recoveredAt: time(row.recoveredAt) }] as const;
  });
  const old = rows.filter(([source]) => !own(source)).sort((a, b) => a[1].lastEventAt - b[1].lastEventAt).slice(0, Math.max(0, rows.length - MOOD_KEPT.sources));
  return Object.fromEntries(rows.filter(row => !old.includes(row)));
}

/** Her latest reason; one in a context this version does not know is none. */
function reason(value: unknown, time: (value: unknown) => number): MoodState["reason"] {
  if (value === null || value === undefined) return null;
  if (!record(value) || typeof value.text !== "string" || typeof value.eventId !== "string" || typeof value.context !== "string") return refuse("reason");
  const context = MOOD_CONTEXTS.find(known => known === value.context), at = time(value.at);
  return context ? { text: value.text.slice(0, 200), at, context, eventId: value.eventId.slice(0, 160) } : null;
}

type Leaf = readonly [owner: string | null, key: string];
/**
 * The card's numbers beside her mood: a copy of what her card says (the card's own win when she comes on screen), so a bad one never costs her
 * mood. Each number that holds is kept; one that does not, or is not there, is the usual one; one this version does not know is left out.
 */
export function savedMoodParameters(input: unknown): { parameters: MoodParameters; whole: boolean } {
  try { return { parameters: validateMoodParameters(input), whole: true }; } catch { /* number by number */ }
  const raw = record(input) ? input : {};
  let kept = structuredClone(DEFAULT_MOOD_PARAMETERS) as unknown as Record<string, unknown>, left: Leaf[] = [];
  for (const [owner, value] of Object.entries(DEFAULT_MOOD_PARAMETERS)) left.push(...(typeof value === "object" ? Object.keys(value).map(key => [owner, key] as const) : [[null, owner] as const]));
  // Again while one more fits: three thresholds in a row (look, move, speak) may only move up in the right order.
  for (let before = -1; before !== left.length;) {
    before = left.length;
    left = left.filter(([owner, key]) => {
      const from = owner === null ? raw : raw[owner];
      if (!record(from) || !Object.hasOwn(from, key)) return true;
      const tried = structuredClone(kept);
      (owner === null ? tried : tried[owner] as Record<string, unknown>)[key] = from[key];
      try { kept = validateMoodParameters(tried) as unknown as Record<string, unknown>; return false; } catch { return true; }
    });
  }
  return { parameters: kept as unknown as MoodParameters, whole: false };
}
