/**
 * The talk before a restart, as the chat page shows it (docs/claude/2026-12-25-behind-lasttalk.md). Display only: nothing here goes into the
 * window's history (what the next message carries), so she never takes it for something just said.
 */
import type { RecentChat } from '../../shared/memory';
import { cleanRowCut } from './chat-continuity';

export interface EarlierRow { kind: 'row'; role: 'user' | 'assistant'; content: string; performed?: true; cut?: { at: number; label: string } }
/** `when`: the date line over a stretch (the first one heads the block); `more`: the talk was longer than what is shown; `end`: below it is now. */
export type EarlierItem = EarlierRow | { kind: 'when'; at: number; first: boolean } | { kind: 'more' } | { kind: 'end' };

/** A new date line: another local day, or this long after the line before. */
const GAP_MS = 3 * 3_600_000;

/** Only for the character the request was made for, while she is still the one on; empty when there is nothing to show. */
export function earlierTalk(recent: RecentChat | null | undefined, requestedFor: string | null, activeNow: string | null): EarlierItem[] {
  const last = recent?.last;
  if (!recent || !requestedFor || recent.characterId !== requestedFor || activeNow !== requestedFor || !Array.isArray(last?.rows)) return [];
  const items: EarlierItem[] = [];
  let before: number | null = null;
  for (const row of last.rows.slice(-24)) {
    if ((row?.role !== 'user' && row?.role !== 'assistant') || typeof row.content !== 'string' || !row.content.trim() || !Number.isFinite(row.at)) continue;
    if (before === null || row.at - before >= GAP_MS || new Date(row.at).toDateString() !== new Date(before).toDateString())
      items.push({ kind: 'when', at: row.at, first: before === null });
    before = row.at;
    const cut = row.role === 'assistant' ? cleanRowCut(row.cut, row.content) : null;
    items.push({ kind: 'row', role: row.role, content: row.content, ...(row.role === 'assistant' && row.performed === true ? { performed: true as const } : {}), ...(cut ? { cut } : {}) });
  }
  if (!items.length) return [];
  return [...(last.more === true ? [{ kind: 'more' as const }] : []), ...items, { kind: 'end' }];
}

/** 「12月24日 22:13」 in the page's language, with the year when it is not this one. */
export function earlierWhen(at: number, language: string, now = Date.now()): string {
  const date = new Date(at), year = date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' as const };
  return date.toLocaleString(language, { ...year, month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}

/**
 * The chat list opens on its newest row. A list that is not on screen (another page is open, which is how a start can find it) has no size
 * and takes no scroll position: it goes to the bottom when it first gets one, instead of opening on the oldest row.
 */
export function showLatest(list: HTMLElement, Watch: (new (changed: () => void) => { observe(target: HTMLElement): void; disconnect(): void }) | undefined = globalThis.ResizeObserver): void {
  list.scrollTop = list.scrollHeight;
  if (list.clientHeight !== 0 || !Watch) return;
  const watch = new Watch(() => { if (!list.clientHeight) return; watch.disconnect(); list.scrollTop = list.scrollHeight; });
  watch.observe(list);
}
