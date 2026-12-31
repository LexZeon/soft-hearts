/**
 * 「软软的」 in a real browser (docs/claude/2026-12-01-deform-page.md): the page as a user meets it, with the real style sheets and tokens, fake ports that keep a log.
 *  - a row for every tool of the list, nothing saved by a button (every change is saved at once), one patch per change;
 *  - a tool this model cannot use is grey and says why (Chinese and English); no model, or still looking: the whole page says so;
 *  - 试一下 needs the switch, says what happened, cannot be pressed twice at once; it saves nothing;
 *  - the moved 「碰了才软」 switch asks for the same gate with the same name as before; 恢复默认 gives a new install's settings;
 *  - narrow window: no sideways scroll, light and dark, English; the keyboard reaches every control; no colour of its own in the style sheet.
 * Skips only when neither Edge nor Playwright's Chromium can start (as tests/capability-coverage.test.ts).
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { type Page } from 'playwright';
import { testBrowser } from './helpers/test-browser';
import { DEFORM_TOOLS } from '../shared/stage/deform-tuning';
import { defaultDeformSettings } from '../shared/stage/deform-settings';
import { SOFT_TOOL_TEXT } from '../shared/stage/deform-page';

const tests = path.dirname(fileURLToPath(import.meta.url));
const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';

let bundled: Promise<{ js: string; css: string }> | null = null;
function bundle() {
  bundled ??= build({
    stdin: { contents: "import './fixtures/soft-layer-page-harness';", resolveDir: tests, loader: 'ts', sourcefile: 'soft-layer-page-entry.ts' },
    bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-layer-page'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' },
  }).then(result => ({ js: result.outputFiles.find(output => output.path.endsWith('.js'))?.text ?? '', css: result.outputFiles.find(output => output.path.endsWith('.css'))?.text ?? '' }));
  return bundled;
}
async function open(width = 520, scheme: 'light' | 'dark' = 'light'): Promise<Page> {
  const code = await bundle();
  const page = await browser!.newPage({ viewport: { width, height: 900 }, colorScheme: scheme });
  await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${code.css}</style></head><body></body></html>`);
  await page.addScriptTag({ content: code.js });
  return page;
}
const settle = (page: Page) => page.evaluate(() => new Promise<void>(resolve => setTimeout(resolve, 25)));
const mount = async (page: Page, options: object = {}) => { await page.evaluate(opts => { (window as any).softHarness.mount(opts); }, options); await settle(page); };
const log = (page: Page) => page.evaluate(() => structuredClone((window as any).softHarness.current.log));
const settings = (page: Page) => page.evaluate(() => structuredClone((window as any).softHarness.current.state.settings));
const text = (page: Page, selector: string) => page.locator(selector).first().innerText();
const withPage = async (run: (page: Page) => Promise<void>, width = 520, scheme: 'light' | 'dark' = 'light') => { const page = await open(width, scheme); try { await run(page); } finally { await page.close(); } };

test('a row for every tool of the list, a switch and a slider each, and no save button anywhere', { skip }, () => withPage(async page => {
  await mount(page);
  assert.equal(await page.locator('.soft-tool').count(), DEFORM_TOOLS.length);
  for (const tool of DEFORM_TOOLS) for (const id of ['enabled', 'amount', 'try']) assert.equal(await page.locator(`#soft-tool-${tool}-${id}`).count(), 1, `${tool} ${id}`);
  assert.equal(await page.locator('#soft-tool-grab-rebound').count(), 1, 'the grab springs back by itself: a speed slider');
  const buttons = await page.locator('button').allInnerTexts();
  assert.ok(!buttons.some(label => /保存|Save$/i.test(label.trim()) && !/Saved|已保存/.test(label)), `no save button: ${buttons.join(' | ')}`);
  assert.deepEqual((await log(page)).saved, [], 'opening the page saves nothing');
  assert.ok((await log(page)).asked >= 1, 'opening asks the stage what it can do (which is what tells the stage a page looks)');
}));

test('every change is saved at once as one patch of just that change; the page shows what was stored', { skip }, () => withPage(async page => {
  await mount(page);
  await page.locator('#soft-layer-enabled').check(); await settle(page);
  await page.locator('#soft-layer-feel').selectOption('toon'); await settle(page);
  await page.locator('#soft-tool-grab-enabled').uncheck(); await settle(page);
  await page.locator('#soft-tool-grab-amount').evaluate((el: HTMLInputElement) => { el.value = '0.2'; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }); await settle(page);
  await page.locator('#soft-tool-grab-rebound').evaluate((el: HTMLInputElement) => { el.value = '0.9'; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }); await settle(page);
  assert.deepEqual((await log(page)).saved, [{ enabled: true }, { tools: { grab: { feel: 'toon' } } }, { tools: { grab: { enabled: false } } }, { tools: { grab: { amount: 0.2 } } }, { tools: { grab: { rebound: 0.9 } } }]);
  const stored = await settings(page);
  assert.deepEqual([stored.enabled, stored.tools.grab.feel, stored.tools.grab.enabled, stored.tools.grab.amount, stored.tools.grab.rebound], [true, 'toon', false, 0.2, 0.9]);
  assert.equal(await page.locator('#soft-layer-enabled').isChecked(), true);
  assert.equal(await page.locator('#soft-layer-feel').inputValue(), 'toon');
  assert.match(await text(page, '#soft-tool-grab-amount-value'), /20%/, 'the slider says it in per cent of her head');
  assert.equal(await text(page, '#soft-layer-status'), '已保存');
}));

test('the box\'s row: its switch, how much (a share, not of her head\'s width) and how much her breath shows, each saved at once', { skip }, () => withPage(async page => {
  await mount(page);
  const set = (id: string, value: string) => page.locator(id).evaluate((el: HTMLInputElement, v: string) => { el.value = v; el.dispatchEvent(new Event('input')); el.dispatchEvent(new Event('change')); }, value);
  await page.locator('#soft-tool-box-enabled').check(); await settle(page);
  await set('#soft-tool-box-amount', '0.8'); await settle(page);
  await set('#soft-tool-box-breath', '0.25'); await settle(page);
  assert.deepEqual((await log(page)).saved, [{ tools: { box: { enabled: true } } }, { tools: { box: { amount: 0.8 } } }, { tools: { box: { breath: 0.25 } } }]);
  assert.equal(await text(page, '#soft-tool-box-amount-value'), '80%'); assert.equal(await text(page, '#soft-tool-box-breath-value'), '25%');
  assert.equal(await page.locator('#soft-tool-grab-breath').count(), 0, 'only the box has it');
  const stored = await settings(page); assert.deepEqual(stored.tools.box, { enabled: true, amount: 0.8, breath: 0.25 });
}));

test('another feel brings its own amount to the slider; another window or her own Claude changing it is shown at once', { skip }, () => withPage(async page => {
  await mount(page);
  await page.locator('#soft-layer-feel').selectOption('soft'); await settle(page);
  assert.equal(await page.locator('#soft-tool-grab-amount').inputValue(), '0.135');
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushSettings(h.normalize({ enabled: true, tools: { grab: { enabled: false, amount: 0.05 } } }, h.state.settings)); });
  await settle(page);
  assert.equal(await page.locator('#soft-layer-enabled').isChecked(), true);
  assert.equal(await page.locator('#soft-tool-grab-enabled').isChecked(), false);
  assert.match(await text(page, '#soft-tool-grab-amount-value'), /5%/);
}));

for (const failed of [false, true]) for (const failSave of [false, true]) {
  test(`a delayed trial (rejected=${failed}) cannot replace the newer save result (rejected=${failSave})`, { skip }, () => withPage(async page => {
    await mount(page, { settings: { ...defaultDeformSettings(), enabled: true }, failSave });
    await page.evaluate(() => (window as any).softHarness.current.holdTrial());
    const trial = page.locator('#soft-layer-try');
    await trial.click();
    assert.ok(await trial.isDisabled());
    await page.locator('#soft-layer-enabled').click(); await settle(page);
    const saved = await text(page, '#soft-layer-status');
    assert.equal(saved, failSave ? '没能保存，已恢复上次的设置' : '已保存');
    await page.evaluate(reject => (window as any).softHarness.current.finishTrial(reject), failed);
    await settle(page);
    assert.equal(await text(page, '#soft-layer-status'), saved);
    assert.equal(await page.locator('#soft-layer-enabled').isChecked(), failSave);
    assert.equal(await trial.isEnabled(), failSave);
    assert.equal((await log(page)).errors.length, Number(failed) + Number(failSave));
    if (failSave) {
      await trial.click(); await settle(page);
      assert.equal(await text(page, '#soft-layer-status'), '她演了一遍。');
    }
  }));
}

// C-530 (Codex T-776, T-781; DeepSeek c530 5). The save logic itself is tested without a page in tests/soft-save-queue.test.ts.
const change = (page: Page, sel: string, value: string) => page.locator(sel).evaluate((e: HTMLInputElement, v: string) => { e.value = v; e.dispatchEvent(new Event('input')); e.dispatchEvent(new Event('change')); }, value);
for (const failFirst of [false, true]) test('hold the second slider while saving the first edit, failFirst=' + failFirst, { skip }, () => withPage(async page => {
  await mount(page, { settings: { ...defaultDeformSettings(), enabled: true } });
  const grab = page.locator('#soft-tool-grab-amount'), rebound = page.locator('#soft-tool-grab-rebound');
  await page.evaluate(() => (window as any).softHarness.current.pauseSaves());
  await change(page, '#soft-tool-grab-amount', '0.2'); await change(page, '#soft-tool-grab-rebound', '0.9'); await settle(page);
  assert.equal((await log(page)).saved.length, 1);
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushSettings(h.state.settings); });
  const interim = [await grab.inputValue(), await rebound.inputValue()];
  await page.evaluate(fail => (window as any).softHarness.current.finishSave(fail), failFirst); await settle(page);
  assert.equal((await log(page)).saved.length, 2, 'the second request now waits for its own receipt');
  const mid = [await rebound.inputValue(), await text(page, '#soft-layer-status')];
  await page.evaluate(() => (window as any).softHarness.current.finishSave(false)); await settle(page);
  assert.deepEqual(interim, ['0.2', '0.9'], 'a broadcast while both edits are pending');
  assert.deepEqual(mid, ['0.9', '正在保存…']);
  assert.equal(await grab.inputValue(), failFirst ? String(defaultDeformSettings().tools.grab.amount) : '0.2');
  assert.equal(await rebound.inputValue(), '0.9');
  assert.equal(await text(page, '#soft-layer-status'), failFirst ? '有设置没能保存，请核对当前值' : '已保存');
}));

test('restore reports success only once the write succeeded', { skip }, () => withPage(async page => {
  await mount(page, { settings: { ...defaultDeformSettings(), enabled: true } });
  await page.evaluate(() => (window as any).softHarness.current.pauseSaves());
  await page.locator('#soft-layer-reset').click(); await settle(page);
  const waiting = await text(page, '#soft-layer-status');
  await page.evaluate(() => (window as any).softHarness.current.finishSave(false)); await settle(page);
  assert.equal(waiting, '正在保存…');
  assert.equal(await text(page, '#soft-layer-status'), '已恢复默认');
}));

for (const fail of [false, true]) test('trial waits for a confirmed setting and never replays itself, failed=' + fail, { skip }, () => withPage(async page => {
  await mount(page, { settings: { ...defaultDeformSettings(), enabled: true } });
  const tryOne = page.locator('#soft-tool-grab-try'), tryAll = page.locator('#soft-layer-try');
  await page.evaluate(() => (window as any).softHarness.current.pauseSaves());
  await change(page, '#soft-tool-grab-amount', '0.2'); await change(page, '#soft-tool-grab-amount', '0.25'); await settle(page);
  const first = [await tryOne.isDisabled(), await tryAll.isDisabled(), await page.locator('#soft-tool-grab-amount').isEnabled()];
  await tryOne.evaluate((el: HTMLButtonElement) => el.click()); await settle(page);
  await page.evaluate(() => (window as any).softHarness.current.finishSave(false)); await settle(page);
  const next = [await tryOne.isDisabled(), await tryAll.isDisabled()];
  await page.evaluate(failed => (window as any).softHarness.current.finishSave(failed), fail); await settle(page);
  const early = await page.evaluate(() => (window as any).softHarness.current.samples.slice());
  await tryOne.click(); await settle(page);
  const final = await page.evaluate(() => (window as any).softHarness.current.samples.slice());
  assert.deepEqual(first, [true, true, true], 'trial buttons off, sliders still usable'); assert.deepEqual(next, [true, true]);
  assert.deepEqual(early, [], 'no old setting sent on click, no automatic replay when the saves end');
  assert.deepEqual(final, [fail ? 0.2 : 0.25], 'an explicit retry sees the stored value');
}));

test('the master switch also waits for its receipt before a trial', { skip }, () => withPage(async page => {
  await mount(page);
  await page.evaluate(() => (window as any).softHarness.current.pauseSaves());
  await page.locator('#soft-layer-enabled').check(); await settle(page);
  assert.ok(await page.locator('#soft-layer-try').isDisabled());
  await page.evaluate(() => (window as any).softHarness.current.finishSave(false)); await settle(page);
  assert.ok(await page.locator('#soft-layer-try').isEnabled());
  assert.deepEqual((await log(page)).tried, []);
}));

test('DeepSeek c530 5: a new trial clears the old page line; a receipt that comes after the model changed is not told on the new model', { skip }, () => withPage(async page => {
  await mount(page, { settings: { ...defaultDeformSettings(), enabled: true } });
  await page.locator('#soft-layer-try').click(); await settle(page);
  assert.equal(await text(page, '#soft-layer-status'), '她演了一遍。');
  await page.evaluate(() => (window as any).softHarness.current.holdTrial());
  await page.locator('#soft-tool-grab-try').click();
  assert.equal(await text(page, '#soft-layer-status'), '', 'the old answer is gone while the new one is awaited');
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushReport({ ...h.usableReport(), model: false, status: [] }); h.pushReport(h.usableReport()); });
  await page.evaluate(() => (window as any).softHarness.current.finishTrial(false)); await settle(page);
  assert.equal(await text(page, '#soft-layer-status'), '', 'the old receipt is dropped');
  assert.equal(await page.locator('[data-tool="grab"] .soft-try-note').isHidden(), true);
  assert.equal(await page.locator('#soft-tool-grab-try').isEnabled(), true, 'and the new model can be tried at once');
}));

test('DeepSeek c540 2: two characters on one model (both model:true, window): a receipt of the first is not told on the second', { skip }, () => withPage(async page => {
  await mount(page, { settings: { ...defaultDeformSettings(), enabled: true } });
  await page.evaluate(() => (window as any).softHarness.current.holdTrial());
  await page.locator('#soft-tool-grab-try').click();
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushReport(h.usableReport({ scene: 2 })); }); // the other character: same model, same window, a new scene
  await page.evaluate(() => (window as any).softHarness.current.finishTrial(false)); await settle(page);
  assert.equal(await text(page, '#soft-layer-status'), '', 'the first one\'s receipt is dropped');
  assert.equal(await page.locator('[data-tool="grab"] .soft-try-note').isHidden(), true);
  assert.equal(await page.locator('#soft-tool-grab-try').isEnabled(), true, 'the second can be tried at once');
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushReport(h.usableReport({ scene: 1 })); }); // and back: another scene again, never "the same as before"
  await page.locator('#soft-tool-grab-try').click(); await settle(page);
  assert.equal(await text(page, '#soft-layer-status'), '她演了一遍。');
}));

test('DeepSeek c540 2: the receipt came first, the new scene\'s report after: the old answer goes away with the scene', { skip }, () => withPage(async page => {
  await mount(page, { settings: { ...defaultDeformSettings(), enabled: true } });
  await page.locator('#soft-tool-grab-try').click(); await settle(page);
  assert.equal(await text(page, '#soft-layer-status'), '她演了一遍。', 'in its own scene the answer is told');
  assert.equal(await page.locator('[data-tool="grab"] .soft-try-note').isVisible(), true);
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushReport(h.usableReport({ scene: 2 })); }); await settle(page);
  assert.equal(await text(page, '#soft-layer-status'), '', 'nothing is trying any more, and the old answer still goes: it was about another scene');
  assert.equal(await page.locator('[data-tool="grab"] .soft-try-note').isHidden(), true);
}));

test('a save that fails is said, and the page goes back to what is stored', { skip }, () => withPage(async page => {
  await mount(page, { failSave: true });
  await page.locator('#soft-layer-enabled').click(); await settle(page);
  assert.equal(await page.locator('#soft-layer-enabled').isChecked(), false, 'not stored: not shown as on');
  assert.equal(await text(page, '#soft-layer-status'), '没能保存，已恢复上次的设置');
  assert.equal((await log(page)).errors.length, 1);
}));

test('a tool this model cannot use is grey and says why, in both languages; the others are not', { skip }, () => withPage(async page => {
  await mount(page, { settings: { ...defaultDeformSettings(), enabled: true }, report: { model: true, looked: true, supported: false, where: 'window', status: DEFORM_TOOLS.map(tool => ({ tool, usable: false, reason: 'no-cheeks', ms: 0 })) } });
  const row = page.locator('.soft-tool').first();
  assert.equal(await row.evaluate(el => el.classList.contains('is-unusable')), true);
  assert.equal(await page.locator('#soft-tool-grab-enabled').isDisabled(), true);
  assert.equal(await page.locator('#soft-tool-grab-amount').isDisabled(), true);
  assert.equal(await page.locator('#soft-tool-grab-try').isDisabled(), true);
  assert.equal(await text(page, '.soft-reason >> nth=0'), '用不了：没认出她的脸颊');
  assert.equal(await page.locator('.soft-none').isVisible(), true, 'and the page says none of them can be used here');
  await page.evaluate(() => (window as any).softHarness.setUiLanguage('en'));
  await mount(page, { settings: { ...defaultDeformSettings(), enabled: true }, report: { model: true, looked: true, supported: false, where: 'window', status: DEFORM_TOOLS.map(tool => ({ tool, usable: false, reason: 'no-head', ms: 0 })) } });
  assert.equal(await text(page, '.soft-reason >> nth=0'), 'Not available here: Her head was not found');
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushReport(h.usableReport()); }); await settle(page);
  assert.equal(await page.locator('#soft-tool-grab-enabled').isDisabled(), false, 'a model that can: the same row is alive again');
  assert.equal(await page.locator('.soft-reason').first().isVisible(), false);
}));

test('no model or still looking: the page says so instead of rows', { skip }, () => withPage(async page => {
  await mount(page, { report: { model: false, looked: false, supported: false, where: 'window', status: [] } });
  assert.equal(await page.locator('.soft-body').isVisible(), false);
  assert.match(await text(page, '.soft-state'), /还没有载入模型/);
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushReport({ model: true, looked: false, supported: false, where: 'window', scene: 1, status: [] }); }); await settle(page);
  assert.match(await text(page, '.soft-state'), /正在看这个模型/);
  assert.equal(await page.locator('.soft-body').isVisible(), false);
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushReport(h.usableReport()); }); await settle(page);
  assert.equal(await page.locator('.soft-body').isVisible(), true);
  assert.equal(await page.locator('.soft-state').isVisible(), false);
}));

test('the cost of a frame is shown when the stage said it, and nothing before', { skip }, () => withPage(async page => {
  await mount(page, { report: { model: true, looked: false, supported: false, where: 'window', status: [] } });
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushReport(h.usableReport({ status: [{ tool: 'grab', usable: true, reason: null, ms: 0.25 }] })); }); await settle(page);
  assert.match(await text(page, '#soft-layer-cost'), /现在每帧多用 0\.25 毫秒/);
  await page.evaluate(() => { const h = (window as any).softHarness.current; h.pushReport(h.usableReport()); }); await settle(page);
  assert.match(await text(page, '#soft-layer-cost'), /现在没在动，每帧不多用时间/);
}));

test('试一下: needs the switch, asks for the tool, says what happened, saves nothing, and cannot be pressed twice at once', { skip }, () => withPage(async page => {
  await mount(page);
  assert.equal(await page.locator('#soft-layer-try').isDisabled(), true, 'the master switch is off');
  assert.equal(await page.locator('#soft-tool-grab-try').isDisabled(), true);
  await page.locator('#soft-layer-enabled').check(); await settle(page);
  assert.equal(await page.locator('#soft-layer-try').isDisabled(), false);
  await page.locator('#soft-tool-grab-try').click(); await settle(page);
  assert.equal(await text(page, '[data-tool="grab"] .soft-try-note'), '她演了一遍。', 'the answer is beside the button that was pressed');
  await page.locator('#soft-layer-try').click(); await settle(page);
  assert.equal(await page.locator('[data-tool="grab"] .soft-try-note').isHidden(), true, 'a new trial clears the old row notes');
  const after = await log(page);
  assert.deepEqual(after.tried, ['grab', 'any']);
  assert.deepEqual(after.saved, [{ enabled: true }], 'trying saved nothing');
  assert.equal(await text(page, '#soft-layer-status'), '她演了一遍。');
  for (const [result, line] of [['hidden', /藏着/], ['cannot', /演不了/], ['not-ready', /还没准备好/]] as const) {
    await page.evaluate(r => { (window as any).softHarness.current.state.tryResult = r; }, result);
    await page.locator('#soft-layer-try').click(); await settle(page);
    assert.match(await text(page, '#soft-layer-status'), line, result);
  }
  await page.locator('#soft-tool-grab-enabled').uncheck(); await settle(page);
  assert.equal(await page.locator('#soft-tool-grab-try').isDisabled(), true, 'a tool switched off cannot be tried');
}));

test('恢复默认 gives exactly a new install\'s settings, and the lab button shows only in developer mode', { skip }, () => withPage(async page => {
  await mount(page, { settings: { ...defaultDeformSettings(), enabled: true, softness: 0.9, tools: { grab: { enabled: false, feel: 'toon', amount: 0.3, rebound: 1 } } } });
  assert.equal(await page.locator('#soft-layer-lab').isHidden(), true);
  await page.locator('#soft-layer-reset').click(); await settle(page);
  assert.deepEqual(await settings(page), defaultDeformSettings());
  await page.evaluate(() => (window as any).softHarness.current.pushDeveloper(true)); await settle(page);
  assert.equal(await page.locator('#soft-layer-lab').isVisible(), true);
  await page.locator('#soft-layer-lab').click(); await settle(page);
  assert.equal((await log(page)).labOpened, 1);
  await page.evaluate(() => (window as any).softHarness.current.pushDeveloper(false)); await settle(page);
  assert.equal(await page.locator('#soft-layer-lab').isHidden(), true);
}));

test('while it shows, the page asks again every few seconds (that keeps the stage looking); hidden, it does not', { skip }, () => withPage(async page => {
  await mount(page);
  const asked = (await log(page)).asked;
  await page.evaluate(() => (window as any).softHarness.current.tick()); await settle(page);
  assert.equal((await log(page)).asked, asked + 1);
  await page.evaluate(() => { document.getElementById('soft-layer-setting')!.hidden = true; (window as any).softHarness.current.tick(); }); await settle(page);
  assert.equal((await log(page)).asked, asked + 1, 'the section is not on screen: nobody looks');
}));

test('碰了才软 moved here: the same gate, the same name, the same saved choice; the stable default is on', { skip }, () => withPage(async page => {
  await mount(page);
  const box = page.locator('#channel-gate-touch-soft');
  assert.equal(await box.isChecked(), true, 'stable: on unless the user chose');
  assert.match(await text(page, '#soft-touch-gate'), /碰了才软/);
  await box.uncheck(); await settle(page);
  assert.deepEqual(await page.evaluate(() => (window as any).softHarness.current.gate.calls), [['touchSoft', false]]);
  assert.equal(await box.isChecked(), false);
  assert.match(await text(page, '#soft-touch-gate .hint'), /已关闭/);
}));

test('a narrow window: no sideways scroll, light and dark, Chinese and English', { skip }, async () => {
  for (const scheme of ['light', 'dark'] as const) for (const language of ['zh-CN', 'en'] as const) await withPage(async page => {
    await page.evaluate(code => (window as any).softHarness.setUiLanguage(code), language);
    await mount(page, { settings: { ...defaultDeformSettings(), enabled: true }, report: { model: true, looked: true, supported: true, where: 'window', status: [{ tool: 'grab', usable: false, reason: 'no-cheeks', ms: 0.3 }] }, developer: true });
    const overflow = await page.evaluate(() => ({ page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      wide: [...document.querySelectorAll<HTMLElement>('#soft-layer-setting *')].filter(el => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map(el => el.tagName + '#' + el.id) }));
    assert.deepEqual(overflow, { page: 0, wide: [] }, `${scheme} ${language} at 320 px`);
  }, 320, scheme);
});

test('the keyboard reaches every control, in reading order', { skip }, () => withPage(async page => {
  const base = defaultDeformSettings(), tools = Object.fromEntries(DEFORM_TOOLS.map(tool => [tool, { ...base.tools[tool], enabled: true }])) as typeof base.tools;
  await mount(page, { settings: { ...base, enabled: true, tools }, developer: true });
  const reached: string[] = [];
  await page.locator('#soft-layer-enabled').focus();
  const wanted = ['soft-layer-enabled', 'soft-layer-try', 'soft-layer-feel', 
    ...DEFORM_TOOLS.flatMap(tool => ['enabled', 'amount', ...(SOFT_TOOL_TEXT[tool].rebound ? ['rebound'] : []), ...(SOFT_TOOL_TEXT[tool].breath ? ['breath'] : []), 'try'].map(part => `soft-tool-${tool}-${part}`)), 'soft-layer-reset', 'soft-layer-lab', 'channel-gate-touch-soft'];
  for (let i = 0; i < wanted.length; i++) { reached.push(await page.evaluate(() => document.activeElement?.id ?? '')); await page.keyboard.press('Tab'); }
  assert.deepEqual(reached, wanted, 'one Tab at a time: every control, in the order a person reads');
}));

test('the style sheet has no colour of its own: tokens only', () => {
  const css = readFileSync(path.join(tests, '..', 'src', 'settings', 'soft-layer.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(css.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g) ?? [], []);
  assert.ok(/var\(--sh-/.test(css));
});
