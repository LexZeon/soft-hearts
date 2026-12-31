// 她的一天 (I-287 step 1, the page): (1) who may see the page while the master switch is off: only a run from the source tree that asked for it, never a packaged build;
// (2) the watch that tells an open control window her day changed: nothing while no window is in view, one send per real change, once a minute for the time bar.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import path from 'node:path';
import { HER_DAY_PAGE_ENV, herDayDevNote, herDayPageDev, herDayPageShown, herDayRunKnobs } from '../electron/memory/her-day/page-dev';
import { DEVELOPMENT_PROFILE_FOLDER, PROFILE_FOLDER } from '../electron/profile';
import { createPageWatch } from '../electron/memory/her-day/page-watch';
import { fullPage } from './fixtures/her-day-page-view';

const TEMP = path.join('C:', 'Temp', 'look-profile');

test('as shipped the master switch is off, and the page is not shown', () => {
  assert.equal(HER_DAY_KNOBS.live.writing, false);
  assert.equal(herDayPageShown(HER_DAY_KNOBS, herDayPageDev({}, false, TEMP)), false);
  assert.equal(herDayPageShown(HER_DAY_KNOBS, herDayPageDev({}, true, TEMP)), false);
});

test('a packaged build never reads the variable, whatever it says', () => {
  for (const value of ['1', 'show', 'live', 'LIVE', ' live ']) {
    const dev = herDayPageDev({ [HER_DAY_PAGE_ENV]: value }, true, TEMP);
    assert.equal(dev, 'off', value);
    assert.equal(herDayPageShown(HER_DAY_KNOBS, dev), false, value);
    assert.equal(herDayRunKnobs(HER_DAY_KNOBS, dev).live.writing, false, value);
  }
});

test('a run from the source tree: "1" or "show" only shows the page (nothing is recorded); "live" also turns the master switch on; anything else is nothing', () => {
  const show = herDayPageDev({ [HER_DAY_PAGE_ENV]: 'show' }, false, TEMP);
  assert.equal(show, 'show');
  assert.equal(herDayPageShown(HER_DAY_KNOBS, show), true);
  assert.equal(herDayRunKnobs(HER_DAY_KNOBS, show).live.writing, false, 'reading only');
  assert.equal(herDayPageDev({ [HER_DAY_PAGE_ENV]: '1' }, false, TEMP), 'show');
  const live = herDayPageDev({ [HER_DAY_PAGE_ENV]: 'live' }, false, TEMP);
  assert.equal(herDayRunKnobs(HER_DAY_KNOBS, live).live.writing, true);
  assert.equal(HER_DAY_KNOBS.live.writing, false, 'the shipped knobs are not changed');
  for (const value of ['', '0', 'yes', 'true', 'on']) assert.equal(herDayPageDev({ [HER_DAY_PAGE_ENV]: value }, false, TEMP), 'off', JSON.stringify(value));
});

function watchWith(state: { visible: boolean; id: string | null; view: ReturnType<typeof fullPage>; now: number; fail: boolean }) {
  const sent: unknown[] = [];
  const watch = createPageWatch({
    visible: () => state.visible, characterId: () => state.id, now: () => state.now,
    read: () => { if (state.fail) throw new Error('unreadable'); return state.view; }, send: view => { sent.push(view); },
  });
  return { watch, sent };
}

test('"live" is only for a temporary profile: on the stable or the development profile it is read as "show" (look, do not record), with a line for the developer log', () => {
  const env = { [HER_DAY_PAGE_ENV]: 'live' };
  for (const folder of [PROFILE_FOLDER, DEVELOPMENT_PROFILE_FOLDER, PROFILE_FOLDER.toUpperCase()]) {
    const dir = path.join('C:', 'Users', 'someone', 'AppData', 'Roaming', folder);
    const dev = herDayPageDev(env, false, dir);
    assert.equal(dev, 'show', folder);
    assert.equal(herDayRunKnobs(HER_DAY_KNOBS, dev).live.writing, false, 'nothing is recorded');
    assert.equal(herDayPageShown(HER_DAY_KNOBS, dev), true, 'the page can still be looked at');
    assert.match(herDayDevNote(env, false, dir) ?? '', /live/);
  }
  assert.equal(herDayPageDev(env, false, ''), 'show', 'an unknown folder counts as real');
  assert.equal(herDayPageDev(env, false, TEMP), 'live');
  assert.equal(herDayDevNote(env, false, TEMP), null, 'nothing was held back');
  assert.equal(herDayDevNote({ [HER_DAY_PAGE_ENV]: 'show' }, false, path.join('C:', 'x', PROFILE_FOLDER)), null);
  assert.equal(herDayPageDev({ [HER_DAY_PAGE_ENV]: 'show' }, false, path.join('C:', 'x', PROFILE_FOLDER)), 'show', 'show is the same everywhere');
});

test('the watch sends nothing while no window is in view, and sends again after it comes back', () => {
  const state = { visible: false, id: 'gene' as string | null, view: fullPage(), now: 1_000_000, fail: false };
  const { watch, sent } = watchWith(state);
  watch.tick(); assert.equal(sent.length, 0);
  state.visible = true; watch.tick(); assert.equal(sent.length, 1);
  watch.tick(); assert.equal(sent.length, 1, 'the same page is not sent twice');
  state.visible = false; watch.tick(); state.visible = true; watch.tick();
  assert.equal(sent.length, 2, 'a window that was away is told again');
});

test('the watch sends when something the page shows is different (an entry, her switch), not for a tick in the same minute', () => {
  const state = { visible: true, id: 'gene' as string | null, view: fullPage(), now: 5_000_000, fail: false };
  const { watch, sent } = watchWith(state);
  watch.tick();
  state.now += 20_000; watch.tick();
  assert.equal(sent.length, 1);
  const next = fullPage(); next.page!.days[0]!.entries.pop();
  state.view = next; watch.tick();
  assert.equal(sent.length, 2, 'an entry gone');
  const off = fullPage(); off.page!.switch = { on: false, since: null };
  state.view = off; watch.tick();
  assert.equal(sent.length, 3, 'her switch');
  state.now += 61_000; watch.tick();
  assert.equal(sent.length, 4, 'the time bar moves on once a minute');
});

test('a page that cannot be read, or no character, sends nothing and does not stop the clock', () => {
  const state = { visible: true, id: null as string | null, view: fullPage(), now: 1, fail: false };
  const { watch, sent } = watchWith(state);
  watch.tick(); assert.equal(sent.length, 0);
  state.id = 'gene'; state.fail = true;
  assert.doesNotThrow(() => watch.tick());
  assert.equal(sent.length, 0);
});

test('while the page is not shown, the minute does not matter: one send, then quiet', () => {
  const hidden = { shown: false, page: null, limits: { entry: 0, name: 0, note: 0 } };
  const state = { visible: true, id: 'gene' as string | null, view: hidden as never, now: 1, fail: false };
  const { watch, sent } = watchWith(state);
  watch.tick(); state.now += 10 * 60_000; watch.tick();
  assert.equal(sent.length, 1);
});
