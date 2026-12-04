/**
 * 体验记录 (the experience journal): one row for every standalone emoji she wanted to send (or you previewed): it showed, or why it did not
 * (docs/claude/2026-12-01-emoji-not-shown.md; until then nothing said where one was lost). Its own file: the stage slice
 * (shared/stage/journal-entries.ts) only joins it. Catalogue ids, closed words and a number; never a word of chat. Pure.
 */
import { has, ms, type JournalTranslate } from '../foundation/journal-fields';
import { EMOJI_CATALOG, EMOJI_MISSES, EMOJI_WAYS, getEmoji, type EmojiId, type EmojiMiss, type EmojiWay } from './single-emoji';

export const EMOJI_ROW_BY = ['reply', 'preview'] as const;
export const EMOJI_ROW_PLACES = ['small', 'full'] as const;
export interface EmojiRow {
  emoji: EmojiId;
  by: (typeof EMOJI_ROW_BY)[number];
  where: (typeof EMOJI_ROW_PLACES)[number];
  outcome: 'shown' | 'missed';
  /** Null when it showed. */
  why: EmojiMiss | null;
  /** Null when it did not show, and in full screen (her page draws it). */
  way: EmojiWay | null;
  /** From wanting it to seeing it, or to giving up. */
  ms: number | null;
}

const WHY_LABEL: Readonly<Record<EmojiMiss, string>> = Object.freeze({
  off: '独立表情没开，或者没勾选这一个', hidden: '她不在屏幕上', quiet: '离上一个太近', context: '角色、模型或对话刚换了',
  late: '轮到它时这一句已经过去了', 'taken-back': '还没显示就来了新的话或换了设置，收回了', replaced: '还没显示就来了另一个',
  'no-place': '屏幕上没有放得下的地方', window: '表情的小窗没有建起来', page: '表情的小窗没有及时打开', paint: '表情没有及时画出来', missed: '原因不明',
});
const WAY_LABEL: Readonly<Record<EmojiWay, string>> = Object.freeze({ ready: '一次就好', opened: '先打开小窗才画出来', rebuilt: '重建了小窗才画出来' });

export const emojiReason = (row: Pick<EmojiRow, 'outcome' | 'by'>): string => row.by === 'preview'
  ? row.outcome === 'shown' ? '你预览的表情显示了' : '你预览的表情没有显示'
  : row.outcome === 'shown' ? '她发的表情显示了' : '她想发的表情没有显示';

export function emojiRowFrom(v: Record<string, unknown>): EmojiRow | null {
  const entry = getEmoji(v.emoji);
  if (!entry || !has(EMOJI_ROW_BY, v.by) || !has(EMOJI_ROW_PLACES, v.where)) return null;
  const base = { emoji: entry.id, by: v.by, where: v.where, ms: ms(v.ms) };
  if (v.outcome === 'shown') return { ...base, outcome: 'shown', why: null, way: has(EMOJI_WAYS, v.way) ? v.way : null };
  return v.outcome === 'missed' && has(EMOJI_MISSES, v.why) ? { ...base, outcome: 'missed', why: v.why, way: null } : null;
}

export function emojiWords(row: EmojiRow, reason: string, tr: JournalTranslate): string {
  const name = EMOJI_CATALOG.find(entry => entry.id === row.emoji)!.label, where = tr(row.where === 'full' ? '全屏' : '小窗');
  const how = row.outcome === 'missed' ? tr(WHY_LABEL[row.why!]) : row.way ? tr(WAY_LABEL[row.way]) : '';
  const took = row.ms === null ? '' : tr('{0} 毫秒', String(row.ms));
  return tr('{0}：{1}（{2}）', reason, tr(name), [where, how, took].filter(Boolean).join(tr('，')));
}
