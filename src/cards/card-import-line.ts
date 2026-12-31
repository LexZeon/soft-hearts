/**
 * 导入角色卡文件: what came of it, right under the button (docs/claude/2026-12-27-box-and-import.md; T-2056: the reason stood below the wall, the
 * archive and the bin, and the notice only said to try again, which cannot help with a greeting that is too long or a card with a lorebook).
 * The reasons are the host's own lines (electron/cards/, shared/cards/character-cards.ts), shown in the page's language (foundation/host-line.ts).
 */
import { refusalSentence, withoutRemotePrefix } from '../foundation/remote-error';
import { uiText } from '../foundation/ui-language';
import { conciseFailure } from '../settings';
import { element } from './character-page-dom';

/** Why the card was not imported, when it is a line of ours; null: we are not sure (a raw error, a path), and the general words stand. */
export function importReason(error: unknown): string | null {
  const said = refusalSentence(withoutRemotePrefix(error instanceof Error ? error.message : String(error)));
  return said === uiText('操作没有完成，请查看详情后重试。') ? null : said;
}

/** One node for the page's whole life, so a screen reader hears what is put in it; each repaint of the add tile takes it in again. */
export class ImportLine {
  readonly node = element('output', 'character-import-status');

  constructor() { this.node.setAttribute('role', 'status'); this.node.setAttribute('aria-live', 'polite'); }

  say(text: string, refused = false): void {
    this.node.className = refused ? 'character-import-status refused' : 'character-import-status';
    this.node.textContent = text;
    if (text) this.node.scrollIntoView?.({ block: 'nearest' });
  }

  /** Says why it failed. true: it is all said here, so no notice goes over it; false: the notice with its details comes as before. */
  fail(error: unknown): boolean {
    const reason = importReason(error);
    this.say(reason ?? conciseFailure(error instanceof Error ? error.message : String(error)), true);
    return reason !== null;
  }
}
