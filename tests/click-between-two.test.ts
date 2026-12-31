// Two on stage, clicked quickly one after the other: the box belongs to the one clicked last (C-763/T-2023, electron/unbound/company/last-clicked.ts).
// The real page side (each one's own click reporter) and the real stage; only Electron's windows are fake.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ClickReporter } from '../src/unbound/click-reporter';
import { UNBOUND_REQUESTS } from '../shared/unbound/scene';
import { stageWorld } from './helpers/stage-world';

async function two() {
  const w = stageWorld();
  const main = await w.enter(), a = await w.bringOut('vrm-a');
  let at = 10_000;
  const jobs: Promise<unknown>[] = [];
  const page = (win: typeof main) => new ClickReporter({ nearest: () => ({ bone: undefined, distance: -5 }), names: () => [], head: () => ({ x: 600, y: 300, r: 60 }), eligible: () => true,
    send: report => { jobs.push(w.call(UNBOUND_REQUESTS.touch, win, report)); }, clock: () => at });
  const pages = { main: page(main), a: page(a) };
  /** One click, `gap` ms after the last one, always at the same place. */
  const click = async (who: 'main' | 'a', gap = 180, menu = false) => {
    at += gap;
    if (menu) pages[who].menu(500, 300); else { pages[who].down(500, 300); at += 25; pages[who].up(500, 300); }
    await Promise.all(jobs);

  };
  return { w, click, end: () => { w.host.exit(); w.host.quit(); } };
}

test('first one, A, first one again within a moment: the box is the first one\'s', async () => {
  const { w, click, end } = await two();
  await click('main'); await click('a'); await click('main');
  assert.equal(w.stage.addressedHost(), w.host);
  assert.equal(w.clicks.length, 3, 'three clicks, all of them count');
  end();
});

test('A, first one, A; and with a right click in between: the last one clicked', async () => {
  for (const menu of [false, true]) {
    const { w, click, end } = await two();
    await click('a'); await click('main', 180, menu); await click('a');
    assert.equal(w.stage.addresseeId(), 'vrm-a', menu ? 'after a right click' : 'after a click');
    end();
  }
});

test('a double click on one and the same still counts once, and a third click is a new one', async () => {
  const { w, click, end } = await two();
  await click('a'); await click('a');
  assert.equal(w.clicks.length, 1, 'the second click of a double click opens nothing and is no touch');
  await click('a');
  assert.equal(w.clicks.length, 2);
  end();
});
