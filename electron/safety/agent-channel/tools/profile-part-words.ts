// What 「画像和日记」 takes along when the user's own Claude deletes it (delete_memories, docs/claude/2026-12-26-read2-deleted.md): the names are the data map's own,
// of every row whose agentDelete is 'rides-profile' (electron/foundation/data-map-rows-memory.ts), so a row added later is in the dialog by itself.
import { DATA_MAP } from '../../../foundation/data-map';
import { registerUiMessages, sourceCopy, type CopyText } from '../../../../shared/foundation/ui-language';

const WITH = '画像和日记（连同{0}）';
registerUiMessages({ en: { [WITH]: 'the profile and diary (together with {0})' } });

/** 「画像和日记」 with everything that goes into the same bin entry named; the dialog gives its own language (`uiCopy`). */
export function profilePartWords(say: CopyText = sourceCopy): string {
  const named = (label: string) => { const word = say(label); return word === label ? word : word.charAt(0).toLowerCase() + word.slice(1); }; // inside a sentence
  return say(WITH, DATA_MAP.filter(row => row.agentDelete === 'rides-profile').map(row => named(row.label)).join(say('、')));
}
