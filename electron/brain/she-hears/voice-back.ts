// 2026-12-29: reading aloud came back. While it is off every turn says she has no sound (./in-force.ts SILENT); with it on nothing was said, so on
// the first turn after she went by her own earlier words (「那我用字念」). Said once per character, and only to one who was told she had none.
// Facts only (I-309). Held in memory: after a restart nothing is said. Record: docs/claude/2026-12-29-small-walk.md.
import { SILENT } from './in-force';

export interface VoiceBackTurn {
  characterId: string;
  /** Her early features hear settings (ChatSettingTurn.hears); without them nothing is said. */
  on: boolean;
  /** This turn's line of setting facts (ChatSettingTurn.fact). */
  fact: string | undefined;
  voice: { enabled: boolean; volume: number };
  /** The voice that really reads this character now (the month's limit counted). */
  speaksWith(): string;
}

const BACK = '朗读现在开着了，你说话有声音了';
const INSTRUMENT = '，是你自己的乐器声，不是念得出字的人声';

export class VoiceBack {
  /** Characters whose complete reply had the fact that she has no sound, and no word since that she has. */
  private readonly toldOff = new Set<string>();

  /** The line for this turn ('' none). `done`: her reply is complete, so what this turn said counts as told. */
  turn({ characterId, on, fact, voice, speaksWith }: VoiceBackTurn): { line: string; done(): void } {
    if (on && fact?.includes(SILENT)) return { line: '', done: () => { this.toldOff.add(characterId); } };
    // Volume 0 is no sound either: nothing is said until it can be heard.
    if (!on || !voice.enabled || voice.volume <= 0 || !this.toldOff.has(characterId)) return { line: '', done: () => {} };
    let used = '';
    try { used = speaksWith(); } catch { /* that there is sound is true with any voice */ }
    return { line: `${BACK}${used === 'instrument' ? INSTRUMENT : ''}。`, done: () => { this.toldOff.delete(characterId); } };
  }
}

/** The app's own: one for the run. */
export const voiceBack = new VoiceBack();
