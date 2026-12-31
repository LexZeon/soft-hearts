// 她的一天, the page (I-287; Codex T-677): what arrives late never takes the place of what is newer, and what was asked of one character never speaks on another's page.
// The real panel (src/memory/HerDayPanel.ts) in a headless browser, with the host's answers held back and let go by the test in the order it wants; and the stamp the
// host puts on every view (page-view.ts `rev`), on a real host in a temporary folder. Skipped (the browser half) when no browser can start.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { type Page } from 'playwright';
import { testBrowser } from './helpers/test-browser';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import type { HerDayPageView } from '../shared/memory/her-day/page-view';
import { createPageActions } from '../electron/memory/her-day/page-actions';
import { fullPage } from './fixtures/her-day-page-view';
import { FIRST, SECOND, makeWorld } from './her-day-host-support';

const tests = path.dirname(fileURLToPath(import.meta.url));
const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';

/** The host as the panel sees it, every answer held until the test lets it go: `h.gets` and `h.changes` are the waiting calls, oldest first. */
const ENTRY = `
import { HerDayPanel } from '../src/memory/HerDayPanel';
const w = window as any;
const h = w.h = { current: 'gene', gets: [] as any[], changes: [] as any[], errors: [] as string[], push: (_view: unknown) => {}, switched: () => {} };
new HerDayPanel(document.getElementById('her-day')!, {
  get: id => new Promise((resolve, reject) => h.gets.push({ id, resolve, reject })) as never,
  change: change => new Promise((resolve, reject) => h.changes.push({ change, resolve, reject })) as never,
  changed: callback => { h.push = callback as never; return () => {}; },
  characterChanged: callback => { h.switched = callback; return () => {}; },
  currentCharacterId: () => h.current,
  error: message => h.errors.push(message),
});`;
let code: Promise<string> | null = null;
const bundle = () => code ??= build({
  stdin: { contents: ENTRY, resolveDir: tests, loader: 'ts', sourcefile: 'her-day-page-order-entry.ts' },
  bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-her-day-order'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' },
}).then(result => result.outputFiles.find(output => output.path.endsWith('.js'))!.text);

async function open(): Promise<Page> {
  const page = await browser!.newPage({ viewport: { width: 900, height: 1400 } });
  await page.setContent('<!doctype html><html lang="zh-CN"><body><div id="her-day" hidden></div></body></html>');
  await page.addScriptTag({ content: await bundle() });
  return page;
}
const settle = (page: Page) => page.waitForTimeout(40);
const run = async (page: Page, script: string) => { await page.evaluate(script); await settle(page); };
const reply = (page: Page, which: 'gets' | 'changes', index: number, value: unknown) => run(page, `window.h.${which}[${index}].resolve(${JSON.stringify(value)})`);
const push = (page: Page, view: HerDayPageView) => run(page, `window.h.push(${JSON.stringify(view)})`);
const switchTo = (page: Page, id: string) => run(page, `window.h.current = ${JSON.stringify(id)}; window.h.switched()`);
const count = (page: Page, which: 'gets' | 'changes') => page.evaluate(`window.h.${which}.length`) as Promise<number>;
const switchIsOn = (page: Page) => page.locator('#her-day-enabled').isChecked();

/** A page the host made as its `rev`-th, with her switch on or off and one line of her own words that names it. */
function made(rev: number, on: boolean, characterId = 'gene', words = `${characterId} 的第 ${rev} 次`): HerDayPageView {
  const view = fullPage('2026-12-10', characterId);
  view.rev = rev; view.page!.switch.on = on; view.page!.days[0]!.entries[0]!.text = words;
  return view;
}

test('a view the host made earlier and that arrives later is not drawn: not from a read, not from a push, not from the answer to a change', { skip }, async () => {
  const page = await open();
  try {
    await push(page, made(5, true));
    await reply(page, 'gets', 0, made(4, false));
    assert.equal(await switchIsOn(page), true, 'the first read was slower than the push');
    await push(page, made(3, false));
    assert.equal(await switchIsOn(page), true, 'a push held up on the way');
    await page.locator('#her-day-enabled').click(); await settle(page);
    await push(page, made(9, true));
    await reply(page, 'changes', 0, { ok: true, stored: true, view: made(8, false) });
    assert.equal(await switchIsOn(page), true, 'the answer to a change, after a newer look');
    await push(page, made(10, false));
    assert.equal(await switchIsOn(page), false, 'and the newer one is drawn as always');
    assert.equal(await page.locator('#her-day-enabled').isDisabled(), false);
  } finally { await page.close(); }
});

test('the shown character changed: the page of the one before goes at once, and an answer that was still on its way says nothing on the new one\'s page', { skip }, async () => {
  const page = await open();
  try {
    await reply(page, 'gets', 0, made(1, true));
    await page.locator('.her-day-regenerate-button').click(); await settle(page); // writing her world again: the slow one
    assert.equal(await count(page, 'changes'), 1);
    await switchTo(page, 'ling');
    assert.equal(await page.getByText('gene 的第 1 次').count(), 0, 'gone before the new page has come');
    assert.equal(await page.locator('#her-day-enabled, .her-day-entry').count(), 0);
    await reply(page, 'gets', 1, made(2, true, 'ling'));
    assert.equal(await page.getByText('ling 的第 2 次').count(), 1);
    assert.equal(await page.locator('#her-day-enabled').isDisabled(), false, 'what the other one is doing does not hold her buttons');
    assert.equal(await page.locator('.her-day-regenerate-button').isDisabled(), false);
    await page.getByRole('button', { name: /^改：ling/u }).click(); await settle(page); // a draft on her page
    await reply(page, 'changes', 0, { ok: true, stored: true, view: made(3, true) });
    assert.equal(await page.getByText('gene 的第 3 次').count(), 0);
    assert.equal(await page.locator('.her-day-note').isVisible(), false, '"written again" is not said about her');
    assert.equal(await page.locator('textarea[data-key="entry-e1"]').count(), 1, 'her page is still the one shown, with the draft open on it');
    // A view with no page (the one before was deleted meanwhile) does not empty hers either.
    await push(page, { ...made(4, true), page: null });
    assert.equal(await page.locator('#her-day-enabled').count(), 1);
  } finally { await page.close(); }
});

test('a read that fails after she is no longer shown is not reported; a change that failed is (it did not happen, whoever is shown now)', { skip }, async () => {
  const page = await open();
  try {
    await switchTo(page, 'ling');
    await run(page, `window.h.gets[0].reject(Error('read of gene'))`);
    assert.deepEqual(await page.evaluate('window.h.errors'), []);
    await reply(page, 'gets', 1, made(1, true, 'ling'));
    await page.locator('#her-day-enabled').click(); await settle(page);
    await switchTo(page, 'gene');
    await run(page, `window.h.changes[0].reject(Error('not saved'))`);
    assert.deepEqual(await page.evaluate('window.h.errors'), ['Error: not saved']);
  } finally { await page.close(); }
});

test('what was said on one character\'s page is not still there on the next one\'s', { skip }, async () => {
  const page = await open();
  try {
    await reply(page, 'gets', 0, made(1, true));
    await page.locator('#her-day-enabled').click(); await settle(page);
    await reply(page, 'changes', 0, { ok: true, stored: true, view: made(2, false) });
    assert.match(await page.locator('.her-day-note').innerText(), /不记了/u);
    assert.equal(await page.locator('#her-day-enabled').isDisabled(), false, 'the switch is free as soon as the answer is here, not at the next push');
    await switchTo(page, 'ling');
    assert.equal(await page.locator('.her-day-note').isVisible(), false);
  } finally { await page.close(); }
});

test('the host stamps every view it makes, reads and answers alike, each higher than the one before', async () => {
  const w = makeWorld({ knobs: { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } } });
  try {
    const actions = createPageActions({
      host: w.host, shown: () => true, writingFor: () => null, takeEntry: () => null, takeFile: () => null, takeWorld: () => null,
      bin: { recycled: async (_take, remove) => remove() }, regenerate: async () => ({ ok: false, why: 'busy' }),
    });
    const revs = [actions.read(FIRST).rev, (await actions.change({ kind: 'switch', characterId: FIRST, on: false })).view.rev, actions.read(SECOND).rev,
      (await actions.change({ kind: 'nothing', characterId: FIRST })).view.rev, (await actions.change({ kind: 'regenerate', characterId: FIRST })).view.rev, actions.read(FIRST).rev];
    assert.ok(revs[0]! > 0, 'higher than "not started yet" (her-day-page-wiring.ts)');
    for (let i = 1; i < revs.length; i++) assert.ok(revs[i]! > revs[i - 1]!, `${revs}`);
  } finally { w.cleanup(); }
});
