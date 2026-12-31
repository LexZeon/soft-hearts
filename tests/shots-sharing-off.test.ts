// 「关掉屏幕共享就马上删截图」 (the user, 2026-12-25; docs/claude/2026-12-25-shots-option.md). Not ticked (the default): screenshots of
// watching together keep their half hour. Ticked: every one is deleted at once, by whatever
// road sharing went off, and at a 「别看」. Made-up frames in throw-away folders; no window, no model, no real profile.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, rmSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { settingDetail } from '../electron/safety/agent-channel/tools/setting-values';
import { agentSetting, settingAlwaysDialog, settingValueNeedsConsent } from '../shared/safety/agent-channel';
import { LookTurns } from '../electron/senses/look-turns';
import { MediaRuntime } from '../electron/senses/media-runtime';
import { characterKey } from '../electron/memory';
import { ScreenshotCache, SCREENSHOT_FOLDER } from '../electron/senses/watch-notes/screenshots';
import { WatchTogether } from '../electron/senses/watch-notes/wiring';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';
import { until } from './helpers/until';

const AT = 1_800_000_000_000, FRAME = 'data:image/jpeg;base64,AAAA';
async function folder(t: TestContext): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-shots-off-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }).catch(() => {})); // a file still in use must not keep what the caller closes after this from being closed
  return directory;
}
const isLink = (file: string) => lstat(file).then(found => found.isSymbolicLink(), () => false);
/** Every frame (or half-written one) on the disk, read with no turn of the loop. */
const frames = (directory: string): string[] => { try { return readdirSync(directory, { withFileTypes: true }).flatMap(item => item.isDirectory() ? frames(path.join(directory, item.name)) : item.name.includes('.frame') ? [item.name] : []).sort(); } catch { return []; } };
const watching = (directory: string, atOnce: () => boolean = () => true) => new WatchTogether({ directory, characterId: () => 'gene', conditions: () => ({ watch: true, screen: true }), readListenNote: () => null, now: () => AT,
  deleteShotsAtOnce: atOnce,
  capture: async () => null, prepare: picture => ({ thumb: new Uint8Array(576), picture }) });
const two = async (cache: ScreenshotCache) => { assert.ok(await cache.put('gene', 'one', FRAME, AT) && await cache.put('mumi', 'two', FRAME, AT + 1)); };

test('ticked: every road that turns screen sharing off deletes every character’s screenshots within the change itself; other changes delete nothing', async t => {
  const directory = await folder(t), watch = watching(directory);
  const media = new MediaRuntime(now => watch.screenSharing(now.screenSharing));
  const roads: [string, () => unknown][] = [
    ['the switch', () => media.update({ screenSharing: false }, 'controls')],
    ['the companion window went', () => media.dropOwner('pet')], // no-pet-ok: the media owner id of the companion window
    ['reset', () => media.reset()],
  ];
  for (const [road, off] of roads) {
    media.update({ screenSharing: true }, 'controls');
    await two(watch.screenshots);
    media.update({ voiceInput: true }, 'controls'); media.dropOwner('controls');
    assert.equal(frames(directory).length, 2, `${road}: still shared, nothing goes`);
    off();
    assert.deepEqual(frames(directory), [], road);
  }
});

test('one still being written when sharing goes off does not stay, also when sharing is back on before it lands; a new one does', async t => {
  for (const backBefore of [false, true]) {
    const directory = await folder(t); let release = () => {};
    const gate = new Promise<void>(resolve => { release = resolve; });
    let slow = true;
    const cache = new ScreenshotCache(directory, () => AT, undefined, async (file, data) => { if (slow) { slow = false; await gate; await mkdir(path.dirname(file), { recursive: true }); } await atomicWriteFile(file, data); });
    const late = cache.put('gene', 'late', FRAME, AT);
    await until(() => !slow);
    cache.deleteAll();
    if (backBefore) assert.equal(await cache.put('gene', 'new', FRAME, AT + 1), true);
    release();
    assert.equal(await late, false);
    assert.deepEqual(frames(directory), backBefore ? [`${AT + 1}_new.frame`] : []);
  }
});

test('quitting waits for the one still being written, and it goes with the rest', async t => {
  const directory = await folder(t); let release = () => {}, begun = false;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const cache = new ScreenshotCache(directory, () => AT, undefined, async (file, data) => { begun = true; await gate; await mkdir(path.dirname(file), { recursive: true }); await atomicWriteFile(file, data); });
  const late = cache.put('gene', 'late', FRAME, AT);
  await until(() => begun);
  const closed = cache.close();
  await new Promise(resolve => setTimeout(resolve, 100)); // a quit that does not wait has finished deleting by now
  release();
  await closed; await late;
  assert.deepEqual(frames(directory), []);
});

test('a write that fails because its folder went with the rest is not an error; any other failed write still is', async t => {
  const directory = await folder(t);
  let during = () => {};
  const cache: ScreenshotCache = new ScreenshotCache(directory, () => AT, undefined, async () => { during(); throw new Error('no such folder'); });
  during = () => { cache.deleteAll(); };
  assert.equal(await cache.put('gene', 'a', FRAME, AT), false);
  during = () => {};
  await assert.rejects(cache.put('gene', 'b', FRAME, AT));
});

test('one another program holds is asked again until it goes, and what is kept after sharing came back stays', async t => {
  const directory = await folder(t); let held = true, asked = 0;
  const cache = new ScreenshotCache(directory, () => AT, undefined, atomicWriteFile,
    file => { if (held && file.endsWith(`${AT}_one.frame`)) { asked++; throw Object.assign(new Error('busy'), { code: 'EBUSY' }); } rmSync(file); });
  await two(cache);
  assert.equal(cache.deleteAll(), 1);
  assert.deepEqual(frames(directory), [`${AT}_one.frame`]);
  assert.equal(await cache.put('gene', 'new', FRAME, AT + 2), true);
  await until(() => asked >= 3); // the call, the retry at once, and one later
  held = false;
  await until(() => frames(directory).length === 1);
  assert.deepEqual(frames(directory), [`${AT + 2}_new.frame`]);
  await cache.close();
});

test('held through to the quit: the quit takes it', async t => {
  const directory = await folder(t);
  const cache = new ScreenshotCache(directory, () => AT, undefined, atomicWriteFile, () => { throw Object.assign(new Error('busy'), { code: 'EPERM' }); });
  await two(cache);
  cache.deleteAll();
  assert.equal(frames(directory).length, 2);
  await cache.close();
  assert.deepEqual(frames(directory), []);
});

test('a run begins with sharing off: whatever lies there when watching together starts is deleted', async t => {
  const directory = await folder(t), watch = watching(directory);
  await two(watch.screenshots);
  watch.start();
  assert.deepEqual(frames(directory), []);
  await watch.dispose();
});

test('a screenshot folder that is a link stays a link, and nothing behind it is touched', async t => {
  const directory = await folder(t), elsewhere = await folder(t), mine = path.join(elsewhere, characterKey('gene'));
  await mkdir(mine); await writeFile(path.join(mine, `${AT}_theirs.frame`), 'not ours');
  await symlink(elsewhere, path.join(directory, SCREENSHOT_FOLDER), 'junction');
  new ScreenshotCache(directory, () => AT).deleteAll();
  assert.deepEqual(await readdir(mine), [`${AT}_theirs.frame`]);
  assert.ok(await isLink(path.join(directory, SCREENSHOT_FOLDER)));
  const empty = await folder(t);
  await symlink(await folder(t), path.join(empty, SCREENSHOT_FOLDER), 'junction');
  new ScreenshotCache(empty, () => AT).deleteAll();
  assert.ok(await isLink(path.join(empty, SCREENSHOT_FOLDER)), 'also an empty one');
});

test('not ticked: sharing off and 「别看」 leave them for their half hour; time and the quit still take them', async t => {
  const directory = await folder(t); let now = AT;
  const watch = new WatchTogether({ directory, characterId: () => 'gene', conditions: () => ({ watch: false, screen: false }), readListenNote: () => null, now: () => now,
    capture: async () => null, prepare: picture => ({ thumb: new Uint8Array(576), picture }) });
  const media = new MediaRuntime(state => watch.screenSharing(state.screenSharing));
  media.update({ screenSharing: true }, 'controls');
  await two(watch.screenshots);
  media.update({ screenSharing: false }, 'controls');
  watch.saidNoLook();
  assert.equal(frames(directory).length, 2);
  media.update({ screenSharing: true }, 'controls');
  assert.deepEqual(frames(directory), [`${AT}_one.frame`, `${AT + 1}_two.frame`]);
  media.update({ screenSharing: false }, 'controls');
  now = AT + 31 * 60_000;
  assert.equal(await watch.screenshots.sweep(), 2, 'the half hour is as it was');
  now = AT;
  await two(watch.screenshots);
  await watch.dispose();
  assert.deepEqual(frames(directory), []);
});

test('ticked while sharing is already off: what is still there goes by the next second; ticking while sharing is on deletes nothing', async t => {
  for (const sharing of [false, true]) {
    const directory = await folder(t); let ticked = false;
    const watch = watching(directory, () => ticked), media = new MediaRuntime(state => watch.screenSharing(state.screenSharing));
    t.after(() => watch.dispose());
    watch.start();
    media.update({ screenSharing: true }, 'controls');
    await two(watch.screenshots);
    media.update({ screenSharing: sharing }, 'controls');
    ticked = true;
    if (!sharing) await until(() => frames(directory).length === 0);
    else { await new Promise(resolve => setTimeout(resolve, 1_300)); assert.equal(frames(directory).length, 2); } // pause-ok: to see that nothing is deleted
  }
});

test('ticked: a message that says 「别看」 deletes them at once, also while sharing stays on; other words do not', async t => {
  const directory = await folder(t), watch = watching(directory), turns = new LookTurns(() => AT, undefined, { holds: false });
  turns.onNo = () => watch.saidNoLook();
  const state = { screen: true, camera: false, scope: 's' };
  await two(watch.screenshots);
  for (const text of ['你看看这个', '今天天气不错']) turns.decide({ text }, state);
  assert.equal(frames(directory).length, 2);
  turns.decide({ text: '别看我屏幕' }, state);
  assert.deepEqual(frames(directory), []);
});

test('turning it on through the user’s own assistant deletes, so it takes their words and the dialog; turning it off does not', () => {
  const spec = agentSetting('delete_shots_on_share_off')!;
  assert.deepEqual([settingValueNeedsConsent(spec, true), settingValueNeedsConsent(spec, false), settingAlwaysDialog(spec)], [true, false, true]);
  assert.match(settingDetail('delete_shots_on_share_off', true) ?? '', /找不回来.*当场删/u);
});

test('in the whole app: not ticked, the switch and a gone window leave them; ticked (saved by the page), neither leaves any, and 「别看」 does not either', { timeout: standInTimeout() }, async () => {
  const gone = { kept: 2, left: 0 }, stay = { kept: 2, left: 2 };
  assert.deepEqual(await runScenario('share-off-shots.ts', 'SHOTS-REPORT'), {
    plain: { switch: stay, windowGone: stay, noLook: stay }, ticked: { switch: gone, windowGone: gone, noLook: gone },
  });
});
