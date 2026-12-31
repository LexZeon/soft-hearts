// After the user deletes chat memory (one chat, or a character's whole chat memory), what she wrote herself from many chats is not touched: her
// look-backs, her diary and her note may still mention the deleted chat (owner nothing of hers is deleted or marked;
// the user is told once, in one plain sentence, where to look). This answers the only question that sentence needs: is there anything of hers to
// look at for this character? Read only: it opens the stores' own files and writes nothing. No Electron import: tests drive it with real files.
import path from 'node:path';
import { PROFILE_FOLDER_NAME, readJson, readSourceProfile } from './archive/readers';
import { userProfileScopeId } from './user-profile';

export interface HerWritingPorts {
  profileDirectory: string;
  /** Every connection her memories may sit under (the data map's: the current one, the usual model names, the ones the chat archive learned). */
  providerScopes(characterId: string): readonly string[];
  /** 「允许记录」 now: off, her note is not looked at (its page does not say whether there is one). */
  recording(): boolean;
}

/** One scope's look-back file (`review-<scopeId>.json`) holds at least one look-back; a file that does not read counts as none. */
async function hasReview(directory: string, scopeId: string): Promise<boolean> {
  try {
    const items = ((await readJson(path.join(directory, PROFILE_FOLDER_NAME, `review-${scopeId}.json`))) as { data?: { items?: unknown } } | null)?.data?.items;
    return Array.isArray(items) && items.length > 0;
  } catch { return false; }
}

/** Her note (`her-note-<scopeId>.json`) holds at least one version. */
async function hasHerNote(directory: string, scopeId: string): Promise<boolean> {
  try {
    const versions = ((await readJson(path.join(directory, PROFILE_FOLDER_NAME, `her-note-${scopeId}.json`))) as { versions?: unknown } | null)?.versions;
    return Array.isArray(versions) && versions.length > 0;
  } catch { return false; }
}

/** Whether this character has a look-back, a diary day or (while 「允许记录」 is on) a note of hers under any of her connections. False when nothing can be read. */
export async function herWritingExists(ports: HerWritingPorts, characterId: string): Promise<boolean> {
  for (const providerScope of new Set(ports.providerScopes(characterId))) {
    const scopeId = userProfileScopeId({ characterId, providerScope });
    if (await hasReview(ports.profileDirectory, scopeId) || (ports.recording() && await hasHerNote(ports.profileDirectory, scopeId))) return true;
    if ((await readSourceProfile(ports.profileDirectory, characterId, providerScope))?.diary.length) return true;
  }
  return false;
}
