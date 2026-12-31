/**
 * C3 用角色卡文件更新… on a character's tile: what the file would change, the tick for its voice, and the update itself. Nothing is
 * written until the user presses 「更新她的人设」. The page (./CharacterPage) owns one of these.
 */
import { uiText, uiTemplate } from '../foundation/ui-language';
import { cardUpdateSummaryLines, type CharacterCardUpdatePreview } from '../../shared/cards/character-card-update';
import { fileVoiceLabel } from '../../shared/voice';
import type { CharacterCardState } from '../../shared/cards/character-cards';
import type { UnderstandingTrigger } from '../../shared/cards/character-understanding';
import { fileVoiceCost } from './character-page-text';
import { element, type Tile } from './character-page-dom';
import type { CharacterPageOptions } from './CharacterPage';

/** What the update needs of the page it sits on. */
export interface CardFileUpdatePage {
  readonly tiles: ReadonlyMap<string, Tile>;
  disposed(): boolean;
  name(id: string): string | undefined;
  operation(action: () => Promise<void>, id?: string): Promise<void>;
  setStatus(message: string, id?: string): void;
  accept(state: CharacterCardState | null): void;
  discuss(id: string, trigger: UnderstandingTrigger, changedFields: readonly string[]): Promise<void>;
}

export class CharacterCardFileUpdate {
  /** The one update the host is holding for a confirmation (it survives a repaint of the wall). */
  private pendingUpdate: CharacterCardUpdatePreview | null = null;
  /** I-162 step 2: the tick 「也换成文件里的声音」 of the pending update; off by default (her current voice stays). */
  private updateUseVoice = false;

  constructor(private readonly options: CharacterPageOptions, private readonly page: CardFileUpdatePage) {}

  /** The page is going: the host lets go of the held file. */
  dispose(): void {
    if (this.pendingUpdate) { void this.options.api.discardCharacterCardUpdate(this.pendingUpdate.token).catch(() => {}); this.pendingUpdate = null; }
  }

  /** The pending update's lines on her tile (or nothing). */
  paint(id: string, tile = this.page.tiles.get(id)): void {
    if (!tile) return;
    const pending = this.pendingUpdate?.id === id ? this.pendingUpdate : null;
    tile.update.hidden = !pending;
    tile.updateLines.replaceChildren();
    if (!pending) return;
    tile.menu.hidden = true; tile.confirm.hidden = true;
    const name = this.page.name(id) ?? pending.summary.name.before;
    tile.updateLines.append(element('p', 'character-update-title', uiTemplate`用这个文件更新「${name}」？还是同一个她，只换人设。`));
    for (const line of cardUpdateSummaryLines(pending.summary, uiText)) {
      const node = element('p', line.warning ? 'character-update-warning' : '', line.text);
      if (line.warning) node.setAttribute('role', 'alert');
      tile.updateLines.append(node);
    }
    if (pending.summary.fileVoice) { // the file brought another voice: keeping hers is the default, taking the file's is the user's tick
      const row = element('label', 'character-update-voice'), box = element('input'); box.type = 'checkbox'; box.checked = this.updateUseVoice; box.dataset.updateVoice = 'file';
      box.onchange = () => { this.updateUseVoice = box.checked; };
      row.append(box, element('span', '', uiTemplate`也换成文件里的声音（${fileVoiceLabel(pending.summary.fileVoice, uiText)}）；不勾就保留她现在的声音。`));
      const cost = fileVoiceCost(pending.summary.fileVoice); if (cost) row.append(element('small', 'hint', cost));
      tile.updateLines.append(row);
    }
  }

  /**
   * C3 用角色卡文件更新…: the host opens the file and says what it would change; nothing is written until the user
   * presses "更新她的人设" on her tile. Same card, same id: her chats, diary, profile and familiarity stay hers.
   */
  async preview(id: string): Promise<void> {
    await this.page.operation(async () => {
      const preview = await this.options.api.previewCharacterCardUpdate(id);
      if (!preview || this.page.disposed()) return;
      if (this.pendingUpdate) void this.options.api.discardCharacterCardUpdate(this.pendingUpdate.token).catch(() => {});
      this.pendingUpdate = null;
      if (preview.summary.unchanged) {
        void this.options.api.discardCharacterCardUpdate(preview.token).catch(() => {});
        for (const tileId of this.page.tiles.keys()) this.paint(tileId);
        this.page.setStatus(uiText('文件里的人设和她现在的一模一样，不需要更新。'), id);
        return;
      }
      this.pendingUpdate = preview; this.updateUseVoice = false;
      for (const tileId of this.page.tiles.keys()) this.paint(tileId);
      this.page.tiles.get(id)?.root.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    }, id);
  }
  cancel(): void {
    const pending = this.pendingUpdate;
    if (!pending) return;
    this.pendingUpdate = null;
    void this.options.api.discardCharacterCardUpdate(pending.token).catch(() => {});
    this.paint(pending.id);
  }
  async apply(id: string): Promise<void> {
    const pending = this.pendingUpdate;
    if (!pending || pending.id !== id) return;
    await this.page.operation(async () => {
      this.pendingUpdate = null;
      this.paint(id);
      const useFileVoice = this.updateUseVoice; this.updateUseVoice = false;
      const state = await this.options.api.applyCharacterCardUpdate(pending.token, useFileVoice ? { useFileVoice: true } : undefined);
      this.page.accept(state);
      const name = state.cards.find(card => card.id === id)?.name ?? pending.summary.name.after;
      // On the page's own line too: the wall repaints after a card change.
      const message = uiTemplate`已更新「${name}」的人设；她的聊天、日记、画像和熟悉度都还在。`;
      this.page.setStatus(message, id); this.page.setStatus(message);
      if (state.notice) this.options.onError(state.notice);
      // I-018: Claude goes over what changed with the user (skippable; her chats are not part of it).
      void this.page.discuss(id, 'updated', pending.summary.changedFields);
    }, id);
  }
}
