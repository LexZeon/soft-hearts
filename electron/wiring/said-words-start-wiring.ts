// I-309 状态原话, started once with her conversation (brain-wiring.ts startCompanion). What it reads from the rest of the app: the chat archive, 「允许记录」, the
// language of her card, whether the user is there; where it reports: the experience journal (closed words and counts). When something she kept is taken away
// (the user crossed it out, its chat was deleted), a line of her own she is still thinking of or holds ready is dropped: it was made from words that are no
// longer kept. The lines that do not go through the one gate (her turn after a lost screen share, someone else's line on the stage) compare `saidRevision`
// themselves. No module-level side effects.
import path from 'node:path';
import { cardLanguageOf } from '../../shared/cards';
import type { SaidJournalRow } from '../../shared/initiative';
import type { SaidWordsHost } from '../initiative/said-words/host';
import { proactiveSpeechGate, specialDay } from './initiative-wiring';
import { userProfiles } from './memory-wiring';
import { voiceSpeakerFor } from '../senses';
import { faceCheck, userActivity } from './senses-wiring';
import { dropOwnLine, wireSaidWords, type SaidWordsNeeds } from './said-words-wiring';

export interface SaidWordsStart {
  readonly directory: string;
  readonly companion: { readonly memory: SaidWordsNeeds['memory']; currentScope(): { readonly characterId: string } };
  readonly characterCards: { getCard(id: string): Parameters<typeof cardLanguageOf>[0] };
  journal(row: SaidJournalRow): void;
}

export function startSaidWords(o: SaidWordsStart): SaidWordsHost {
  return wireSaidWords({
    file: () => path.join(o.directory, 'said-words.json'), memory: o.companion.memory, recording: () => !!userProfiles?.view().enabled, saidWhileOff: (at, until) => userProfiles?.saidWhileOff(at, until) ?? false,
    english: id => cardLanguageOf(o.characterCards.getCard(id)) === 'en',
    away: () => { const now = userActivity?.presence().presence; return now === undefined || now === 'unknown' ? null : now === 'away'; },
    visitor: () => !!voiceSpeakerFor(faceCheck),
    current: () => o.companion.currentScope().characterId,
    taken: id => { if (o.companion.currentScope().characterId === id) dropOwnLine(proactiveSpeechGate, specialDay); },
    journal: row => { o.journal(row); },
  });
}
