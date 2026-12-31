// DeepSeek review c638 items 8 and 19: a copy kept beside a file (before an update, or because it could not be read) is a file of the profile too, and the
// data map has to name it: what it holds, whether deleting reaches it, whether it goes along to the stable build. The scan of tests/data-map.test.ts sees
// whole names only; these names are put together, so they are listed here, and a new place that makes one is red until it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { DATA_MAP } from '../electron/foundation/data-map';

const ROOT = path.resolve(import.meta.dirname, '..');
/** Each source that makes such a name: an example of what it makes, and the row it belongs to. */
const MADE: Readonly<Record<string, readonly (readonly [name: string, row: string])[]>> = {
  'electron/cards/character-card-update.ts': [['characters.before-update-2026-12-24T01-02-03Z.json', 'card-backups'], ['character-response-settings.before-update-2026-12-24T01-02-03Z-2.json', 'card-backups']],
  'electron/settings/unreadable-settings.ts': [['settings.json.unreadable-20261224-010203-004', 'settings']],
  'electron/memory/memory-notes/store.ts': [['memory-notes.json.unreadable-1', 'set-aside-memory']],
  'electron/memory/memory.ts': [['memory-scopes.json.unreadable-1', 'set-aside-memory']],
  'electron/senses/listen-together/store.ts': [['listen-together.json.unreadable-1', 'set-aside-memory']],
  'electron/initiative/said-words/store.ts': [['said-words.json.unreadable-1', 'said-words']],
  'electron/stage/model-capability-store.ts': [['model-capabilities.unreadable-1.json', 'model-data']],
  'electron/unbound/place-store.ts': [['unbound-place.json.unreadable-1', 'unbound-place'], ['unbound-default-place.json.unreadable-1', 'unbound-default-place']],
  'electron/voice/fish-usage-record.ts': [['drama3-usage.json.unreadable-1', 'app-settings']],
  'electron/foundation/leftover-temps.ts': [['memories.jsonl.cut-off-1', 'cut-off-copies'], ['user-profiles/profile-a1.json.cut-off-1', 'cut-off-copies']],
  // The helper of the small files beside her memory: one name per store that makes one, checked below too.
  'electron/foundation/unreadable-file.ts': [['memory-keywords/a1.json.unreadable-1', 'memory-keywords'], ['special-day.json.unreadable-1', 'special-day'], ['left-with-her.json.unreadable-1', 'left-with-her'], ['user-profiles/upcoming-marks.json.unreadable-1', 'upcoming-marks'],
    ['her-keepsakes.json.unreadable-1', 'set-aside-memory'], ['her-own-time.json.unreadable-1', 'set-aside-memory'], ['her-folder.json.unreadable-1', 'set-aside-memory'], ['her-own-folders.json.unreadable-1', 'set-aside-memory'],
    ['song-memory-a1.json.unreadable-1', 'song-memory'], ['watch-notes/a1.json.unreadable-1', 'watch-notes'], ['assistant/history.json.unreadable-1', 'assistant'],
    ['user-profiles/recording-clears.json.unreadable-1', 'recording-choice'], ['user-profiles/recording-gaps.json.unreadable-1', 'recording-gaps']],
  // The one helper of the small settings files (electron/foundation/unreadable-sidecar.ts): one name per store that makes one, checked below.
  'electron/foundation/unreadable-sidecar.ts': [...['ui-language-settings.json', 'physics-settings.json', 'deform-settings.json', 'music-settings.json', 'single-emoji-settings.json', 'channel-gates.json', 'unbound-entry.json']
    .map(name => [`${name}.unreadable-2026-12-24T01-02-03-004Z`, 'app-settings'] as const), ['physics-tuning.json.unreadable-2026-12-24T01-02-03-004Z', 'model-data'],
    ['unbound-camera.json.unreadable-2026-12-24T01-02-03-004Z', 'unbound-camera'], ['assistant/prefs.json.unreadable-2026-12-24T01-02-03-004Z', 'assistant'], ['assistant/history.json.unreadable-2026-12-24T01-02-03-004Z', 'assistant'],
    ['user-activity.json.unreadable-2026-12-24T01-02-03-004Z', 'user-activity'], ['feed-recognition.json.unreadable-2026-12-24T01-02-03-004Z', 'feeding'],
    ['rps.json.unreadable-2026-12-24T01-02-03-004Z', 'rps'],
    ['mood-state.json.unreadable-2026-12-24T01-02-03-004Z', 'mood-state'], ['fatigue-state.json.unreadable-2026-12-24T01-02-03-004Z', 'fatigue']],
};
/** The stores that use that helper: a new one is red here until its file's name is in the list above. */
const SIDECAR_USERS = ['electron/initiative/rps/store.ts', 'electron/mood/fatigue-host.ts', 'electron/mood/mood-file.ts', 'electron/safety/assistant/store.ts', 'electron/senses/feed-recognition/store.ts', 'electron/senses/music-settings.ts', 'electron/senses/user-activity.ts', 'electron/settings/ui-language.ts', 'electron/stage/deform-settings-store.ts', 'electron/stage/model-physics-settings.ts',
  'electron/stage/physics-tuning-store.ts', 'electron/stage/single-emoji-settings.ts', 'electron/unbound/camera-view/store.ts', 'electron/unbound/entry-store.ts', 'electron/wiring/channel-gates-store-wiring.ts'];
const FILE_USERS = ['electron/initiative/her-folder/host.ts', 'electron/initiative/her-folder/keepsake.ts', 'electron/initiative/her-folder/own.ts', 'electron/initiative/left-with-her/store.ts', 'electron/initiative/own-time/host.ts',
  'electron/memory/memory-keywords/store.ts', 'electron/memory/recording-clears.ts', 'electron/memory/recording-gaps.ts', 'electron/memory/special-day/host.ts', 'electron/memory/upcoming/marks.ts', 'electron/safety/assistant/store.ts',
  'electron/senses/song-memory.ts', 'electron/senses/watch-notes/store.ts'];
const MAKES = /\.(?:unreadable|before-update|damaged|corrupt|cut-off)-\$\{|\basideName\(/; // asideName (unreadable-file.ts) puts the name together for its callers
async function sources(folder: string): Promise<string[]> {
  return (await Promise.all((await readdir(folder, { withFileTypes: true })).map(item => item.isDirectory() ? sources(path.join(folder, item.name)) : item.name.endsWith('.ts') ? [path.join(folder, item.name)] : []))).flat();
}
const escape = (text: string) => text.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
const covers = (pattern: string, name: string) => new RegExp(`^${pattern.split('**').map(part => part.split('*').map(escape).join('[^/]*')).join('.*')}$`).test(name);

test('every place that keeps a copy beside a file is listed here', async () => {
  const found: string[] = [];
  for (const file of await sources(path.join(ROOT, 'electron'))) if (MAKES.test(await readFile(file, 'utf8'))) found.push(path.relative(ROOT, file).replace(/\\/g, '/'));
  assert.deepEqual(found.sort(), Object.keys(MADE).sort());
});

test('every small settings file that keeps such a copy has its name listed', async () => {
  const users: string[] = [];
  for (const file of await sources(path.join(ROOT, 'electron'))) if (/new UnreadableSidecar\(/.test(await readFile(file, 'utf8'))) users.push(path.relative(ROOT, file).replace(/\\/g, '/'));
  assert.deepEqual(users.sort(), SIDECAR_USERS);
  assert.equal(MADE['electron/foundation/unreadable-sidecar.ts']!.length, SIDECAR_USERS.length + 1); // the assistant's store keeps two files
});

test('every small memory file that keeps such a copy has its name listed', async () => {
  const users: string[] = [];
  for (const file of await sources(path.join(ROOT, 'electron'))) if (!file.endsWith('unreadable-file.ts') && /\b(?:setUnreadableAside|readKept)\(/.test(await readFile(file, 'utf8'))) users.push(path.relative(ROOT, file).replace(/\\/g, '/'));
  assert.deepEqual(users.sort(), FILE_USERS);
  assert.equal(MADE['electron/foundation/unreadable-file.ts']!.length, FILE_USERS.length);
});

test('each such copy is in the data map, in the row that says what happens to it', () => {
  for (const [name, row] of Object.values(MADE).flat()) assert.deepEqual(DATA_MAP.filter(item => item.paths.some(pattern => covers(pattern, name))).map(item => item.id), [row], name);
});

test('a settings.json set aside may hold keys encrypted for this profile: it is never carried, like settings.json itself', () => {
  const row = DATA_MAP.find(item => item.paths.some(pattern => covers(pattern, 'settings.json.unreadable-1')));
  assert.equal(row?.carry, 'bound');
});
