// 「解除这个模型绑定的声音」 and its 「撤回」 (2026-12-22): the window's side of shared/voice/unbind-bound-voice.ts. It saves through the same settings
// save as the voice page and keeps the one receipt that can be taken back, in memory, until the app closes. It starts no voice and spends nothing.
import { planUnbind, restoreUnbound, type UnboundReceipt, type VoiceSettings, type VoiceSubject } from '../../shared/voice';
import { characterTtsConfig } from '../../shared/voice/character-voice-resolver';
import type { TtsConfig } from '../../shared/foundation/tts-config';
import type { BoundVoiceActions } from '../foundation/bound-voice-actions';

export interface BoundVoiceUnbindPorts {
  settings(): VoiceSettings;
  /** The character on stage and the model shown. */
  context(): { characterId: string; modelPath: string };
  /** Her card as it will be once the host has written what it owes (null: not read yet). */
  card(): VoiceSubject | null;
  /** Saves the settings with this `tts`; false (the settings put back, the reason already said) when it could not. */
  save(tts: TtsConfig): Promise<boolean>;
  /** Both pages read their note again. */
  changed(): void;
}

export class BoundVoiceUnbinder implements BoundVoiceActions {
  private taken: (UnboundReceipt & { shownModel: string }) | null = null;
  private busy = false;
  constructor(private readonly ports: BoundVoiceUnbindPorts) {}

  private plan(characterId?: string) {
    const context = this.ports.context();
    if (characterId !== undefined && characterId !== context.characterId) return null;
    return planUnbind(this.ports.settings(), this.ports.card(), context.modelPath);
  }
  offer(characterId?: string) {
    const plan = this.plan(characterId);
    return plan ? { after: plan.after, borrowed: plan.borrowed } : null;
  }
  undone(characterId?: string) {
    const taken = this.taken, context = this.ports.context(), settings = this.ports.settings();
    if (!taken || taken.characterId !== context.characterId || taken.shownModel !== context.modelPath) return null;
    if (characterId !== undefined && characterId !== context.characterId) return null;
    if (!restoreUnbound(settings.tts, taken)) return null; // she has another bound voice by now: nothing to take back
    return { after: characterTtsConfig(settings, this.ports.card(), context.modelPath).provider };
  }
  async remove(): Promise<void> {
    const plan = this.plan(), model = this.ports.context().modelPath;
    if (!plan || this.busy) return;
    await this.run(async () => { if (await this.ports.save(plan.tts)) this.taken = { ...plan.receipt, shownModel: model }; });
  }
  async undo(): Promise<void> {
    const tts = this.taken && restoreUnbound(this.ports.settings().tts, this.taken);
    if (!tts || this.busy) return;
    await this.run(async () => { if (await this.ports.save(tts)) this.taken = null; });
  }
  private async run(work: () => Promise<void>): Promise<void> {
    this.busy = true;
    try { await work(); } finally { this.busy = false; this.ports.changed(); }
  }
}
