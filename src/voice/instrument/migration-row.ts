// I-288 batch 2 (docs/claude/2026-12-11-i288-batch2-provider-migration.md): one line in 「声音」 after the move from the system voice to her
// own instrument voice: how many characters moved, and 「换回系统语音」. The button writes back only what the move left untouched since
// (shared/voice/instrument-migration.ts instrumentRevertPlan) through the ordinary saves: each card's voice through saveCharacterVoice
// (the character page's own path) and the global default through the settings save. No new host door. Hidden when there is nothing to put back.
import { currentUiLanguage, uiTemplate, uiText } from '../../foundation/ui-language';
import type { CharacterVoice } from '../../../shared/foundation/character-voice';
import type { AppSettings } from '../../../shared/foundation/settings';
import { DEFAULT_TTS_CONFIG } from '../../../shared/voice/tts';
import { instrumentRevertPlan, revertIsEmpty, type MigrationCardInput } from '../../../shared/voice/instrument-migration';

export interface InstrumentMigrationRowPorts {
  settings(): AppSettings;
  /** The cards as the window has them; null before the first card state. */
  cards(): readonly MigrationCardInput[] | null;
  saveCardVoice(id: string, voice: CharacterVoice): Promise<unknown>;
  /** Save the global default as the system voice (the settings save); false = not saved. */
  saveGlobalSystem(): Promise<boolean>;
  notify(message: string, error?: boolean): void;
}

export class InstrumentMigrationRow {
  private readonly line: HTMLElement;
  private readonly button: HTMLButtonElement;
  private busy = false;
  constructor(private readonly root: HTMLElement, private readonly ports: InstrumentMigrationRowPorts) {
    const doc = root.ownerDocument;
    this.line = doc.createElement('span');
    this.button = doc.createElement('button');
    this.button.type = 'button';
    this.button.className = 'subtle';
    this.button.textContent = uiText('换回系统语音');
    this.button.onclick = () => void this.revert();
    root.classList.add('hint');
    root.replaceChildren(this.line, doc.createTextNode(' '), this.button);
    this.refresh();
  }
  /** Shown while something can be put back; called when the settings or the cards change. */
  refresh(): void {
    const settings = this.ports.settings(), record = settings.instrumentVoiceMigration, cards = this.ports.cards();
    const plan = cards ? instrumentRevertPlan(record, cards, settings.tts?.provider ?? DEFAULT_TTS_CONFIG.provider) : null;
    this.root.hidden = !plan || revertIsEmpty(plan);
    if (this.root.hidden || !record || !plan) return;
    // The line says what the button will do now (the cards still on the moved voice), not how many moved: some may have been changed since.
    const count = plan.cards.length;
    const words = count ? uiText('已把 {0} 个角色从系统语音换成她自己的乐器声。', count) : uiText('默认声音已从系统语音换成她自己的乐器声。');
    this.line.textContent = currentUiLanguage() === 'en' && count === 1 ? words.replace('characters', 'character') : words;
    this.button.disabled = this.busy;
  }
  private async revert(): Promise<void> {
    const settings = this.ports.settings(), cards = this.ports.cards();
    if (this.busy || !cards) return;
    const plan = instrumentRevertPlan(settings.instrumentVoiceMigration, cards, settings.tts?.provider ?? DEFAULT_TTS_CONFIG.provider);
    if (revertIsEmpty(plan)) { this.refresh(); return; }
    this.busy = true; this.button.disabled = true;
    try {
      for (const card of plan.cards) await this.ports.saveCardVoice(card.id, card.voice);
      if (plan.global && !(await this.ports.saveGlobalSystem())) throw new Error(uiText('默认声音没有存上。'));
      this.ports.notify(uiTemplate`已换回系统语音（${plan.cards.length} 个角色）。`);
    } catch (error) {
      this.ports.notify(uiText('没能全部换回系统语音：{0}', error instanceof Error ? error.message : String(error)), true);
    } finally {
      this.busy = false;
      this.refresh();
    }
  }
}
