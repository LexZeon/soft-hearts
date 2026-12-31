// The privacy page says quitting deletes the screenshots of watching together. Windows shutting down, restarting or signing the user out is a quit
// too, and there the event loop never turns again (electron/foundation/at-once.ts): the deletion has to be done inside the call, or they lie
// on the disk until the app is next opened. Made-up frames in a throw-away folder; the disk is looked at with no turn of the loop in between.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { lastWrites } from '../electron/foundation/at-once';
import { apart } from '../electron/foundation/quit-wait/apart';
import { SCREENSHOT_FOLDER } from '../electron/senses/watch-notes/screenshots';
import { WatchTogether } from '../electron/senses/watch-notes/wiring';
import { evaluate } from './helpers/chat-world';
import { wiringFunction } from './helpers/wiring-source';

const AT = 1_800_000_000_000, FRAME = 'data:image/jpeg;base64,AAAA';
/** Every file under `folder`, links not followed. */
const files = (folder: string): string[] => { try { return readdirSync(folder, { withFileTypes: true }).flatMap(item => item.isDirectory() ? files(path.join(folder, item.name)) : item.isFile() ? [item.name] : []).sort(); } catch { return []; } };

test('Windows ends the session while they watch together: every screenshot is gone before the listeners return; files and links that are not its own stay', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'soft-session-end-screens-')), elsewhere = path.join(directory, 'elsewhere');
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  const watch = new WatchTogether({ directory, characterId: () => 'gene', conditions: () => ({ watch: true, screen: true }), readListenNote: () => null, now: () => AT,
    capture: async () => null, prepare: picture => ({ thumb: new Uint8Array(576), picture }) });
  const top = path.join(directory, SCREENSHOT_FOLDER);
  assert.ok(await watch.screenshots.put('gene', 'one', FRAME, AT) && await watch.screenshots.put('gene', 'two', FRAME, AT + 1) && await watch.screenshots.put('another', 'three', FRAME, AT));
  const own = readdirSync(top)[0];
  await writeFile(path.join(top, own, 'mine.txt'), 'not a screenshot');
  await mkdir(elsewhere);
  await writeFile(path.join(elsewhere, `${AT}_far.frame`), FRAME);
  await symlink(elsewhere, path.join(top, 'linked'), 'junction');
  assert.equal(files(top).filter(name => name.endsWith('.frame')).length, 3, 'three lie there');

  const left = await new Promise<string[]>((resolve, reject) => {
    setImmediate(() => {
      lastWrites.begin();
      void watch.dispose();
      queueMicrotask(() => process.nextTick(() => { try { resolve(files(top)); } catch (error) { reject(error as Error); } }));
    });
  });
  assert.deepEqual(left, ['mine.txt']);
  assert.deepEqual(files(elsewhere), [`${AT}_far.frame`], 'what a link leads to is not touched');
});

test('the deletion does not stand behind a wait for the disk: the other saves of that step never come back, and it was already asked', async () => {
  const asked: string[] = [], never = new Promise<void>(() => {});
  const stop = evaluate<() => Promise<void>>(`${wiringFunction('stopWatching')}\nreturn stopWatching;`, {
    userActivity: { flush: () => { asked.push('activity'); return never; } }, listenTogether: { dispose: () => { asked.push('listening'); return never; } },
    feeding: { store: { flush: () => { asked.push('feeding'); return never; } } }, faceCheck: { host: { flush: () => { asked.push('face'); return never; } } }, watchTogether: { dispose: async () => { asked.push('watching'); } }, apart,
  });
  void stop();
  assert.ok(asked.includes('watching'), asked.join());
});
