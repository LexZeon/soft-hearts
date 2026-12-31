// Renderer wiring, 大脑 · 回复气泡: one click shows all of her reply that has arrived (docs/claude/2026-12-21-long-reply-pace.md).
// The companion window hears the click from its bubble (the host: desk:reply-reveal); the chat page takes it on the reply's own row.
// Either one tells the other window. No imports of other wiring files: what it works on is handed in.
import { uiText } from '../foundation/ui-language';

/** The chat line under the box while the reply is finished but not all on screen yet. */
export const READOUT_STILL_SHOWING = '还在显示她的回复…';

interface Readout { reveal(id?: string): string | null; readonly unshown: string | null }
interface Follow { readonly holding: string | null; over(id: string, why: 'click'): void }

/** The chat line once her reply's stream has ended: never "complete" while words of it are still to come on screen. */
export function replyStatusLine(type: string, stillShowing: boolean, hasBody: boolean): string {
  if (type === 'stopped') return uiText('Enter 发送 · Shift + Enter 换行'); // the user's own stop: the idle line, nothing about it
  if (type === 'error') return uiText('这句她没接上');
  return stillShowing ? uiText(READOUT_STILL_SHOWING) : hasBody ? uiText('回复完成') : uiText('本次未返回回复正文');
}

/** The status said "still showing": once it all shows, or nothing more will, say the reply is complete. */
export function settleReadoutStatus(line: { textContent: string | null } | null = typeof document === 'undefined' ? null : document.getElementById('chat-state')): void {
  if (line && line.textContent === uiText(READOUT_STILL_SHOWING)) line.textContent = uiText('回复完成');
}

/** Show all of reply `id` (none: the one on screen): the text, never the voice, which reads on. The id revealed, or null. */
export function revealReply(presentation: Readout, follow: Follow, id?: string): string | null {
  const shown = presentation.reveal(id);
  const held = follow.holding;
  const released = held && (id === undefined || held === id) ? held : null;
  if (released) follow.over(released, 'click'); // her bubble was waiting for her voice: the words come, the voice goes on
  if (presentation.unshown === null) settleReadoutStatus();
  return shown ?? released;
}

/** The row of the reply being shown says it can be clicked (the hand cursor; no words). */
export function markUnshownRow(body: { closest?(selector: string): Element | null } | null, unshown: boolean): void { body?.closest?.('.message')?.classList[unshown ? 'add' : 'remove']?.('message-unshown'); }

interface ScrollList { scrollTop: number; readonly scrollHeight: number }

/** The chat list goes to its newest line, except on a reply the user opened: there their reading place stays. */
export function followChat(list: ScrollList, opened: boolean): void { if (!opened) list.scrollTop = list.scrollHeight; }

/**
 * Her row in the chat page. The same words are not written again and more words are added after the ones there, so a selection in
 * the row survives the telling that goes on underneath an opened reply.
 */
export function paintChatRow(body: HTMLElement, list: ScrollList, text: string, opened: boolean): void {
  if (body.textContent !== text) {
    const words = body.firstChild as Text | null;
    if (words && words === body.lastChild && words.nodeType === 3 && text.startsWith(words.data)) words.appendData(text.slice(words.data.length));
    else body.textContent = text;
  }
  followChat(list, opened);
}

/**
 * The click came from the other window (the chat page's row): this window's bubble is opened first, so the words that then arrive
 * leave it where she had got to, scrollable, instead of jumping to the end.
 */
export function revealFromElsewhere(presentation: Readout, follow: Follow, bubble: { openAnswer(id: string): void } | null, id: string): void {
  bubble?.openAnswer(id);
  revealReply(presentation, follow, id);
}

/** A readout that paints no more (replaced, superseded or cancelled) takes back the click its row offered: only the reply being told has one. */
export function unmarkRows(page: { querySelectorAll(selector: string): Iterable<Element> }): void {
  for (const row of page.querySelectorAll('.message-unshown')) row.classList.remove('message-unshown');
}

/** A plain click: not the end of a drag or a text selection, and not on a control inside the row. */
export function plainClick(click: { button: number; clientX: number; clientY: number; target: unknown }, down: { x: number; y: number } | null, selected: string): boolean {
  if (click.button !== 0 || selected) return false;
  if (down && Math.hypot(click.clientX - down.x, click.clientY - down.y) > 4) return false;
  const target = click.target as { closest?(selector: string): unknown } | null;
  return !target?.closest?.('button, a, input, select, textarea, label, summary');
}

export function wireReplyReveal(ports: {
  presentation: Readout;
  follow: () => Follow;
  isPet: boolean; // no-pet-ok: the existing name of the companion window flag
  share(id: string): void;
  /** The chat page's row of the reply being shown, or null. */
  row(): Element | null;
}): void {
  const reveal = () => {
    const row = ports.row(), id = revealReply(ports.presentation, ports.follow());
    if (!id) return;
    row?.classList.remove('message-unshown');
    ports.share(id);
  };
  if (ports.isPet) { window.desktop.onReplyReveal(reveal); return; } // no-pet-ok: the companion window flag
  const messages = document.getElementById('messages');
  let down: { x: number; y: number } | null = null;
  messages?.addEventListener('pointerdown', event => { down = { x: event.clientX, y: event.clientY }; });
  messages?.addEventListener('click', event => {
    if (!ports.presentation.unshown || !ports.row()?.contains(event.target as Node)) return;
    if (plainClick(event, down, window.getSelection()?.toString() ?? '')) reveal();
  });
}
