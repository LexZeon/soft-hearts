/**
 * The standalone emoji in full screen, the host's side (docs/claude/2026-11-30-emoji-both-places.md). The stage part hands it one cue at a
 * time (electron/stage/single-emoji-out.ts); it goes only to the window she is shown in, as a reply's bubble does: with several characters
 * on stage a reply's emoji goes to whoever said it. The page's answer counts only from the shown window and only for the last one sent.
 */
import { UNBOUND_REQUESTS } from '../../shared/unbound/scene';
import { UNBOUND_EMOJI_EVENT, parseUnboundEmoji, parseUnboundEmojiReport, type UnboundEmoji } from '../../shared/unbound/emoji';

export interface EmojiBridgeHost<W> {
  /** The window she is shown in now (null while entering, leaving or at home). */
  shown(): W | null;
  /** To whoever said `replyId`, else to the window she is shown in. */
  send(channel: string, value: unknown, replyId: string | null): void;
}
type Handle<W> = (channel: string, operation: (win: W, ...args: unknown[]) => unknown) => void;

export class UnboundEmojiBridge<W> {
  private last: { token: string; replyId: string | null } | null = null;
  /** The stage part's: the page said whether the one it was given showed. */
  answered: ((token: string, shown: boolean) => void) | null = null;
  constructor(private readonly host: EmojiBridgeHost<W>) {}

  register(handle: Handle<W>): void {
    handle(UNBOUND_REQUESTS.emojiShown, (win, value) => {
      const report = parseUnboundEmojiReport(value);
      if (report && this.host.shown() === win && this.last?.token === report.token) this.answered?.(report.token, report.shown);
    });
  }
  /** False while she is not out (nothing is sent). */
  show(value: UnboundEmoji, replyId: string | null): boolean {
    const emoji = parseUnboundEmoji(value);
    if (!emoji || !this.host.shown()) return false;
    this.last = { token: emoji.token, replyId };
    this.host.send(UNBOUND_EMOJI_EVENT, emoji, replyId);
    return true;
  }
  /** Takes the last one away (from the same window it went to). */
  clear(): void {
    const last = this.last;
    this.last = null;
    if (last && this.host.shown()) this.host.send(UNBOUND_EMOJI_EVENT, null, last.replyId);
  }
}
