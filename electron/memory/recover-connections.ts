// Only the host can supply connection identities. A journal key or profile filename alone identifies neither party.
import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

interface Owner { characterId: string; providerScope: string }

/** Entries with their own complete identities in an old, set-aside index. Never use a partial row or copy old chat boundaries. */
function previous(text: string): Owner[] {
  let value;
  try { value = JSON.parse(text); }
  catch {
    // The writer serializes one object with scopes last. A power cut can leave a prefix of complete rows.
    const end = text.lastIndexOf('},');
    if (end < 0) return [];
    try { value = JSON.parse(text.slice(0, end + 1) + ']}'); } catch { return []; }
  }
  return value?.version === 1 && Array.isArray(value.scopes) ? value.scopes.slice(0, 100_000) : [];
}

async function profileKeys(directory: string): Promise<string[]> {
  const folder = path.join(directory, 'user-profiles');
  const info = await lstat(folder).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!info) return [];
  if (!info.isDirectory()) throw new Error('Unreadable profile folder');
  const keys: string[] = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    // Only an unmatched profile will need to be opened.
    if (!/^profile-.*\.json$/iu.test(entry.name)) continue;
    const match = /^profile-([0-9a-f]{64})\.json$/u.exec(entry.name);
    if (!entry.isFile() || !match) throw new Error('Unrecognized profile');
    keys.push(match[1]);
  }
  return keys;
}

export async function recoverConnections(directory: string, index: string, owners: ReadonlyMap<string, Owner>,
  records: Iterable<{ scopeKey: string }>, characterId: string, listed: readonly string[], keyOf: (scope: Owner) => string) {
  const learned = new Map<string, Owner>();
  const backups: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.startsWith(index + '.unreadable-')) continue;
    backups.push(entry.name);
  }
  // Old unindexed conversations are normal. Only a set-aside index is evidence of lost ownership.
  if (!backups.length) return learned;
  const missing = new Set(await profileKeys(directory));
  const chats = new Set<string>();
  for (const record of records) { missing.add(record.scopeKey); chats.add(record.scopeKey); }
  for (const key of owners.keys()) missing.delete(key);
  function match(row: Owner) {
    try {
      const owner = { characterId: row.characterId, providerScope: row.providerScope };
      const key = keyOf(owner);
      if (missing.delete(key)) learned.set(key, owner);
    } catch { /* Not a complete, valid identity; no key was removed. */ }
  }
  for (const providerScope of listed) match({ characterId, providerScope });
  for (const name of backups) {
    if (!missing.size) break;
    const rows = previous(await readFile(path.join(directory, name), 'utf8'));
    for (const row of rows) match(row);
  }
  for (const key of missing) {
    if (chats.has(key)) continue;
    const { switchOnlyProfile } = await import('./user-profile');
    const file = path.join(directory, 'user-profiles', 'profile-' + key + '.json');
    if (await switchOnlyProfile(file, key)) missing.delete(key);
  }
  if (missing.size) throw new Error('Incomplete connection index');
  return learned;
}
