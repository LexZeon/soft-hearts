/**
 * I-312 在意（原型，开关默认关）：她希望用户多陪陪自己，于是有时会吃醋，有时会好奇用户说起的那个人。
 *
 * 是她自己说的：回复尾注（或回复后读这一轮的 haiku）的情境里多两个可选的词，jealous / curious。她没选，这里就什么都没有；
 * 没有词表，没有「听到别人的名字就……」。为什么另起一份，不做成委屈 H 的第三种：委屈会把激素按进「不满 / 失落」的门槛、
 * 情境改成冒犯或失望，于是脸、声音、标签都读成生气或难过；吃醋不是那个，它朝你来。
 *  - 读：她选的词和幅度；亲近 O（越亲越在意，也越好哄）、紧绷 C（更深）、想念 M（刚等了你很久更明显；你一开口它就清零，
 *    所以读重逢那一刻记下的那份）；「更真实的情绪」开着时更明显、更久。困 A 在困倦那一层，由台上读；
 *  - 写：被哄（暖心的话、摸头、点心、抱）就降，降到没有时亲近、舒适、期待上来一点，压力下去一点；没人哄就自己淡，不另扣数；
 *    好奇的那个，你接着聊、她不再好奇了，期待和亲近上来一点点；你不答，它自己散，不扣数；
 *  - 让开：用户难过（concern）或她被吓到时，这份直接放下。有危险信号时由接线处放下（electron/mood/wants-host.ts）。
 * 关着时不记、不给看、存档里没有，提示一个字节不变。纯函数，不读时钟、不写文件。
 */
import { earlyOn } from './early-features';
import type { MoodChannel, MoodContext, MoodEvent, MoodParameters, MoodState, MoodValues } from './mood';
import { moodLevel } from './mood-level';

export type WantsKind = 'jealous' | 'curious';
/** The words she may choose beside the contexts, in the tail's list. */
export const WANTS_KINDS: readonly WantsKind[] = Object.freeze(['jealous', 'curious']);

export interface Wants {
  kind: WantsKind;
  /** 0–100 at `at`; fades from there. */
  depth: number;
  at: number;
  since: number;
  /** When she last said it (absent in what was saved before: `since`). */
  said?: number;
  /** Her own short reason (never in the journal; in her file only while 「允许记录」 is on, electron/mood/worry-kept.ts). */
  cause: string;
  /** That reason is not to be written, also when 「允许记录」 is on again. Never in the file. */
  causeUnkept?: true;
  /** 0..1: how far she has been coaxed. */
  coaxed: number;
  /** 「更真实的情绪」 was on when she said it: longer. */
  more?: true;
  /** Coaxed all the way at this time: a little pride, and closer for a while. */
  eased?: number;
}
export interface WantsLedger {
  wants?: Wants;
  /** You came back after a long time: how much she had missed you then. Her reply comes seconds later, and the message itself cleared M. Not saved. */
  waited?: { m: number; at: number };
}

/** What shows of it now (her snapshot's; the look, her voice and the journal read it). */
export interface WantsView {
  kind: WantsKind; depth: number; since: number; coaxed: number; more?: true;
  /** When she last said it, if that was after `since`: said again, it plays again, not from the start (window-wants.ts). */
  said?: number;
  /** Coaxed all the way this long ago (ms); the depth is 0 then. */
  eased?: number;
}

/** 出厂关；用户自己的版本里由早开名单打开（I-307 `wants-you`）。 */
export const WANTS_YOU_SHIPPED: boolean = false;

export const WANTS_KNOBS = Object.freeze({
  /** 低于这个就没了。 */
  gone: 8,
  /** 用户可能怎么说：吃醋太重 / 看不出来。怎么调：base 是她只选了词、没给幅度时的深浅，per 是每 1 点幅度（0–6）再加多少。 */
  jealous: { base: 32, per: 8, halfLifeMs: 150_000 },
  curious: { base: 55, per: 5, halfLifeMs: 16_000 },
  /** 用户可能怎么说：同一个人聊几句她越来越酸，没完没了。怎么调：同一阵里她再说起，不和剩下的相加，取两个里大的那个（淡了会回来，更重会更深一点）；已经哄掉的那几成不回来；这一阵每过这么久，再说起时的深浅减半。 */
  spellMs: 180_000,
  /** 用户可能怎么说：我难过的时候她还在吃醋。怎么调：听出用户难过以后，这么久里她都不记也不演。 */
  userLowMs: 10 * 60_000,
  /** 用户可能怎么说：开了更真实的情绪也没差别 / 闹太久。怎么调：大几成、慢几倍。 */
  more: { size: 1.25, slower: 4 },
  /** 用户可能怎么说：摸了半天还在醋 / 碰一下就好了。怎么调：摸头按时长（每 5 秒这么多），暖心的话、点心、抱按次，随口接着聊一点点。 */
  soothe: { pat: 95, warm: 34, food: 30, hug: 60, chat: 6 },
  /** 用户可能怎么说：她明明笑着说的，脸还板着。怎么调：笑着、暖着认了一句酸，一开始就当已经哄到几成（0–1）：转回来看你，少往那边看。 */
  glad: 0.5,
  /** 哄好那一下。 */
  relief: { O: 4, E: 5, D: 3, C: -4 } as Partial<Record<MoodChannel, number>>,
  /** 好奇被满足了：你接着聊了，她不再好奇。多久以内的好奇算数。 */
  answered: { D: 2, O: 1.5 } as Partial<Record<MoodChannel, number>>,
  answeredWithinMs: 10 * 60_000,
  /** 哄好以后那点得意和「站得近一点」留多久。 */
  easedMs: 40_000,
  /** 她这会儿离自己基线多远（-1..1）乘这些，加到 1 上；M 是 0–1。 */
  state: { depth: { O: 0.3, C: 0.35, M: 0.35 }, coax: { O: 0.5 }, low: 0.65, high: 1.6 },
  causeChars: 40,
});

let override: boolean | null = null;
/** Tests, the trial scripts; null: as this edition has it. */
export function setWantsYou(on: boolean | null): void { override = on; }
let away: () => boolean = () => false;
/** Asked each time: while it says true there is none of this on her, and nothing new is taken (a danger sign: electron/mood/wants-host.ts). */
export function wantsGiveWay(source: () => boolean): void { away = source; }
/** Also asked by what else is no thing for that moment (electron/wiring/knows-others-wiring.ts). */
export const givesWay = (): boolean => { try { return away() === true; } catch { return true; } };
export const wantsYouOn = (): boolean => override ?? (WANTS_YOU_SHIPPED || earlyOn('wants-you'));

/** The contexts she is offered, as one list: the usual ones, and with it on these two more. */
export const offeredContexts = (contexts: readonly string[]): string => (wantsYouOn() ? [...contexts, ...WANTS_KINDS] : contexts).join('/');
/** For the one who reads her reply afterwards (not her): the two words are read off what she said herself. Nothing of it is ever told to her. */
export const wantsJudgeLine = (): string => wantsYouOn() ? '可以另加一个字段wants：她自己的话里吃了醋（带着玩笑也算）是jealous，对用户说起的人好奇是curious，没有就不写；context照常。' : '';
/** The field beside the context; while it is off, an unknown one as before (it costs the whole answer). */
export const wantsKey = (key: string): boolean => key === 'wants' && wantsYouOn();
/** Her chosen word, when it is one of these two and she was offered it. */
export const wantsOf = (context: unknown): WantsKind | null => wantsYouOn() ? WANTS_KINDS.find(kind => kind === context) ?? null : null;
/**
 * What her choice is for the mood engine: these two are no context of their own there (nothing of the old tables moves). `beside`: the word given beside a
 * context, so a line that is a joke and a little sour at once is both (one word for it had to drop one of the two).
 */
export function readContext(context: unknown, beside?: unknown): { context: unknown; wants?: WantsKind } {
  const own = wantsOf(context), wants = own ?? wantsOf(beside); return wants ? { context: own ? 'neutral' : context, wants } : { context };
}

const clamp = (n: number, low: number, high: number) => Math.min(high, Math.max(low, n));
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** How much of it is left at `now` (0: none). */
export function wantsDepth(wants: Wants | undefined, now: number): number {
  if (!wants || wants.eased !== undefined || !finite(wants.depth) || wants.depth <= 0) return 0;
  const half = WANTS_KNOBS[wants.kind].halfLifeMs * (wants.more ? WANTS_KNOBS.more.slower : 1), depth = wants.depth * Math.pow(2, -Math.max(0, now - wants.at) / half);
  return depth < WANTS_KNOBS.gone ? 0 : depth;
}

export function wantsView(state: Pick<MoodState, 'wants' | 'reason'>, now: number): WantsView | null {
  const wants = state.wants;
  if (!wantsYouOn() || !wants || givesWay()) return null;
  if (state.reason && now - state.reason.at <= 30_000 && (state.reason.context === 'concern' || state.reason.context === 'fright')) return null;
  if (wants.eased !== undefined) { const age = Math.max(0, now - wants.eased); return age < WANTS_KNOBS.easedMs ? { kind: wants.kind, depth: 0, since: wants.since, coaxed: 1, eased: age } : null; }
  const depth = wantsDepth(wants, now);
  return depth > 0 ? { kind: wants.kind, depth, since: wants.since, ...(wants.said !== undefined && wants.said > wants.since ? { said: wants.said } : {}), coaxed: wants.coaxed, ...(wants.more ? { more: true as const } : {}) } : null;
}

function bend(values: MoodValues, p: MoodParameters, weights: Partial<Record<MoodChannel, number>>, more = 0): number {
  let factor = 1 + more;
  for (const [c, weight] of Object.entries(weights) as [MoodChannel, number][]) if (c in values)
    factor += weight * clamp((moodLevel(values[c], p.baseline[c], p.evidence.level) - 50) / 50, -1, 1);
  return clamp(factor, WANTS_KNOBS.state.low, WANTS_KNOBS.state.high);
}
const nudged = (values: MoodValues, by: Partial<Record<MoodChannel, number>>): MoodValues => {
  const next = { ...values };
  for (const [c, delta] of Object.entries(by) as [MoodChannel, number][]) next[c] = clamp(next[c] + delta, 0, 100);
  return next;
};

/** Coaxed by `amount`: less of it, and once nothing is left the ease of being made up with. */
function soothe(state: MoodState, amount: number, now: number, p: MoodParameters): void {
  const wants = state.wants, before = wantsDepth(wants, now);
  if (!wants || wants.kind !== 'jealous' || before <= 0 || amount <= 0) return;
  const after = before - amount * clamp(p.weights.comfortable, 0.5, 2) * bend(state.values, p, WANTS_KNOBS.state.coax);
  if (after >= WANTS_KNOBS.gone) { state.wants = { ...wants, depth: after, at: now, coaxed: clamp(1 - (1 - wants.coaxed) * after / before, 0, 1) }; return; }
  state.wants = { ...wants, depth: 0, at: now, coaxed: 1, eased: now };
  state.values = nudged(state.values, WANTS_KNOBS.relief);
}

/**
 * After an event has moved her numbers (applyMoodEvent's last step). Reads the kind of event, her own word, the size she gave it and her reason;
 * the user's words never come in here.
 */
export function wantsAfterEvent(state: MoodState, event: MoodEvent, now: number, p: MoodParameters): MoodState {
  if (!wantsYouOn()) { if (!state.wants && !state.waited) return state; const { wants: _old, waited: _long, ...rest } = state; return rest; }
  const next: MoodState = { ...state }, context: MoodContext | undefined = event.type === 'chat' || event.type === 'appraisal' ? event.context : undefined;
  if (event.type === 'chat' && state.reunion?.id === event.id) next.waited = { m: state.reunion.longing, at: now };
  if (next.waited && !(now - next.waited.at < WANTS_KNOBS.answeredWithinMs)) delete next.waited;
  const word = event.type === 'appraisal' ? event.wants : undefined;
  if (context === 'concern' || context === 'fright' || givesWay()) { delete next.wants; return next; }
  // Glad and a little sour in one breath ("I was counting, you know", said laughing): while she is jealous that is her being made up with, not more of it.
  const warm = context === 'support' || context === 'positive', kept = word && warm && word === 'jealous' && next.wants?.kind === 'jealous' && wantsDepth(next.wants, now) > 0;
  if (word && !kept) {
    const k = WANTS_KNOBS[word], given = event.type === 'appraisal' && !(warm && word === 'jealous') ? Object.values(event.delta).map(n => Math.abs(n ?? 0)) : [], more = event.type === 'appraisal' && event.wantsMore === true;
    const waited = clamp((next.waited?.m ?? state.longing) / 100, 0, 1);
    const amount = (k.base + k.per * clamp(Math.max(0, ...given), 0, 6)) * (more ? WANTS_KNOBS.more.size : 1) * bend(state.values, p, { O: WANTS_KNOBS.state.depth.O, C: WANTS_KNOBS.state.depth.C }, WANTS_KNOBS.state.depth.M * waited);
    const old = next.wants?.kind === word && wantsDepth(next.wants, now) > 0 ? next.wants : undefined, before = wantsDepth(old, now);
    const cause = event.type === 'appraisal' ? (event.reason ?? '').trim().slice(0, WANTS_KNOBS.causeChars) : '';
    next.wants = { kind: word, depth: clamp(old ? Math.max(before, amount * (1 - old.coaxed) * Math.pow(2, -Math.max(0, now - old.since) / WANTS_KNOBS.spellMs)) : amount, 0, 100), at: now, since: old ? old.since : now, said: now, cause: cause || old?.cause || '', ...(!cause && old?.causeUnkept ? { causeUnkept: true as const } : {}), coaxed: Math.max(old?.coaxed ?? 0, warm && word === 'jealous' ? WANTS_KNOBS.glad : 0), ...(more ? { more: true as const } : {}) };
    return next;
  }
  if (event.type === 'appraisal' && next.wants?.kind === 'curious') {
    if (now - next.wants.at <= WANTS_KNOBS.answeredWithinMs) next.values = nudged(next.values, WANTS_KNOBS.answered);
    delete next.wants;
    return next;
  }
  const S = WANTS_KNOBS.soothe;
  soothe(next, event.type === 'rua' ? S.pat * clamp(event.effectiveMs / p.interaction.ruaDoseMs, 0, 1) : event.type === 'food' ? S.food
    : event.type === 'appraisal' ? warm ? S.warm : S.chat : 0, now, p);
  return next;
}
/** A hug or a kiss between you two (a lift, not an event: applyMoodLift). */
export function wantsAfterHug(state: MoodState, now: number, p: MoodParameters): MoodState {
  if (!wantsYouOn() || !state.wants) return state;
  const next = { ...state }; soothe(next, WANTS_KNOBS.soothe.hug, now, p); return next;
}
/** Put away whole: the user is not well (electron/mood/wants-host.ts UserLow). */
export function withoutWants(state: MoodState): MoodState { if (!state.wants) return state; const { wants: _away, ...rest } = state; return rest; }

/** Read back from her file; anything odd costs only this. Off: not read (as the hurt). `savedAt`: a time later than that is no time of hers (the clock was put back since): that moment (mood-saved.ts). */
export function restoreWants(value: unknown, savedAt = Infinity): Wants | undefined {
  if (!wantsYouOn() || !value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const w = value as Record<string, unknown>;
  if ((w.kind !== 'jealous' && w.kind !== 'curious') || ![w.depth, w.at, w.since, w.coaxed].every(n => finite(n) && n >= 0) || (w.depth as number) > 100 || typeof w.cause !== 'string' || w.cause.length > 200) return undefined;
  if (w.eased !== undefined && (!finite(w.eased) || w.eased < 0)) return undefined;
  const time = (at: unknown) => Math.min(at as number, savedAt);
  return { kind: w.kind, depth: w.depth as number, at: time(w.at), since: time(w.since), cause: w.cause, coaxed: Math.min(1, w.coaxed as number), ...(finite(w.said) && w.said >= 0 ? { said: time(w.said) } : {}), ...(w.more === true ? { more: true as const } : {}), ...(w.eased !== undefined ? { eased: time(w.eased) } : {}) };
}
