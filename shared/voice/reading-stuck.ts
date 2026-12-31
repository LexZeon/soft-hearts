import { count, has, type JournalTranslate } from '../foundation/journal-fields';

/**
 * 2026-12-24 (docs/claude/2026-12-24-reading-never-waits-forever.md): where a reading stood when its row was written without having
 * reached its end. Closed words and whole seconds only, never a text.
 */
export const READING_STUCK_ATS = ['text', 'lips', 'bubble', 'handed', 'sounding', 'heard'] as const;
export type ReadingStuckAt = (typeof READING_STUCK_ATS)[number];
export interface ReadingStuck { stuckAt: ReadingStuckAt; stuckSeconds: number; /** The sentence (0 is the first). */ stuckSegment: number }
/** A step this old with nothing after it is told (the row itself is written after 15 s of quiet). */
export const READING_STUCK_MS = 10_000;

export const READING_STUCK_LABEL: Readonly<Record<ReadingStuckAt, string>> = Object.freeze({
  text: '在等这一句的字', lips: '在等亲完', bubble: '在等气泡', handed: '这一句交给了窗口，没听到它开口', sounding: '这一句开了口，没听到它念完', heard: '这一句念完了，没来要下一句' });

/** The three fields of a row, only together and only from the closed words. */
export function readingStuckFrom(v: Record<string, unknown>): Partial<ReadingStuck> {
  const stuckSeconds = count(v.stuckSeconds, 3600), stuckSegment = count(v.stuckSegment, 127);
  return has(READING_STUCK_ATS, v.stuckAt) && stuckSeconds !== undefined && stuckSegment !== undefined ? { stuckAt: v.stuckAt, stuckSeconds, stuckSegment } : {};
}
export function readingStuckWords(entry: Partial<ReadingStuck>, tr: JournalTranslate): string {
  return entry.stuckAt ? tr('停在第 {0} 句：{1}，过了 {2} 秒', String((entry.stuckSegment ?? 0) + 1), tr(READING_STUCK_LABEL[entry.stuckAt]), String(entry.stuckSeconds ?? 0)) : '';
}
