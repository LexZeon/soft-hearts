// no-pet-ok-file: the small window's class names carry the old word
/**
 * Keyboard only (docs/claude/2026-12-27-keys-english.md): what is taken away hands the focus back (src/foundation/focus-back.ts) and never takes
 * it from somewhere else; a folded setting card holds no Tab stop; the small window's bar is walked in the order it is seen.
 */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { testBrowser } from './helpers/test-browser';
import { smallChatPage, CARDS } from './helpers/small-chat-page';

const browser = await testBrowser();
after(() => browser?.close());
const skip = browser ? false : 'neither Edge nor Playwright Chromium could start on this machine';

const SETUP = `${CARDS}
import { SafetyCard } from '../src/safety/SafetyCard';
import { SourcePopup } from '../src/foundation/source-menu';
import { MoreMenu } from '../src/stage/window-controls/more-menu';
import { focusBack } from '../src/foundation/focus-back';
import { keepFocusInView } from '../src/foundation/focus-in-view';
import { ReplyReader } from '../src/brain/ReplyReader';
import { CameraSharingPanel } from '../src/senses/CameraSharingPanel';
import { UserProfilePanel } from '../src/memory/UserProfilePanel';
import { renderPet } from '../src/stage/PetUI';
const add = (html: string) => { const box = document.createElement('div'); box.innerHTML = html; document.body.append(...box.children); };
const by = (id: string) => document.getElementById(id) as any;
w.focusBackFor = focusBack;
w.opener = () => add('<button id="opener">open</button><button id="ub-more">more</button><button id="elsewhere">other</button>');
w.safety = () => { w.opener(); let tell: any; new SafetyCard(document, { changed: (cb: any) => { tell = cb; return () => {}; }, get: async () => ({ open: true, id: 'c', region: 'US' }), answer: async () => null as any }, 'pet');
  w.tell = (open: boolean) => tell({ open, id: 'c', region: 'US' }); };
w.takeAway = () => { const offers = new TakeMeThereOffers({ go: async () => false, ...ports }); offers.present({ kind: 'take-me-there', version: 1, offerId: 'o', destination: 'claude-assistant', state: 'open' }); };
w.sources = () => { w.opener(); const popup = new SourcePopup(document); w.popup = popup; popup.open(by('opener'), { kind: 'screen', title: 't', items: [{ id: 'a', label: 'a', checked: true }] }, () => {}); };
w.more = () => { add('<button id="ub-more">more</button><div id="panel"><button id="inside">x</button></div>');
  w.menu = new MoreMenu({ panel: by('panel'), button: by('ub-more') }, { closing: () => focusBack(by('panel'), by('ub-more')) }); w.menu.open(); };
w.reader = () => { add('<div id="folded" hidden><button id="read">read</button></div><button id="ub-more">more</button><dialog id="dlg"><button id="shut">close</button><div id="body" tabindex="0"></div><p id="status"></p></dialog>');
  const reader = new ReplyReader(by('dlg'), by('body'), by('read'), by('shut'), by('status')); reader.update('words', false); reader.open(); };
w.camera = () => { w.opener(); add('<section id="cam"></section>'); const panel = new CameraSharingPanel(by('cam'), by('opener'), { set: async () => ({}) as any, explain: () => {}, error: () => {} }); w.panel = panel; panel.open(); };
w.profile = () => { add('<div id="tab-chat"><button>chat</button></div><button id="opener">profile</button><section id="profile" class="user-profile-panel" hidden></section>');
  w.panel = new UserProfilePanel(by('profile'), by('opener'), { onUserProfileChanged: () => () => {}, getUserProfile: async () => null } as any, () => {}); w.panel.open(); };
w.long = () => { add('<div id="long" style="position:fixed;inset:0;overflow:auto"><div style="height:55vh"></div><button id="first">a</button><div style="height:260px"></div><button id="held">b</button><div style="height:900px"></div></div>'); keepFocusInView(window); };
w.bar = () => { const app = document.createElement('div'); app.id = 'app'; document.body.replaceChildren(app); renderPet(app); document.querySelector('.pet-chat')!.classList.add('ub-bar', 'is-visible');
  const call = document.createElement('button'); call.className = 'voice-call-button'; call.textContent = 'call'; by('voice-action-slot').append(call); };
`;
const open = browser ? await smallChatPage(SETUP) : null;

async function on(run: string, check: (page: Page) => Promise<void>, width = 400) {
  const page = await open!(browser!, width, 560);
  try { await page.evaluate(run); await check(page); } finally { await page.close(); }
}
const at = (page: Page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);

test('the safety card: closed with the focus on it, the talk box takes it; a focus elsewhere stays', { skip }, async () => {
  await on('window.safety()', async page => {
    await page.focus('.safety-card-close');
    await page.keyboard.press('Enter');
    assert.equal(await at(page), 'chat-input');
  });
  await on('window.safety()', async page => {
    await page.waitForSelector('.safety-card');
    await page.focus('#elsewhere');
    await page.evaluate('window.tell(false)');
    assert.equal(await at(page), 'elsewhere');
  });
});
test('a focus the user has moved on since is not taken back', { skip }, async () => {
  await on('window.more()', async page => {
    await page.focus('#inside');
    await page.evaluate('window.back = focusBackFor(document.getElementById("panel")); document.body.insertAdjacentHTML("beforeend", "<input id=later>"); document.getElementById("later").focus(); window.back()');
    assert.equal(await at(page), 'later');
  });
});
test('the safety card drawn again keeps the focus on its button', { skip }, async () => {
  await on('window.safety()', async page => {
    await page.focus('.safety-card-close');
    await page.evaluate('window.tell(true)');
    assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.safetyCardAnswer), 'close');
  });
});
test('take-me-there and file note that go away hand the focus to the talk box', { skip }, async () => {
  await on('window.takeAway()', async page => {
    await page.focus('.take-me-there button');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.take-me-there', { state: 'detached' });
    assert.equal(await at(page), 'chat-input');
  });
});
test('a setting card that is answered: focus to the talk box, and the folded card holds no Tab stop', { skip }, async () => {
  await on('window.setting()', async page => {
    await page.locator('.chat-setting-card__actions button').last().focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.chat-setting-card__result');
    assert.equal(await at(page), 'chat-input');
    await page.waitForTimeout(800); // the fold
    for (let step = 0; step < 6; step++) {
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.evaluate(() => !!document.activeElement?.closest('.chat-setting-card__fold')), false);
    }
  });
});
test('a source list whose button is out of sight hands the focus to 「更多」; with the button in sight, to the button', { skip }, async () => {
  await on('window.sources()', async page => {
    await page.evaluate(() => { document.getElementById('opener')!.hidden = true; });
    await page.keyboard.press('Escape');
    assert.equal(await at(page), 'ub-more');
  });
  await on('window.sources()', async page => {
    await page.keyboard.press('Escape');
    assert.equal(await at(page), 'opener');
  });
});
test('「更多」, the full-reply reader and the camera panel put the focus back', { skip }, async () => {
  await on('window.more()', async page => {
    await page.focus('#inside');
    await page.evaluate('window.menu.close()');
    assert.equal(await at(page), 'ub-more');
  });
  await on('window.reader()', async page => {
    await page.focus('#shut');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.activeElement?.id === 'ub-more', undefined, { timeout: 60_000, polling: 50 }); // a dialog says it closed with the next frame drawn, and a busy computer draws late
    assert.equal(await at(page), 'ub-more');
  });
  await on('window.camera()', async page => {
    await page.locator('#cam input').first().focus();
    await page.evaluate('window.panel.close()');
    assert.equal(await at(page), 'opener');
  });
});
test('the profile: closed by its own button or Esc, the focus returns; the covered chat page takes no Tab in a narrow window only', { skip }, async () => {
  for (const key of ['Enter', 'Escape']) await on('window.profile()', async page => {
    assert.equal(await page.evaluate(() => document.getElementById('tab-chat')!.inert), true);
    await page.locator('#profile header button').focus();
    await page.keyboard.press(key);
    assert.equal(await at(page), 'opener');
    assert.equal(await page.evaluate(() => document.getElementById('tab-chat')!.inert), false);
  }, 960);
  await on('window.profile()', async page => { assert.equal(await page.evaluate(() => document.getElementById('tab-chat')!.inert), false); }, 1280);
});
test('the small window bar: Tab goes left to right, as it is seen', { skip }, async () => {
  await on('window.bar()', async page => {
    const lefts = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.pet-chat :is(textarea, button)')]
      .filter(node => node.getClientRects().length).map(node => node.getBoundingClientRect().x));
    assert.ok(lefts.length >= 3);
    assert.deepEqual(lefts, [...lefts].sort((a, b) => a - b));
  });
});
test('a window made smaller keeps the control the keyboard is on in sight, and does not scroll for one the mouse chose', { skip }, async () => {
  const seen = (page: Page) => page.evaluate(() => { const box = document.getElementById('held')!.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; });
  const settled = (page: Page) => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  await on('window.long()', async page => {
    await page.setViewportSize({ width: 1000, height: 1000 });
    await page.locator('#first').focus();
    await page.keyboard.press('Tab');
    assert.equal(await at(page), 'held');
    await page.setViewportSize({ width: 1000, height: 400 });
    await settled(page);
    assert.equal(await at(page), 'held');
    assert.equal(await seen(page), true);
  });
  await on('window.long()', async page => {
    await page.setViewportSize({ width: 1000, height: 1000 });
    await page.locator('#held').click();
    await page.setViewportSize({ width: 1000, height: 400 });
    await settled(page);
    assert.equal(await page.evaluate(() => document.getElementById('long')!.scrollTop), 0);
  });
});
