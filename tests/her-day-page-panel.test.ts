// 她的一天 (I-287 step 1, the page): the panel itself (src/memory/HerDayPanel.ts) in a real browser (headless Edge or Playwright's Chromium, as tests/capability-coverage.test.ts;
// skips only when neither can start), with fake ports that record what the user's taps ask of the host:
//  - not shown (the master switch is off): the page stays hidden and draws nothing;
//  - 「重新开始」 asks nothing until the user confirms, the confirmation says the old one goes into the bin first and the new one starts empty, 「先不」 asks nothing;
//  - an entry the user deletes is asked for with the entry as the page showed it (so the host can tell if it changed); the ones she keeps to herself are folded;
//  - an over-long edit cannot be saved from the page and is never cut; a short one is sent as it is typed;
//  - her switch is locked, with the reason, while 「允许记录」 is off.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { type Page } from 'playwright';
import { testBrowser } from './helpers/test-browser';
import { fullPage, LIMITS } from './fixtures/her-day-page-view';

const tests = path.dirname(fileURLToPath(import.meta.url));
const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';

let code: Promise<string> | null = null;
const bundle = () => code ??= build({
  stdin: { contents: "import { HerDayPanel } from '../src/memory/HerDayPanel'; (window as any).mountHerDay = function (view: unknown, answer: unknown, goTo?: boolean) { const w = window as any; w.asked = []; w.errors = []; w.panel = new HerDayPanel(document.getElementById('her-day')!, { get: async () => view as never, changed: (callback: unknown) => { w.push = callback; return () => {}; }, characterChanged: () => () => {}, currentCharacterId: () => 'gene', goToRecording: goTo ? () => { w.went = (w.went ?? 0) + 1; } : undefined, error: (message: string) => w.errors.push(message), change: async (change: unknown) => { w.asked.push(change); return (answer ?? { ok: true, view }) as never; } }); };",
    resolveDir: tests, loader: 'ts', sourcefile: 'her-day-page-panel-entry.ts' },
  bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-her-day-panel'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' },
}).then(result => result.outputFiles.find(output => output.path.endsWith('.js'))!.text);

/** Mounts the panel on a page whose host answers `view`; `window.asked` collects what the panel asks of the host. */
async function open(view: unknown, answer: unknown = null, goTo = false): Promise<Page> {
  const page = await browser!.newPage({ viewport: { width: 900, height: 1400 } });
  await page.setContent('<!doctype html><html lang="zh-CN"><body><div id="her-day" hidden></div></body></html>');
  await page.addScriptTag({ content: await bundle() });
  await page.evaluate(`window.mountHerDay(${JSON.stringify(view)}, ${JSON.stringify(answer)}, ${goTo})`);
  await page.waitForTimeout(120);
  return page;
}
const asked = (page: Page) => page.evaluate('window.asked') as Promise<Array<Record<string, unknown>>>;
const settle = (page: Page) => page.waitForTimeout(60);

test('while the page is not for this build it stays hidden and draws nothing', { skip }, async () => {
  const page = await open({ shown: false, page: null, limits: { entry: 0, name: 0, note: 0 } });
  try {
    assert.equal(await page.locator('#her-day').getAttribute('hidden') !== null, true);
    assert.equal(await page.locator('.her-day-days, .her-day-world, #her-day-enabled').count(), 0, 'no entry, no world, no switch is drawn');
    assert.deepEqual(await page.evaluate('window.errors'), []);
  } finally { await page.close(); }
});

test('「重新开始」: nothing is asked until the user confirms; the confirmation says the old one goes into the bin first and the new one starts empty; 「先不」 asks nothing', { skip }, async () => {
  const page = await open(fullPage());
  try {
    const start = page.getByRole('button', { name: '重新开始…' });
    await start.click(); await settle(page);
    assert.deepEqual(await asked(page), [], 'the first tap asks nothing');
    const text = await page.locator('.her-day-confirm').innerText();
    assert.match(text, /回收站/u); assert.match(text, /找回/u); assert.match(text, /重新写|空的/u);
    await page.getByRole('button', { name: '先不' }).click(); await settle(page);
    assert.deepEqual(await asked(page), [], 'backing out asks nothing');
    await start.click(); await settle(page);
    await page.getByRole('button', { name: '确认，重新开始' }).click(); await settle(page);
    assert.deepEqual(await asked(page), [{ kind: 'start-over', characterId: 'gene', file: 'world' }]);
  } finally { await page.close(); }
});

test('a file written by a newer app has no button, only the words to update', { skip }, async () => {
  const view = fullPage();
  view.page!.files[1] = { ...view.page!.files[1]!, problem: 'newer', startOver: false };
  const page = await open(view);
  try {
    assert.equal(await page.getByRole('button', { name: /重新开始/u }).count(), 0);
    assert.match(await page.locator('.her-day-files').innerText(), /更新软件/u);
  } finally { await page.close(); }
});

test('deleting an entry asks for exactly the entry the page showed; the ones she keeps to herself are folded away', { skip }, async () => {
  const view = fullPage();
  const page = await open(view);
  try {
    const own = page.locator('.her-day-own').first();
    assert.equal(await own.getAttribute('open'), null, 'folded by default');
    assert.equal(await page.getByText('有一件小事，我想自己留着。').first().isVisible(), false);
    await page.getByRole('button', { name: /^删掉：今天在窗边哼了一会儿歌/u }).click(); await settle(page);
    assert.deepEqual(await asked(page), [{ kind: 'delete-entry', characterId: 'gene', date: '2026-12-09', entryId: 'e1', expected: view.page!.days[0]!.entries[0] }]);
    assert.match(await page.locator('.her-day-edited .her-day-badge').first().innerText(), /你改过/u);
  } finally { await page.close(); }
});

test('what she already told the user in a chat is not folded away as something she keeps to herself', { skip }, async () => {
  const view = fullPage();
  view.page!.days[0]!.entries.push({ id: 'e9', block: '', at: view.page!.days[0]!.entries[0]!.at, text: '下午我在洗衣机门口守了一会儿。', source: 'chat', keep: false, tell: 'private', uses: [] });
  const page = await open(view);
  try {
    assert.equal(await page.getByText('下午我在洗衣机门口守了一会儿。').first().isVisible(), true);
    assert.equal(await page.locator('.her-day-own').first().getByText('下午我在洗衣机门口守了一会儿。').count(), 0);
  } finally { await page.close(); }
});

test('an over-long edit cannot be saved from the page and is not cut; a short one is sent as typed', { skip }, async () => {
  const page = await open(fullPage());
  try {
    await page.getByRole('button', { name: /^改：今天在窗边哼了一会儿歌/u }).click(); await settle(page);
    const box = page.locator('textarea[data-key="entry-e1"]');
    await box.fill('字'.repeat(LIMITS.entry + 1));
    assert.equal(await page.getByRole('button', { name: '保存' }).first().isDisabled(), true);
    const counter = page.locator('.her-day-counter');
    assert.match(await counter.innerText(), new RegExp(`最多 ${LIMITS.entry} 字，现在多了 1 字`, 'u'));
    assert.match(await counter.getAttribute('class') ?? '', /her-day-over/u, 'the warning is the loud one');
    assert.match(await page.locator('.her-day-save-why').innerText(), /删掉一些才能保存/u, 'beside the save button that cannot be pressed');
    assert.equal(await page.locator('.her-day-entry-form').getByText(/不会替你缩短/u).count(), 0, 'said once');
    await box.fill('   ');
    assert.equal(await page.getByRole('button', { name: '保存' }).first().isDisabled(), true);
    assert.match(await page.locator('.her-day-save-why').innerText(), /空的不能保存/u);
    await box.fill('  在窗边哼歌  ');
    assert.equal(await page.locator('.her-day-save-why').isVisible(), false, 'nothing to explain when it can be saved');
    assert.equal(await page.getByRole('button', { name: '保存' }).first().isDisabled(), false);
    await page.getByRole('button', { name: '保存' }).first().click(); await settle(page);
    const [request] = await asked(page);
    assert.equal(request!.kind, 'edit-entry'); assert.equal(request!.text, '  在窗边哼歌  ', 'what was typed, not trimmed or cut here (the host cleans it)');
  } finally { await page.close(); }
});

test('deleting is its own, red-edged button; after it the day says the entry is in the bin, and asking again clears that', { skip }, async () => {
  const view = fullPage();
  const gone = JSON.parse(JSON.stringify(view)); gone.page.days[0].entries = gone.page.days[0].entries.slice(1);
  const page = await open(view, { ok: true, view: gone });
  try {
    const remove = page.getByRole('button', { name: /^删掉：今天在窗边哼了一会儿歌/u });
    assert.match(await remove.getAttribute('class') ?? '', /danger/u);
    assert.doesNotMatch(await page.getByRole('button', { name: /^改：/u }).first().getAttribute('class') ?? '', /danger/u, 'edit is not the red one');
    await remove.click(); await settle(page);
    assert.match(await page.locator('.her-day-day').first().locator('.her-day-deleted').innerText(), /最近删除的.*找回/u);
  } finally { await page.close(); }
});

test('while 「允许记录」 is off the page offers a button that takes the user there; the button only asks for the page to be shown', { skip }, async () => {
  const locked = fullPage();
  locked.page!.recording = false; locked.page!.notRecording = ['recording-off'];
  const page = await open(locked, null, true);
  try {
    const go = page.getByRole('button', { name: '带我去「允许记录」' });
    assert.equal(await go.count(), 1);
    await go.click();
    assert.equal(await page.evaluate('window.went'), 1);
    assert.deepEqual(await asked(page), [], 'it asks the host for no change');
  } finally { await page.close(); }
  const free = await open(fullPage());
  try { assert.equal(await free.getByRole('button', { name: '带我去「允许记录」' }).count(), 0); } finally { await free.close(); }
});

test('her switch is locked with the reason while 「允许记录」 is off, and free otherwise', { skip }, async () => {
  const locked = fullPage();
  locked.page!.recording = false; locked.page!.notRecording = ['recording-off'];
  const a = await open(locked);
  try {
    assert.equal(await a.locator('#her-day-enabled').isDisabled(), true);
    assert.match(await a.locator('.her-day-why').innerText(), /允许记录/u);
  } finally { await a.close(); }
  const b = await open(fullPage());
  try {
    assert.equal(await b.locator('#her-day-enabled').isDisabled(), false);
    await b.locator('#her-day-enabled').click(); await settle(b);
    assert.deepEqual(await asked(b), [{ kind: 'switch', characterId: 'gene', on: false }]);
  } finally { await b.close(); }
});

test('the line about her own switch goes away when what is recorded changes elsewhere (「允许记录」 turned off): it never sits under 「现在什么也没记」', { skip }, async () => {
  const off = fullPage(); off.page!.switch = { ...off.page!.switch, on: false }; off.page!.notRecording = ['character-off'];
  const on = fullPage(); on.rev = off.rev + 1;
  const page = await open(off, { ok: true, value: null, stored: true, view: on });
  try {
    await page.locator('#her-day-enabled').click(); await settle(page);
    assert.match(await page.locator('.her-day-note').innerText(), /她会接着记/u);
    const later = fullPage(); later.rev = on.rev + 1; later.page!.notRecording = ['recording-off'];
    await page.evaluate(`window.push(${JSON.stringify(later)})`); await settle(page);
    assert.equal(await page.locator('.her-day-note').isVisible(), false);
  } finally { await page.close(); }
});

test('an entry about a stretch says beside its hours where she was then: the app\'s record, whatever her words say', { skip }, async () => {
  const view = fullPage(), day = view.page!.days[0]!, from = new Date(2026, 11, 10, 15, 0).getTime();
  const words = '在柜台边犯困，听着冰柜嗡嗡响。';
  day.stretches = [{ id: 's1500', from, to: from + 22 * 60_000, kind: 'seen', activity: 'drowsy' }];
  day.entries = [{ id: 'e1', block: 's1500', at: from + 25 * 60_000, text: words, source: 'inner-loop', keep: false, tell: 'for-you', uses: [] }];
  const page = await open(view);
  try {
    const row = page.locator('.her-day-entry').first();
    assert.equal(await row.locator('.her-day-where').innerText(), '在你的屏幕上犯困');
    assert.equal(await row.locator('.her-day-words').innerText(), words, 'her words stay as she wrote them');
  } finally { await page.close(); }
});
