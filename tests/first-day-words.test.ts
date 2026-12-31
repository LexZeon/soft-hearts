// no-pet-ok-file: the small window's class names carry the old word
// Six small things a first-time user could not read (2026-12-30, walk of the first day): a page with no title, a line of hers
// that did not say where to go, a drawer that only its own focus could close, three English leftovers, a sentence about builds
// the user does not have, and a small-window row with no ground behind its words.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { testBrowser } from './helpers/test-browser';
import { smallChatPage } from './helpers/small-chat-page';
import { genericOutageLine } from '../shared/brain/chat-availability';
import { outageLinesPrompt } from '../electron/brain/outage-lines';
import { setUiLanguage, t } from '../shared/foundation/ui-language';
import { VOICE_CALL_TEXT } from '../shared/voice/voice-call';

const inEnglish = (work: () => void) => { setUiLanguage('en'); try { work(); } finally { setUiLanguage('zh-CN'); } };

test('her line for a sign-in, a missing Claude Code or a blocked connection names the place that is on screen', () => {
  for (const kind of ['login-expired', 'not-found', 'certificate'] as const) {
    const zh = genericOutageLine(kind);
    assert.match(zh, /「控制窗口」的「需要处理」/, kind);
    inEnglish(() => {
      assert.match(genericOutageLine(kind), /“Needs attention” in the control window/, kind);
      assert.doesNotMatch(genericOutageLine(kind), /[一-鿿]/, kind);
    });
  }
  const prompt = outageLinesPrompt('角色');
  assert.match(prompt, /控制窗口/);
  assert.match(prompt, /需要处理/);
});

test('English: the menu key starts with a capital and the call hint does not speak of a key nobody was told about', () => {
  assert.doesNotMatch(VOICE_CALL_TEXT.title, /按 T/);
  inEnglish(() => {
    assert.equal(t('控制窗口'), 'Control window');
    const hint = t(VOICE_CALL_TEXT.title);
    assert.doesNotMatch(hint, /[一-鿿]/);
    assert.doesNotMatch(hint, /T key/);
  });
});

const browser = await testBrowser();
after(async () => { await browser?.close(); });
const skip = browser ? false : 'no headless browser on this machine';

const SETUP = `
import { UserProfilePanel } from '../src/memory/UserProfilePanel';
import { PoseSensingPanel } from '../src/senses/PoseSensingPanel';
import { ChannelGatesPanel } from '../src/settings/channel-gates-panel';
import { renderControls } from '../src/settings/layout';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { channelGatesView } from '../shared/foundation/channel-defaults';
const w = window as any;
const add = (html: string) => { const box = document.createElement('div'); box.innerHTML = html; document.body.append(...box.children); };
const by = (id: string) => document.getElementById(id) as any;
w.profile = () => { add('<button id="elsewhere">other</button><button id="opener">profile</button><section id="profile" class="user-profile-panel" hidden></section>');
  w.panel = new UserProfilePanel(by('profile'), by('opener'), { onUserProfileChanged: () => () => {}, getUserProfile: async () => null } as any, () => {}); w.panel.open(); };
w.pose = (language: any) => { setUiLanguage(language); add('<div id="pose"></div>');
  const view = { phase: 'idle', prompt: false, downloadBytes: 1, installedBytes: 0, progress: null, route: null, level: null, componentVersion: 1, notice: '' };
  new PoseSensingPanel(by('pose'), { get: async () => view, changed: () => () => {} } as any); };
w.gates = (language: any) => { setUiLanguage(language); add('<div id="gates"></div>');
  new ChannelGatesPanel(by('gates'), { get: async () => channelGatesView(null, 'stable'), set: async () => channelGatesView(null, 'stable') }); };
w.data = (language: any) => { setUiLanguage(language); const app = document.createElement('div'); app.id = 'full'; document.body.append(app); renderControls(app); };
w.command = () => { document.querySelector('.pet-chat')!.insertAdjacentHTML('beforeend', '<section id="row"><div class="message-body">声音小一点</div><div class="message-body"></div><div class="companion-command-choices"><span class="companion-command-choices__prompt">?</span><button type="button">70%</button></div></section>'); };
`;
const open = browser ? await smallChatPage(SETUP) : null;
async function on(run: string, check: (page: Page) => Promise<void>, width = 500, height = 700) {
  const page = await open!(browser!, width, height);
  try { await page.evaluate(run); await check(page); } finally { await page.close(); }
}

test('the sensing page has its title, in both languages', { skip }, async () => {
  for (const [language, title] of [['zh-CN', '姿态与视线感知'], ['en', 'Posture and gaze sensing']]) await on(`window.pose('${language}')`, async page => {
    await page.waitForSelector('#pose h3', { state: 'attached', timeout: 5000 });
    assert.equal(await page.locator('#pose h3').first().textContent(), title);
  });
});

test('the profile drawer: Esc closes it wherever the focus is, and its 关闭 stays in sight when scrolled', { skip }, async () => {
  await on('window.profile()', async page => {
    await page.focus('#elsewhere');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.getElementById('profile')!.hidden), true);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'elsewhere', 'a focus elsewhere stays');
  });
  await on('window.profile()', async page => {
    await page.evaluate(() => { const panel = document.getElementById('profile')!; panel.insertAdjacentHTML('beforeend', '<div style="height:2000px"></div>'); panel.scrollTop = 900; });
    const seen = await page.evaluate(() => {
      const panel = document.getElementById('profile')!, button = panel.querySelector('header button')!;
      const box = button.getBoundingClientRect();
      return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === button && box.top >= panel.getBoundingClientRect().top;
    });
    assert.equal(seen, true);
  });
});

test('Esc with a dialog open closes only the dialog', { skip }, async () => {
  await on('window.profile()', async page => {
    await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<dialog id="dlg"><button>x</button></dialog>'); (document.getElementById('dlg') as HTMLDialogElement).showModal(); });
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.getElementById('profile')!.hidden), false);
  });
});

test('the trial page and the data page say nothing about builds or providers the user does not have', { skip }, async () => {
  for (const language of ['zh-CN', 'en']) {
    await on(`window.gates('${language}')`, async page => {
      const text = await page.locator('#gates').innerText();
      assert.doesNotMatch(text, /稳定版|开发版|stable version|development version/);
    });
    await on(`window.data('${language}')`, async page => {
      const text = await page.locator('#privacy-data .hint').first().textContent() ?? '';
      assert.doesNotMatch(text, /远程服务|Remote providers/);
      assert.match(text, /Claude/);
      if (language === 'en') assert.doesNotMatch(text, /[一-鿿]/);
    });
  }
});

test('the small window: a settings question under the talk box has a ground behind its words, like the other cards', { skip }, async () => {
  await on('window.command()', async page => {
    const style = await page.evaluate(() => { const css = getComputedStyle(document.getElementById('row')!); return { ground: css.backgroundColor, border: css.borderTopWidth }; });
    assert.notEqual(style.ground, 'rgba(0, 0, 0, 0)');
    assert.equal(style.border, '1px');
  });
});
