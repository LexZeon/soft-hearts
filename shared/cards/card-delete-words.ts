// What the two questions before a character card is deleted (the character page, src/cards/CharacterPage.ts; the user's own Claude,
// electron/safety/agent-channel/tools/characters.ts) both have to say when her memories are not deleted with it: they stay on the disk under the card's id,
// and a card that is imported or made later always has a new id, so once this one is really gone nothing opens them (docs/claude/2026-12-26-read2-deleted.md).
import { registerUiMessages } from '../foundation/ui-language';

export const MEMORIES_AFTER_EXPIRY = '等这张卡到期真正删除以后，留下的这些就打不开了，再导入她的卡也接不上。';
registerUiMessages({ en: {
  [MEMORIES_AFTER_EXPIRY]: 'Once the card is really deleted, what stayed can no longer be opened, and importing her card again does not bring it back to her.',
} });
