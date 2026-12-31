// no-pet-ok-file: lays out the small window's own page, whose ids and class names keep the old word
/**
 * I-313, after the review: a call while the help card is up in her small window, laid out in headless Edge (skips when no browser starts). The hang-up
 * and stop keys, what the call has to say above the bar, and the window's notices are all in sight and can be pressed; so are the card's own buttons.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { testBrowser } from './helpers/test-browser';

const tests = path.dirname(fileURLToPath(import.meta.url)), browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';
const PAGE = `import '../src/settings/style.css'; import '../src/stage/pet.css'; import '../src/safety/safety-card.css'; import '../src/stage/window-controls/window-controls.css'; import '../src/stage/window-controls/window-panels.css';
  import { renderPet } from '../src/stage/PetUI'; import { mountBottomBar } from '../src/stage/window-controls/bottom-bar'; import { mountHintAbove } from '../src/wiring/window-panels-wiring';
  import { CallDeviceBar } from '../src/voice/voice-call/call-devices-card'; import { SafetyCard } from '../src/safety/SafetyCard';
  const w = window as any, $ = (id: string) => document.getElementById(id) as any; document.documentElement.classList.add('pet-root'); document.body.classList.add('pet-mode'); renderPet($('app'));
  mountBottomBar({ bar: document.querySelector('.pet-chat')!, input: $('chat-input'), form: $('chat-form') }, () => ({ base: '和她说话…', first: '在这里和她说话', waiting: '等待麦克风就绪…', listening: '通话中 · 在听', her: '通话中 · 她在说话' }), null);
  const slot = $('voice-action-slot'), hang = document.createElement('button'); hang.className = 'voice-call-button is-on'; slot.append(hang); w.call = new CallDeviceBar(slot); mountHintAbove();
  document.querySelector('.pet-chat')!.classList.add('is-visible'); $('send-chat').classList.add('hidden'); $('stop-chat').classList.remove('hidden');
  w.level = (on: boolean) => { $('pet-voice-state').textContent = on ? '音量偏低，请靠近麦克风' : ''; $('pet-voice-state').classList.toggle('hidden', !on); };
  w.notice = (on: boolean) => { $('toast').textContent = '麦克风没有声音，请看看设置里选的是哪一个'; $('toast').classList.toggle('show', on); };
  w.card = new SafetyCard(document, { changed: run => { w.push = run; return () => {}; }, get: async () => ({ open: true, id: 'c1', region: 'US' }), answer: async () => ({ open: false, id: 'c1', region: 'US' }) }, 'pet');`;
const code = browser ? await (async () => {
  const made = await build({ stdin: { contents: PAGE, resolveDir: tests, loader: 'ts' }, bundle: true, write: false, format: 'iife', platform: 'browser', outdir: path.join(os.tmpdir(), 'soft-help-card-call'), logLevel: 'silent', loader: { '.svg': 'text', '.png': 'dataurl' },
    plugins: [{ name: 'no physics here', setup: b => { b.onResolve({ filter: /ammo\.wasm/ }, one => ({ path: one.path, namespace: 'none' })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export default ""' })); } }] });
  const file = (end: string) => made.outputFiles.find(one => one.path.endsWith(end))?.text ?? ''; return { js: file('.js'), css: file('.css') };
})() : null;
/** Which of these is not in front all over: looked at in its middle and near its four corners. A notice lets clicks through, so it is made to take them for the look. */
const COVERED = (names: string[]) => names.filter(name => {
  const node = document.querySelector<HTMLElement>(name)!, box = node.getBoundingClientRect(), was = node.style.pointerEvents; node.style.pointerEvents = 'auto';
  const free = box.width > 0 && [[0.5, 0.5], [0.1, 0.2], [0.9, 0.2], [0.1, 0.8], [0.9, 0.8]].every(([x, y]) => { const top = document.elementFromPoint(box.x + box.width * x!, box.y + box.height * y!); return !!top && (top === node || node.contains(top)); });
  node.style.pointerEvents = was; return !free;
});
const KEYS = ['.voice-call-button', '#stop-chat', '#chat-input', '[data-safety-card-answer=safe]', '[data-safety-card-answer=close]'];

for (const [width, height] of [[400, 560], [300, 420]] as const) test(`在小窗 ${width}×${height} 里开着求助卡打电话：挂断、停止、她旁边那行提示、弹出的提示条都不被卡盖住`, { skip }, async () => {
  const page = await browser!.newPage({ viewport: { width, height } });
  try {
    await page.setContent(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${code!.css} * { transition: none !important; }</style></head><body><div id="app"></div></body></html>`);
    await page.addScriptTag({ content: code!.js }); await page.locator('.safety-card').waitFor();
    const settled = async (names: string[], when: string) => { await page.waitForTimeout(120); assert.deepEqual(await page.evaluate(COVERED, names), [], when); }; // pause-ok: the observers answer after a frame
    await settled(KEYS, '没有提示时');
    await page.evaluate(() => (window as any).level(true)); await settled([...KEYS, '#pet-voice-state'], '音量偏低那一行');
    assert.ok(await page.evaluate(() => innerHeight - document.querySelector('.safety-card')!.getBoundingClientRect().bottom) <= 106, '一行的提示不把卡顶到她脸上');
    await page.evaluate(() => { (window as any).level(false); (window as any).call.card('听到你换成了耳机，要不要把声音和麦克风都换过去？', () => {}); }); await settled([...KEYS, '.voice-call-devices', '.voice-call-devices button'], '通话里要你回答的一问');
    // The question's every answer, not only its first: 换、不换、以后再说 are each in sight, and a press of the mouse there is that answer.
    const choices = page.locator('.voice-call-devices button'), said = () => page.evaluate(() => (window as any).said); assert.equal(await choices.count(), 3);
    await page.evaluate(() => { const w = window as any; w.said = []; w.call.card('听到你换成了耳机，要不要把声音和麦克风都换过去？', (value: string) => { w.said.push(value); }); document.querySelectorAll('.voice-call-devices button').forEach((node, i) => { node.id = `choice-${i}`; }); });
    await settled(['#choice-0', '#choice-1', '#choice-2'], '换、不换、以后再说');
    for (let i = 0; i < 3; i++) { const box = (await choices.nth(i).boundingBox())!; await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); }
    assert.deepEqual(await said(), ['yes', 'no', 'later']);
    await page.evaluate(() => (window as any).notice(true)); await settled([...KEYS, '.voice-call-devices', '#choice-1', '#choice-2', '#toast'], '再来一条提示');
    assert.ok(await page.evaluate(() => document.querySelector('#toast')!.getBoundingClientRect().bottom <= document.querySelector('.safety-card')!.getBoundingClientRect().top + 1 || document.querySelector('#toast')!.getBoundingClientRect().top <= 65), '提示条在卡的上面，不压着卡上的电话和按钮');
    await page.locator('.safety-card-others summary').click(); await settled([...KEYS, '.voice-call-devices', '#toast'], '展开其他地区');
    await page.locator('[data-safety-card-answer=close]').click(); await page.evaluate(() => (window as any).call.clear()); await page.waitForTimeout(120); // pause-ok: as above
    assert.equal(await page.locator('#toast').evaluate(node => Math.round(innerHeight - node.getBoundingClientRect().bottom)), 90, '卡走了，提示条回到原来的地方');
  } finally { await page.close(); }
});
