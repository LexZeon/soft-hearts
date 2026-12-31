/**
 * I-279 her body (shared/behaviors/body-hold/): the closed words of a start that asked her body, and its 体验记录 row.
 *
 * They live in the foundation because two parts need them: the actions part's table (shared/behaviors/body-hold/table.ts re-exports the
 * word lists) and the stage part's journal slice (shared/stage/journal-entries.ts), and a slice takes another part's words only from here
 * (tests/journal-slices.test.ts).
 *
 * One row when a start asked her body and did not simply start: it waits, the one holding her gives way, or it does not happen this time, and
 * why. Written only for event-like starts (a cue of hers, your resting mouse, a word her reply wrote, a game): her own things that are polled
 * every second write nothing. Never a word of chat. Pure.
 */

/** What may start. */
export const BODY_STARTS = ['walk', 'peek', 'close', 'hands', 'game', 'give'] as const;
export type BodyStart = (typeof BODY_STARTS)[number];
export const BODY_SOURCES = ['user', 'reply', 'own'] as const;
export type BodySource = (typeof BODY_SOURCES)[number];
export const BODY_VERDICTS = ['start', 'wait', 'yield', 'refuse'] as const;
export type BodyVerdict = (typeof BODY_VERDICTS)[number];
/** The closed reason words (one per row kind of the table): why a start waits or does not happen. */
export const BODY_WHYS = ['asleep', 'pulled', 'touched', 'walking', 'peek', 'close', 'hands', 'game', 'give'] as const;
export type BodyWhy = (typeof BODY_WHYS)[number];

export interface BodyStartJournalRow { start: BodyStart; source: BodySource; verdict: Exclude<BodyVerdict, 'start'>; why: BodyWhy }

const has = <T extends string>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value);

export const BODY_START_LABEL: Readonly<Record<BodyStart, string>> = Object.freeze({ walk: '走过去', peek: '凑到镜头前', close: '亲亲抱抱', hands: '伸手', game: '猜拳', give: '递东西' });
export const BODY_SOURCE_LABEL: Readonly<Record<BodySource, string>> = Object.freeze({ user: '你叫的', reply: '她回复里写的', own: '她自己想的' });
export const BODY_VERDICT_LABEL: Readonly<Record<Exclude<BodyVerdict, 'start'>, string>> = Object.freeze({ wait: '等它做完', yield: '正在做的让开了', refuse: '这次不做' });
export const BODY_WHY_LABEL: Readonly<Record<BodyWhy, string>> = Object.freeze({
  asleep: '她在睡', pulled: '你在拉她', touched: '你在摸她或喂她', walking: '她在走', peek: '她凑在镜头前', close: '她在亲亲抱抱', hands: '她在伸手或牵着你的手',
  game: '在猜拳', give: '她在递东西',
});

export const bodyStartReason = (row: Pick<BodyStartJournalRow, 'verdict'>): string =>
  row.verdict === 'refuse' ? '一个动作这次没有开始' : row.verdict === 'wait' ? '一个动作在等另一个做完' : '一个动作开始前，正在做的让开了';

/** The row from what a caller handed in, field by field from closed sets; null when anything does not fit. */
export function bodyStartRowFrom(v: Record<string, unknown>): BodyStartJournalRow | null {
  if (!has(BODY_STARTS, v.start) || !has(BODY_SOURCES, v.source) || !has(BODY_WHYS, v.why)) return null;
  if (!has(BODY_VERDICTS, v.verdict) || v.verdict === 'start') return null;
  return { start: v.start, source: v.source, verdict: v.verdict, why: v.why };
}

export function bodyStartWords(row: BodyStartJournalRow, reason: string, tr: (source: string, ...values: string[]) => string): string {
  return tr('{0}：{1}（{2}），{3}：{4}', reason, tr(BODY_START_LABEL[row.start]), tr(BODY_SOURCE_LABEL[row.source]), tr(BODY_VERDICT_LABEL[row.verdict]), tr(BODY_WHY_LABEL[row.why]));
}
