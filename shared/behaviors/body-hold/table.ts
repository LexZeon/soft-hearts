/**
 * I-279: who has her body now, and
 * what may start while it does. The other half of the one interruption arbiter (shared/unbound/action-ends: what may END an action); this
 * table says what may START over one. Every big action asks here before it starts (BodyHoldLedger.claim) and gives her body back when it
 * is over; a new big action must be added here (tests/body-hold-entries.test.ts fails otherwise).
 *
 * Rows: what holds her now. Columns: what would start × where it comes from:
 *   user   you asked (your resting mouse, a game you start or accept, letting go of her after pulling her close)
 *   reply  her reply wrote it (a "go where" word, ⟦kiss⟧ / ⟦hug⟧): blocked only by what cannot happen now (handbook「提示不是锁」1)
 *   own    she wants to by herself (her own reach, her own walk, her own peek / kiss / hug, something she holds out)
 * Every cell is one of four (the user's words):
 *   start   开始
 *   wait    等它做完再开始 (the start is kept and tried again once the holder lets go, with a cap; for her own polled things: "it stays due")
 *   yield   正在做的那个自然让开，再开始 (the holder is asked to give way through its own way back, never a jump)
 *   refuse  这次不开始 (a closed reason word: the journal row; what her reply wrote is told to her next turn)
 * "禁止" only stops something new: nothing here ever freezes what is playing. Pure.
 */

/** What can hold her (the rows' kinds): states read where they live (sleep, a pull, a touch, a game, an offer) and actions that begin and end. */
export const BODY_HOLD_KINDS = ['sleep', 'pull', 'touch', 'walk', 'peek', 'close', 'hands', 'game', 'give'] as const;
export type BodyHoldKind = (typeof BODY_HOLD_KINDS)[number];
/** The table's rows. A walk and a hand reach are two rows each: hers alone, or one that is more than hers (see rowOf). */
export const BODY_HOLDS = ['sleep', 'pull', 'touch', 'walk-own', 'walk-reply', 'peek', 'close', 'hands-own', 'hands', 'game', 'give'] as const;
export type BodyHoldRow = (typeof BODY_HOLDS)[number];
/** What may start, from where, the verdicts and the closed reason words: in the foundation (the stage's journal slice reads them too). */
import { BODY_SOURCES, BODY_STARTS, BODY_VERDICTS, BODY_WHYS, type BodySource, type BodyStart, type BodyVerdict, type BodyWhy } from '../../foundation/body-start-journal';
export { BODY_SOURCES, BODY_STARTS, BODY_VERDICTS, BODY_WHYS, type BodySource, type BodyStart, type BodyVerdict, type BodyWhy };

/** The columns: the sources each start really comes from (a game only starts with you; something she holds out only by herself). */
export const BODY_COLUMNS: Readonly<Record<BodyStart, readonly BodySource[]>> = Object.freeze({
  walk: Object.freeze(['reply', 'own'] as BodySource[]),
  peek: Object.freeze(['user', 'own'] as BodySource[]),
  close: Object.freeze(['user', 'reply', 'own'] as BodySource[]),
  hands: Object.freeze(['user', 'own'] as BodySource[]),
  game: Object.freeze(['user'] as BodySource[]),
  give: Object.freeze(['own'] as BodySource[]),
});
export type BodyColumn = `${BodyStart}.${BodySource}`;
export const bodyColumn = (start: BodyStart, source: BodySource): BodyColumn => `${start}.${source}`;
export const BODY_COLUMN_KEYS: readonly BodyColumn[] = Object.freeze(BODY_STARTS.flatMap(start => BODY_COLUMNS[start].map(source => bodyColumn(start, source))));

export const BODY_ROW_WHY: Readonly<Record<BodyHoldRow, BodyWhy>> = Object.freeze({
  sleep: 'asleep', pull: 'pulled', touch: 'touched', 'walk-own': 'walking', 'walk-reply': 'walking', peek: 'peek', close: 'close', 'hands-own': 'hands', hands: 'hands', game: 'game', give: 'give',
});

type Row = Readonly<Record<BodyColumn, BodyVerdict>>;
/** A row: every column `all`, then the exceptions. */
const row = (all: BodyVerdict, except: Partial<Record<BodyColumn, BodyVerdict>> = {}): Row =>
  Object.freeze(Object.fromEntries(BODY_COLUMN_KEYS.map(key => [key, except[key] ?? all]))) as Row;

/**
 * The table (2026-12-05: the user's answer to the first question and the recommendation for the other three; docs/claude/2026-12-05-body-hold-plan.md).
 * Where a cell keeps what the app did before, the comment says so; where it changed, why.
 */
export const BODY_START_TABLE: Readonly<Record<BodyHoldRow, Row>> = Object.freeze({
  /** Asleep: nothing new starts (what plays finishes by itself). */
  sleep: row('refuse'),
  /** You are pulling her (a large pull, or dragging her window): nothing new starts; letting her go close is the pull's own end (peek / close from you). */
  pull: row('refuse', { 'peek.user': 'start', 'close.user': 'start' }),
  /** Patted, her cheek pinched, a snack on its way: her hand does not reach over it (as before: `free`'s phase); the rest as before. */
  touch: row('start', { 'hands.user': 'refuse', 'hands.own': 'refuse' }),
  /**
   * A walk of her own (换个地方站): her reply wins (the walk brakes, then the new one: as before); her own peek / kiss / hug comes up over it (the
   * life arbiter's order, as before); your resting mouse waits until she stands (question 2); her own reach does not start this time (question 3);
   * a game and something she holds out make it brake (the 'play' end of action-ends, as before).
   */
  'walk-own': row('yield', { 'walk.own': 'wait', 'hands.user': 'wait', 'hands.own': 'refuse' }),
  /**
   * A walk her reply asked for: a newer reply word or a kiss / hug of hers takes over (as before), a game you start ends it (action-ends 'walk':
   * 'play'); her own peek / kiss / hug and her own next walk wait until she is there (new: an own thing no longer brakes what she wrote; action-ends
   * lists no such end for her walk); your resting mouse waits until she stands (question 2); her own reach and an offer of hers: not this time.
   */
  'walk-reply': row('wait', { 'walk.reply': 'yield', 'peek.user': 'yield', 'close.user': 'yield', 'close.reply': 'yield', 'hands.own': 'refuse', 'game.user': 'yield', 'give.own': 'refuse' }),
  /** Up to the lens (the look): only a game you start ends it (action-ends 'look'); nothing else starts over it (as before: closeOn, `busy`). */
  peek: row('refuse', { 'walk.own': 'wait', 'game.user': 'yield' }),
  /** A kiss or a hug: as the look. */
  close: row('refuse', { 'walk.own': 'wait', 'game.user': 'yield' }),
  /**
   * Her own reach for your hand, nobody took it yet: what she wrote wins: a walk (question 1: "手收回，走过来") and a kiss / hug
   * — the hand goes back first; a game you start, and letting her go close after a pull, too. Her own walk waits until the hand is done (question 4).
   */
  'hands-own': row('refuse', { 'walk.reply': 'yield', 'walk.own': 'wait', 'peek.user': 'yield', 'close.user': 'yield', 'close.reply': 'yield', 'game.user': 'yield' }),
  /**
   * A reach you asked for (your resting mouse), or a hand you hold, a pinky, a high five: a walk cannot start while she has your hand (refused, she is
   * told); a kiss / hug she wrote still lets the hand go (2026-11-25: any reach of hers); a game you start, too. Her own walk waits (question 4).
   */
  hands: row('refuse', { 'walk.own': 'wait', 'peek.user': 'yield', 'close.user': 'yield', 'close.reply': 'yield', 'game.user': 'yield' }),
  /** Rock-paper-scissors: her arms and her attention are in the game; her own walk waits. (A kiss she wrote used to start and be ended at once by the game.) */
  game: row('refuse', { 'walk.own': 'wait' }),
  /** Something she holds out: as a game, except a game you start takes over (her offer goes back). */
  give: row('refuse', { 'walk.own': 'wait', 'game.user': 'yield' }),
});

export interface BodyAnswer {
  verdict: BodyVerdict;
  /** The row that decided (its reason word): null when it may start. */
  why: BodyWhy | null;
  /** The rows that give way (only when the verdict is 'yield'). */
  yielding: readonly BodyHoldRow[];
}
const RANK: Readonly<Record<BodyVerdict, number>> = Object.freeze({ start: 0, yield: 1, wait: 2, refuse: 3 });

/** One cell. A column that does not exist (a game from her reply…) is refused: nothing starts that the table does not know. */
export function bodyCell(holding: BodyHoldRow, start: BodyStart, source: BodySource): BodyVerdict {
  if (!BODY_COLUMNS[start]?.includes(source)) return 'refuse';
  return BODY_START_TABLE[holding]?.[bodyColumn(start, source)] ?? 'refuse';
}

/**
 * What every row holding her now says about one start: the strictest cell wins (refuse > wait > yield > start); its reason is the first such row
 * in BODY_HOLDS order. Nothing holding her: start.
 */
export function bodyStart(holding: readonly BodyHoldRow[], start: BodyStart, source: BodySource): BodyAnswer {
  if (!BODY_COLUMNS[start]?.includes(source)) return { verdict: 'refuse', why: null, yielding: [] };
  let verdict: BodyVerdict = 'start', why: BodyWhy | null = null;
  const rows = BODY_HOLDS.filter(r => holding.includes(r));
  for (const r of rows) {
    const cell = bodyCell(r, start, source);
    if (RANK[cell] > RANK[verdict]) { verdict = cell; why = BODY_ROW_WHY[r]; }
  }
  return { verdict, why, yielding: verdict === 'yield' ? rows.filter(r => bodyCell(r, start, source) === 'yield') : [] };
}
