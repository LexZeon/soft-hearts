// 寄放她这 (docs/claude/2026-12-25-night-left-with-her.md; 早开登记 'left-with-her', default off), wired: what the host (electron/initiative/left-with-her/)
// reads from the rest of the app. initiative-handlers-wiring.ts starts it once, after her folder is made: the page rides her folder's view and its restore call.
// The turn's facts and the recycle bin ask left-with-her-handle-wiring.ts. While the switch is off every answer is "nothing" and the file is not read or
// written, but for two things: a reply begun while it was on that finishes (that she knows of a letter, or read it; no words), and the user finding a letter in the recycle bin. No module-level side effects.
import path from 'node:path';
import { cardLanguageOf } from '../../shared/cards';
import { leftWithHerOn } from '../../shared/initiative/left-with-her';
import type { CompanionService } from '../brain';
import { leftDanger } from '../initiative/left-with-her/danger';
import { LeftWithHerHost } from '../initiative/left-with-her/host';
import { LeftWithHerStore } from '../initiative/left-with-her/store';
import type { SettingsStore } from '../settings';
import { stageIds } from './brain-stage-chat-wiring';
import { bindEarly } from './early-features-wiring';
import { herFolder } from './initiative-together-wiring';
import { setLeftWithHer } from './left-with-her-handle-wiring';
import { recycleSingle, recycleStores, takeLeftLetter } from './memory-wiring';
import type { SafetyProvides } from './safety-wiring';

export interface LeftWithHerNeeds {
  readonly store: SettingsStore | undefined;
  readonly companion: CompanionService | undefined;
  readonly characterCards: { getCard(id: string): Parameters<typeof cardLanguageOf>[0] };
  readonly safety: SafetyProvides['crisisCard'];
}

export function wireLeftWithHer(needs: LeftWithHerNeeds): void {
  const store = new LeftWithHerStore(() => needs.store?.directory ? path.join(needs.store.directory, 'left-with-her.json') : null, { returned: () => { herFolder.refresh(); } });
  const letters = new LeftWithHerHost(store, {
    on: leftWithHerOn,
    characterId: () => needs.companion?.mood.get().characterId || null,
    english: id => cardLanguageOf(needs.characterCards.getCard(id)) === 'en',
    alone: () => stageIds().length < 2,
    danger: leftDanger((id, text) => { needs.safety.sealed(id, text); }, (id, text) => { needs.safety.chat.read(id, text); }),
    bin: (characterId, id, remove) => recycleSingle(() => takeLeftLetter(recycleStores(), characterId, id), remove),
  });
  setLeftWithHer(letters, () => leftWithHerOn() ? herFolder.refresh() : undefined);
  herFolder.attachLeftWithHer(letters);
  bindEarly('left-with-her', { read: leftWithHerOn, write: () => { letters.switched(); herFolder.refresh(); return Promise.resolve(); } });
}
