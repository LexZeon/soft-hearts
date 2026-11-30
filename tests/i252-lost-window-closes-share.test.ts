// I-252 (decisions 2-20): the screen sharing's chosen window is gone (closed, or not listed). The screen share is turned off (the switch
// does not stay on), her one turn is told the share was closed by the app, and the picker's note and the line beside her say it as it is.
// Real MediaRuntime, WatchContinuity and ScreenSourceChoice with a fake capturer; no Electron.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { MediaRuntime } from '../electron/senses/media-runtime';
import { ScreenSourceChoice, WatchContinuity, handleSourceGone } from '../electron/senses';
import { lossFacts } from '../electron/senses/watch-continuity/facts';
import { clearWatchOffCause } from '../electron/senses/watch-off-notice';
import { SOURCE_TEXT, lostWindowToast } from '../shared/senses';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';

const OWNER = 'pet' as const; // no-pet-ok: the media owner id of the companion window
beforeEach(() => clearWatchOffCause());

const source = (id: string, name: string, display_id = '') => ({ id, name, display_id, appIcon: null,
  thumbnail: { isEmpty: () => false, getSize: () => ({ width: 320, height: 200 }), resize: () => null, toJPEG: () => Buffer.from('jpg') } });

function rig(dialogue = true) {
  const media = new MediaRuntime();
  const sources = [source('screen:1:0', 'Screen 1', '11'), source('window:42:0', 'Notes')];
  const capturer = { getSources: async (options: { types: string[] }) => sources.filter(s => options.types.includes(s.id.split(':')[0]!)) as never };
  const spoken: string[] = [], told: Array<{ choice: string | null; note?: string }> = [];
  const continuity = new WatchContinuity({ now: () => 1_000_000, characterId: () => 'gene', watching: () => media.state.screenSharing === true && dialogue,
    screenOpening: () => media.openings.screen, screenAllowed: () => media.state.screenSharing === true, userTurnInFlight: () => false, journal() {}, resume: async () => false });
  continuity.attachSpeaker(async facts => { spoken.push(facts); return 'said'; });
  continuity.began();
  const closed: boolean[] = [];
  const choice = new ScreenSourceChoice({ capturer, ownWindows: () => [], changed: view => told.push(view),
    gone: window => { const result = handleSourceGone({ window, continuity, share: { on: () => media.state.screenSharing === true, close: () => { media.update({ screenSharing: false }, OWNER); } } }); closed.push(result); return result; } });
  return { media, sources, choice, spoken, told, closed };
}
const SIZE = { width: 320, height: 200 };
async function chooseWindow(r: ReturnType<typeof rig>) { await r.choice.menu(); r.choice.choose('window:42:0'); }
const nextTick = () => new Promise<void>(resolve => setImmediate(resolve));

test('the shared window is gone while screen sharing is on: the share is turned off, her turn is told, the note says it', async () => {
  const r = rig();
  r.media.update({ screenSharing: true }, OWNER);
  await chooseWindow(r);
  r.sources.splice(1, 1); // the window closed
  assert.equal(await r.choice.source('11', SIZE), null, 'nothing is read');
  await nextTick();
  assert.equal(r.media.state.screenSharing, false, 'the screen share is really off, as if the user had switched it off');
  assert.deepEqual(r.closed, [true]);
  assert.equal(r.told.at(-1)?.note, SOURCE_TEXT.windowLostClosedNote);
  assert.equal(r.spoken.length, 1, 'she is told once');
  assert.match(r.spoken[0]!, /应用已经把屏幕共享关上了/u, 'and the fact says the app closed it');
  assert.doesNotMatch(r.spoken[0]!, /没有被他关/u, 'not the old words, which would be untrue now');
});

test('a window gone while screen sharing is off: nothing to turn off, the older note is kept (no claim that a share was closed)', async () => {
  const r = rig();
  await chooseWindow(r);
  r.sources.splice(1, 1);
  await r.choice.source('11', SIZE);
  assert.equal(r.media.state.screenSharing, false);
  assert.deepEqual(r.closed, [false]);
  assert.equal(r.told.at(-1)?.note, SOURCE_TEXT.windowLostNote);
});

test('a chosen screen that went away is not this: the read falls back to the default and the share stays on', async () => {
  const r = rig();
  r.sources.push(source('screen:2:0', 'Screen 2', '12'));
  r.media.update({ screenSharing: true }, OWNER);
  await r.choice.menu(); r.choice.choose('screen:2:0');
  r.sources.splice(2, 1);
  assert.equal((await r.choice.source('11', SIZE))?.id, 'screen:1:0');
  assert.equal(r.media.state.screenSharing, true);
  assert.deepEqual(r.closed, [false]);
});

test('it only ever turns screen sharing off, and leaves the microphone as it was', async () => {
  const r = rig();
  r.media.update({ screenSharing: true, voiceInput: true }, OWNER);
  await chooseWindow(r);
  r.sources.splice(1, 1);
  await r.choice.source('11', SIZE);
  assert.equal(r.media.state.screenSharing, false);
  assert.equal(r.media.state.voiceInput, true);
});

test('the facts word the closed share only for a gone window', () => {
  assert.match(lossFacts({ cause: 'source-gone', at: 1, lastedMs: 0, shareClosed: true }), /应用已经把屏幕共享关上了/u);
  assert.match(lossFacts({ cause: 'source-gone', at: 1, lastedMs: 0 }), /窗口或屏幕不在了/u);
  assert.doesNotMatch(lossFacts({ cause: 'capture-lost', at: 1, lastedMs: 0, shareClosed: true }), /关上了/u);
});

test('the line beside her appears once per change of the note, and only for the closed-share note', () => {
  const note = SOURCE_TEXT.windowLostClosedNote;
  assert.equal(lostWindowToast({ choice: 'window:42:0', note }, ''), note);
  assert.equal(lostWindowToast({ choice: 'window:42:0', note }, note), '', 'the same note again is not said twice');
  assert.equal(lostWindowToast({ choice: null }, note), '');
  assert.equal(lostWindowToast({ choice: 'window:42:0', note: SOURCE_TEXT.windowLostNote }, ''), '', 'the older note stays in the picker only');
});

test('the line has an English text', () => {
  assert.match(ENGLISH_UI_COPY[SOURCE_TEXT.windowLostClosedNote] ?? '', /^The window you were sharing is gone, so screen sharing was turned off/);
});
