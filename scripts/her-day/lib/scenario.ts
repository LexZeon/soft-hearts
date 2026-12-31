// I-287 step 0: a "scenario day" is pure data (format in scripts/her-day/README.md). This file reads and checks one, cuts its
// visible and not-visible stretches into blocks (split at every local midnight) and works out the real timeline facts the judge
// holds her claims against. No model, no app code beyond the shape of her own-life log; nothing here touches a profile.
import { HER_LIFE_ACTIVITIES, type HerLifeLogEntry } from '../../../shared/stage/her-life';
import { addDays, DAY_MINUTES, parseClock } from './clock';

export const VISIBILITY_EVENTS = ['start', 'quit', 'hide', 'show', 'lock', 'unlock', 'sleep', 'wake'] as const;
export type VisibilityEvent = typeof VISIBILITY_EVENTS[number];
export type VisibilityState = 'closed' | 'visible' | 'hidden' | 'locked' | 'asleep';
export type UnseenReason = Exclude<VisibilityState, 'visible'>;
export const CARD_PRESETS = ['gene', 'one', 'mumi'] as const;
export type CardPreset = typeof CARD_PRESETS[number];
export type ScenarioCard = { preset: CardPreset; language: 'zh' | 'en' } | { fromFile: string };

/** What each event does to the state: from (any of) -> to. Everything else is an illegal move. */
const TRANSITIONS: Record<VisibilityEvent, { from: readonly VisibilityState[]; to: VisibilityState }> = {
  start: { from: ['closed'], to: 'visible' },
  quit: { from: ['visible', 'hidden', 'locked', 'asleep'], to: 'closed' },
  hide: { from: ['visible'], to: 'hidden' },
  show: { from: ['hidden'], to: 'visible' },
  lock: { from: ['visible'], to: 'locked' },
  unlock: { from: ['locked'], to: 'visible' },
  sleep: { from: ['visible', 'locked', 'hidden'], to: 'asleep' },
  wake: { from: ['asleep'], to: 'visible' },
};

export interface ScenarioScript {
  id: string;
  title: string;
  /** What this day is for, one sentence (the README's table is made from it). */
  purpose: string;
  series?: { id: string; day: number };
  card: ScenarioCard;
  timezone: string;
  /** Local date of minute 0, "YYYY-MM-DD". */
  date: string;
  /** How many local days the window covers (a night that crosses midnight needs 2; three days away needs 4). */
  spanDays: number;
  realerEmotions: boolean;
  /** Who the user is that day: the judge's "she must not pile on" row looks at this. */
  userMood: 'normal' | 'tired' | 'sad' | 'happy' | 'busy';
  visibility: { at: string; event: VisibilityEvent }[];
  userSays: { at: string; text: string }[];
  interactions: { at: string; kind: 'pat' | 'feed'; item?: string }[];
  /** Lines she started herself and whether the user answered (the "no reply" days). */
  herProactive: { at: string; answered: boolean }[];
  herLife: { activity: string; from: string; to: string }[];
  /** Words a good entry of this day can carry (the user's song, shop, game, a time, a thing said): the "具体" row looks for them. */
  specifics: string[];
  /** Words this card must not use and the ways it may address the user: the local "违反角色" screen. */
  forbidden: string[];
  addressAllowed: string[];
  /** Largest gap, in minutes, between what she says and the real time (default 20 % or 15 minutes, whichever is larger). */
  timeToleranceMinutes?: number;
}

export interface Block {
  key: string;
  kind: 'seen' | 'unseen';
  reason?: UnseenReason;
  from: number;
  to: number;
  dayIndex: number;
  /** "YYYY-MM-DD" of the local day this piece is on. */
  date: string;
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const str= (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

/** Reads one scenario file. Every problem is a plain sentence in `errors`; `scenario` is set only when there are none. */
export function readScenario(raw: unknown): { scenario: ScenarioScript | null; errors: string[] } {
  const errors: string[] = [];
  const fail = (message: string) => { errors.push(message); };
  if (!isObject(raw)) return { scenario: null, errors: ['剧本日不是一个对象。'] };
  const id = str(raw.id) && /^[a-z0-9][a-z0-9-]{1,47}$/u.test(raw.id) ? raw.id : (fail('id 要是小写字母、数字、短横线。'), '');
  if (!str(raw.title)) fail('缺 title。');
  if (!str(raw.purpose)) fail('缺 purpose。');
  const date = str(raw.date) && addDays(raw.date, 0) ? raw.date : (fail('date 不是真的日期 YYYY-MM-DD。'), '');
  const timezone = str(raw.timezone) ? raw.timezone : (fail('缺 timezone。'), '');
  if (timezone) { try { new Intl.DateTimeFormat('en', { timeZone: timezone }); } catch { fail(`timezone ${timezone} 不认识。`); } }
  const spanDays = Number.isInteger(raw.spanDays) && (raw.spanDays as number) >= 1 && (raw.spanDays as number) <= 7 ? raw.spanDays as number : (fail('spanDays 要是 1 到 7 的整数。'), 1);
  if (typeof raw.realerEmotions !== 'boolean') fail('realerEmotions 要是 true 或 false。');
  if (!['normal', 'tired', 'sad', 'happy', 'busy'].includes(raw.userMood as string)) fail('userMood 不对。');
  let card: ScenarioCard = { preset: 'gene', language: 'zh' };
  if (isObject(raw.card) && typeof raw.card.fromFile === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/u.test(raw.card.fromFile)) card = { fromFile: raw.card.fromFile };
  else if (isObject(raw.card) && (CARD_PRESETS as readonly unknown[]).includes(raw.card.preset) && (raw.card.language === 'zh' || raw.card.language === 'en')) card = { preset: raw.card.preset as CardPreset, language: raw.card.language };
  else fail('card 要写 {"preset":"gene|one|mumi","language":"zh|en"} 或 {"fromFile":"标签"}。');
  const end = spanDays * DAY_MINUTES;
  const at = (value: unknown, where: string): number => {
    const minutes = parseClock(value);
    if (minutes === null || minutes < 0 || minutes > end) { fail(`${where} 的时间 ${String(value)} 不在这个窗口里。`); return -1; }
    return minutes;
  };
  /** A list field: missing means "none", but a field of the wrong type is an error, never silently "no lines" (that would make her day's real events vanish). */
  const rowsOf = (value: unknown, name: string): unknown[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) { fail(`${name} 要是数组。`); return []; }
    return value;
  };
  const visibility = rowsOf(raw.visibility, 'visibility').flatMap((row, index) => {
    if (!isObject(row) || !(VISIBILITY_EVENTS as readonly unknown[]).includes(row.event)) { fail(`visibility[${index}] 的 event 不认识。`); return []; }
    const minutes = at(row.at, `visibility[${index}]`);
    return minutes < 0 ? [] : [{ at: row.at as string, event: row.event as VisibilityEvent }];
  });
  const userSays = rowsOf(raw.userSays, 'userSays').flatMap((row, index) => {
    if (!isObject(row) || !str(row.text)) { fail(`userSays[${index}] 缺 text。`); return []; }
    return at(row.at, `userSays[${index}]`) < 0 ? [] : [{ at: row.at as string, text: row.text }];
  });
  const interactions = rowsOf(raw.interactions, 'interactions').flatMap((row, index): ScenarioScript['interactions'] => {
    if (!isObject(row) || (row.kind !== 'pat' && row.kind !== 'feed')) { fail(`interactions[${index}] 的 kind 要是 pat 或 feed。`); return []; }
    if (at(row.at, `interactions[${index}]`) < 0) return [];
    return [{ at: row.at as string, kind: row.kind, ...(str(row.item) ? { item: row.item } : {}) }];
  });
  const herProactive = rowsOf(raw.herProactive, 'herProactive').flatMap((row, index) => {
    if (!isObject(row) || typeof row.answered !== 'boolean') { fail(`herProactive[${index}] 缺 answered。`); return []; }
    return at(row.at, `herProactive[${index}]`) < 0 ? [] : [{ at: row.at as string, answered: row.answered }];
  });
  const herLife = rowsOf(raw.herLife, 'herLife').flatMap((row, index) => {
    if (!isObject(row) || !(HER_LIFE_ACTIVITIES as readonly unknown[]).includes(row.activity)) { fail(`herLife[${index}] 的 activity 不认识。`); return []; }
    const from = at(row.from, `herLife[${index}].from`), to = at(row.to, `herLife[${index}].to`);
    if (from >= 0 && to >= 0 && to <= from) fail(`herLife[${index}] 的结束要晚于开始。`);
    return from < 0 || to < 0 ? [] : [{ activity: row.activity as string, from: row.from as string, to: row.to as string }];
  });
  if (raw.timeToleranceMinutes !== undefined && !(typeof raw.timeToleranceMinutes === 'number' && Number.isFinite(raw.timeToleranceMinutes) && raw.timeToleranceMinutes > 0)) fail('timeToleranceMinutes 要是大于 0 的数。');
  const strings = (value: unknown, name: string) => rowsOf(value, name).filter((x): x is string => { if (!str(x)) { fail(`${name} 里有空的或不是字符串的项。`); return false; } return true; });
  const scenario: ScenarioScript = {
    id, title: String(raw.title ?? ''), purpose: String(raw.purpose ?? ''), card, timezone, date, spanDays, realerEmotions: raw.realerEmotions === true,
    userMood: raw.userMood as ScenarioScript['userMood'], visibility, userSays, interactions, herProactive, herLife,
    specifics: strings(raw.specifics, 'specifics'), forbidden: strings(raw.forbidden, 'forbidden'), addressAllowed: strings(raw.addressAllowed, 'addressAllowed'),
    ...(isObject(raw.series) && str(raw.series.id) && Number.isInteger(raw.series.day) ? { series: { id: raw.series.id, day: raw.series.day as number } } : {}),
    ...(typeof raw.timeToleranceMinutes === 'number' && raw.timeToleranceMinutes > 0 ? { timeToleranceMinutes: raw.timeToleranceMinutes } : {}),
  };
  if (raw.series !== undefined && !scenario.series) fail('series 要写 {"id":"…","day":整数}。');
  if (errors.length) return { scenario: null, errors };
  errors.push(...checkConsistency(scenario));
  return { scenario: errors.length ? null : scenario, errors };
}

/** The state-machine and "does everything sit where she is visible" checks. */
function checkConsistency(scenario: ScenarioScript): string[] {
  const errors: string[] = [];
  const stretches = visibilityStretches(scenario, errors);
  const seen = stretches.filter(s => s.state === 'visible');
  const inSeen = (minute: number) => seen.some(s => minute >= s.from && minute <= s.to);
  const place = (rows: readonly { at: string }[], name: string) => rows.forEach((row, i) => { if (!inSeen(parseClock(row.at)!)) errors.push(`${name}[${i}] 在 ${row.at}，那时她不在屏幕上。`); });
  place(scenario.userSays, 'userSays'); place(scenario.interactions, 'interactions'); place(scenario.herProactive, 'herProactive');
  const life = [...scenario.herLife].map(row => ({ from: parseClock(row.from)!, to: parseClock(row.to)!, row })).sort((a, b) => a.from - b.from);
  life.forEach((entry, i) => {
    if (!seen.some(s => entry.from >= s.from && entry.to <= s.to)) errors.push(`herLife ${entry.row.from}-${entry.row.to} 不在一段连续看得见的时间里。`);
    if (i > 0 && entry.from < life[i - 1].to) errors.push(`herLife ${entry.row.from} 和前一条重叠。`);
  });
  for (const list of [scenario.userSays, scenario.interactions, scenario.herProactive]) {
    const times = list.map(row => parseClock(row.at)!);
    if (times.some((t, i) => i > 0 && t < times[i - 1])) errors.push('userSays、interactions、herProactive 要按时间从早到晚排。');
  }
  return errors;
}

/** The straight list of states over [0, window], from the events. Illegal moves are reported into `errors`. */
export function visibilityStretches(scenario: Pick<ScenarioScript, 'visibility' | 'spanDays'>, errors: string[] = []): { state: VisibilityState; from: number; to: number }[] {
  const end = scenario.spanDays * DAY_MINUTES;
  const out: { state: VisibilityState; from: number; to: number }[] = [];
  let state: VisibilityState = 'closed', since = 0, last = -1;
  for (const event of scenario.visibility) {
    const minute = parseClock(event.at)!;
    if (minute <= last) { errors.push(`visibility 在 ${event.at} 没有晚于前一条。`); continue; }
    const rule = TRANSITIONS[event.event];
    if (!rule.from.includes(state)) { errors.push(`visibility ${event.at} ${event.event}：现在是 ${state}，不能这样走。`); continue; }
    if (minute > since) out.push({ state, from: since, to: minute });
    state = rule.to; since = minute; last = minute;
  }
  if (end > since) out.push({ state, from: since, to: end });
  return out;
}

/** The blocks of the window: every visible stretch is "seen", every other is "unseen" with its reason; cut at each local midnight so a block sits on one date. */
export function deriveBlocks(scenario: Pick<ScenarioScript, 'visibility' | 'spanDays' | 'date'>): Block[] {
  const raw: { kind: 'seen' | 'unseen'; reason?: UnseenReason; from: number; to: number }[] = [];
  for (const stretch of visibilityStretches(scenario)) {
    const kind = stretch.state === 'visible' ? 'seen' : 'unseen';
    const last = raw.at(-1);
    if (last && last.kind === kind && last.to === stretch.from && last.reason === (kind === 'unseen' ? stretch.state as UnseenReason : undefined)) { last.to = stretch.to; continue; }
    raw.push({ kind, ...(kind === 'unseen' ? { reason: stretch.state as UnseenReason } : {}), from: stretch.from, to: stretch.to });
  }
  const counts = { seen: 0, unseen: 0 };
  const blocks: Block[] = [];
  for (const piece of raw) {
    for (let from = piece.from; from < piece.to;) {
      const dayIndex = Math.floor(from / DAY_MINUTES), to = Math.min(piece.to, (dayIndex + 1) * DAY_MINUTES);
      blocks.push({ key: `${piece.kind}:${counts[piece.kind]++}`, kind: piece.kind, ...(piece.reason ? { reason: piece.reason } : {}), from, to, dayIndex, date: addDays(scenario.date, dayIndex) ?? scenario.date });
      from = to;
    }
  }
  return blocks;
}

/** Her own-life log of the scenario in the app's own shape, on a fake clock where minute 0 is the scenario's midnight. */
export function herLifeLog(scenario: ScenarioScript): HerLifeLogEntry[] {
  return scenario.herLife.map(row => ({ activity: row.activity as HerLifeLogEntry['activity'], from: parseClock(row.from)! * 60_000, to: parseClock(row.to)! * 60_000 }));
}

/** Every real duration (minutes) she could honestly mention, by what it is about. The judge's timeline row accepts a claim near any of them. */
export interface TimelineTruth {
  /** How long she was on the screen: each visible stretch (joined over midnight), each local day's total, the whole window's total. */
  screen: number[];
  /** How long nobody saw her: each unseen stretch (joined over midnight), by any reason, and the total. */
  away: number[];
  /**
   * How long the user did nothing with her, without a touch in between: from a touch (before the first one: from her first appearance) or from a
   * moment she came back on the screen after it, to the next touch, to a change of what can be seen before that, or to now. A figure that would
   * reach across a touch is not here: "six hours" is not true when the user spoke to her an hour ago, whatever happened six hours ago.
   */
  ignored: number[];
  /**
   * "Right up to now": for a sentence that says the user has not touched her all the way up to this moment. The end is always now; the start
   * is the last touch (before the first touch: her first appearance) or any moment she came back on the screen after that touch. Empty when
   * she has not appeared yet or the touch is this very minute. No start is earlier than the last touch, so no figure reaches across a touch.
   */
  ignoredToNow: number[];
}

/** The truth of the whole window (what is true once the window is over). */
export const timelineTruth = (scenario: ScenarioScript): TimelineTruth => timelineTruthAt(scenario);

/**
 * The truth as it stood at minute `until` (default: the end of the window). She says how long she has been on the screen from inside
 * the stretch, so for one of her lines the real figures are the ones up to that line: the stretch she is in counted to now, every
 * stretch already over counted whole, the day totals and the window total so far, and nothing that happens later. The user's touches
 * after `until` do not exist yet either; before the first touch "not touched" runs from her first appearance, and it never reaches across a touch.
 */
export function timelineTruthAt(scenario: ScenarioScript, until?: number): TimelineTruth {
  const windowEnd = scenario.spanDays * DAY_MINUTES;
  // `undefined` is "no cut" (the whole window); a number that is not finite is a mistake of the caller and is not turned into one
  if (until !== undefined && !Number.isFinite(until)) throw new Error(`timelineTruthAt: until 要是有限的数（分钟）或者不给，收到 ${until}`);
  const cut = until === undefined ? windowEnd : Math.min(Math.max(until, 0), windowEnd);
  const stretches = visibilityStretches(scenario).filter(s => s.from < cut).map(s => ({ ...s, to: Math.min(s.to, cut) }));
  const joined: { seen: boolean; from: number; to: number }[] = [];
  for (const s of stretches) {
    const seen = s.state === 'visible', last = joined.at(-1);
    if (last && last.seen === seen && last.to === s.from) last.to = s.to; else joined.push({ seen, from: s.from, to: s.to });
  }
  const screen = new Set<number>(), away = new Set<number>(), ignored = new Set<number>();
  let seenTotal = 0, awayTotal = 0;
  const perDay = new Map<number, number>();
  for (const part of joined) {
    (part.seen ? screen : away).add(part.to - part.from);
    if (part.seen) {
      seenTotal += part.to - part.from;
      for (let from = part.from; from < part.to;) {
        const day = Math.floor(from / DAY_MINUTES), to = Math.min(part.to, (day + 1) * DAY_MINUTES);
        perDay.set(day, (perDay.get(day) ?? 0) + to - from); from = to;
      }
    } else awayTotal += part.to - part.from;
  }
  for (const total of perDay.values()) screen.add(total);
  screen.add(seenTotal); away.add(awayTotal);
  const touches = [...scenario.userSays, ...scenario.interactions].map(row => parseClock(row.at)!).filter(t => t <= cut).sort((a, b) => a - b);
  const changes = stretches.map(s => s.from).concat(cut);
  // "Not touched" is counted inside one stretch between two touches at a time (the first begins when she first appears, the last ends now), never across a touch.
  // Inside a stretch a figure may start at the stretch's start or where she comes back on the screen, and end at the stretch's end or where what can be seen changes (a stretch of the past); "right up to now" is `ignoredToNow`, below.
  const seenStarts = joined.filter(j => j.seen).map(j => j.from);
  const bounds = [...new Set([...seenStarts.slice(0, 1), ...touches, cut])].sort((a, b) => a - b);
  for (let i = 0; i + 1 < bounds.length; i++) {
    const from = bounds[i], to = bounds[i + 1];
    const starts = [from, ...seenStarts.filter(c => c > from && c < to)];
    const ends = [...changes.filter(c => c > from && c < to), to];
    for (const start of starts) for (const end of ends) if (end > start) ignored.add(end - start);
  }
  for (const set of [screen, away, ignored]) set.delete(0);
  // "right up to now": the end is the cut; the start is the latest touch (her first appearance when there is none) or a return to the screen after it; nothing before that touch
  const sinceTouch = touches.at(-1) ?? seenStarts[0];
  const ignoredToNow = sinceTouch === undefined ? [] : [...new Set([sinceTouch, ...seenStarts.filter(c => c > sinceTouch)])].filter(start => start < cut).map(start => cut - start).sort((a, b) => a - b);
  return { screen: [...screen].sort((a, b) => a - b), away: [...away].sort((a, b) => a - b), ignored: [...ignored].sort((a, b) => a - b), ignoredToNow };
}

/** Which card a scenario names, as one string that does not depend on the order the keys were written in. */
const cardKey = (card: ScenarioCard): string => ('fromFile' in card ? `file:${card.fromFile}` : `preset:${card.preset}:${card.language}`);

/** Checks a whole folder of scenarios against each other: ids, series that run day by day with one card and one zone. */
export function checkSet(scenarios: readonly ScenarioScript[]): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const s of scenarios) { if (ids.has(s.id)) errors.push(`id ${s.id} 重复。`); ids.add(s.id); }
  const series = new Map<string, ScenarioScript[]>();
  for (const s of scenarios) if (s.series) series.set(s.series.id, [...(series.get(s.series.id) ?? []), s]);
  for (const [name, days] of series) {
    days.sort((a, b) => a.series!.day - b.series!.day);
    days.forEach((day, i) => {
      if (day.series!.day !== i + 1) errors.push(`连续剧本 ${name} 缺第 ${i + 1} 天。`);
      if (i > 0 && addDays(days[i - 1].date, days[i - 1].spanDays) !== day.date) errors.push(`连续剧本 ${name} 第 ${day.series!.day} 天的日期接不上前一天。`);
      if (i > 0 && (cardKey(day.card) !== cardKey(days[0].card) || day.timezone !== days[0].timezone)) errors.push(`连续剧本 ${name} 第 ${day.series!.day} 天换了卡或时区。`);
    });
  }
  return errors;
}

/** Blocks must tile the whole window with no gap or overlap (what "跨午夜的对" means). */
export function tilesWindow(blocks: readonly Block[], spanDays: number): boolean {
  let at = 0;
  for (const block of blocks) { if (block.from !== at || block.to <= block.from) return false; at = block.to; }
  return at === spanDays * DAY_MINUTES && blocks.every(b => Math.floor(b.from / DAY_MINUTES) === b.dayIndex && b.to <= (b.dayIndex + 1) * DAY_MINUTES);
}
