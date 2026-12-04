// no-pet-ok-file: names the existing element ids (pet-toolbar, pet-status ...) and the `pet` page handle of the small companion window that the scripts pass in
// I-264 (2026-11-30): the one place the smoke scripts learn the layout of the two windows.
//
// The control window shows ONE section at a time (src/settings/panel-registry.ts), the small window keeps its less-used buttons in the
// 「更多」 panel and its senses in the strip at the top right (src/stage/window-controls/). A script never clicks a hidden element and never
// knows which section holds a control: it asks one of the helpers below. The next layout change should only touch THIS file.
//
// Control window
//   openControl(page, id)            open the section that holds element `id` (an old leaf target such as 'privacy-window', or any element id
//                                    inside a section, such as 'pet-visible'). It clicks the app's own hidden address book
//                                    (`#control-navigation`, the old leaf tree), so the app's own navigation code does the work. Throws when no
//                                    section makes the element visible.
//   openChat(page)                   the control window opens on the home page; make the chat the visible panel (re-export of openChatPanel).
//   readControl(page, id)            read an element's state WITHOUT clicking: { exists, visible, checked, value, text, disabled, pressed }.
//   openHeaderMenu / closeHeaderMenu the header's 「…」 menu (#top-more-toggle, #top-more-menu).
//   revealWholePanel(page, tab)      take the one-section focus off an old panel (class `panel-off`) so a script that drives many controls of one
//                                    old page can find them all. A test convenience; it does not click anything.
// Small window
//   openMoreMenu / closeMoreMenu     the 「更多」 panel (#ub-more, #ub-more-panel).
//   showSenseStrip(pet)              bring the sense strip up (it appears when the mouse is near; the strip holds camera, screen, watch, listen).
//   petControl(pet, id)              a locator for a small-window button, after making it reachable: opens 「更多」 for the buttons that live in
//                                    it, shows the strip for those in the strip. Never clicks the button itself.
//   foldAll(pet)                     「收起这排按钮」 (a click on her brings the bar back).
import { openChatPanel } from './control-navigation.mjs';

export { openChatPanel as openChat };

const FIXED_ID = /^[A-Za-z][A-Za-z0-9_-]*$/;
const fixedId = id => { const value = String(id).replace(/^#/, ''); if (!FIXED_ID.test(value)) throw new Error(`Not a fixed element id: ${id}`); return value; };
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Is the element drawn: it has a box, nothing above it is put away by the one-section view or `hidden`, and it is not display/visibility none. Runs in the page. */
const VISIBLE_IN_PAGE = `(element) => {
  if (!element || element.getClientRects().length === 0) return false;
  if (element.closest('.panel-off, [hidden]')) return false;
  const style = getComputedStyle(element);
  return style.visibility !== 'hidden' && style.display !== 'none';
}`;

/** Read one element's state without touching it. Works for any element in either window. */
export async function readControl(page, id) {
  const value = fixedId(id);
  return page.evaluate(({ value, visibleSource }) => {
    const element = document.getElementById(value);
    if (!element) return { exists: false, visible: false };
    const visible = (0, eval)(visibleSource)(element);
    return { exists: true, visible, checked: 'checked' in element ? element.checked : null, value: 'value' in element ? element.value : null,
      text: element.textContent, disabled: 'disabled' in element ? element.disabled : null,
      pressed: element.getAttribute('aria-pressed'), expanded: element.getAttribute('aria-expanded') };
  }, { value, visibleSource: VISIBLE_IN_PAGE });
}

/**
 * Open the control-window section that holds element `id`. First the hidden leaf whose target is `id`, then the other leaves of `options.tab`
 * (an old page id such as 'privacy'), then every leaf, until the element is drawn. Opening a section only changes what is shown.
 */
export async function openControl(page, id, { tab, timeout = 20_000 } = {}) {
  const value = fixedId(id);
  await page.locator('#control-navigation').first().waitFor({ state: 'attached', timeout });
  const found = await page.evaluate(async ({ value, tab, visibleSource, timeout }) => {
    const visible = (0, eval)(visibleSource);
    const drawn = () => visible(document.getElementById(value));
    if (drawn()) return { opened: 'already' };
    const leaves = [...document.querySelectorAll('#control-navigation button[data-nav-page][data-nav-target]')];
    const rank = leaf => leaf.dataset.navTarget === value ? 0 : (tab && leaf.dataset.navPage === tab ? 1 : 2);
    const ordered = leaves.map((leaf, index) => ({ leaf, index })).sort((a, b) => rank(a.leaf) - rank(b.leaf) || a.index - b.index);
    const deadline = Date.now() + timeout;
    for (const { leaf } of ordered) {
      if (Date.now() > deadline) break;
      leaf.click();
      for (let wait = 0; wait < 8; wait++) { await new Promise(resolve => setTimeout(resolve, 25)); if (drawn()) return { opened: `${leaf.dataset.navPage}/${leaf.dataset.navTarget}` }; }
    }
    return { opened: null };
  }, { value, tab, visibleSource: VISIBLE_IN_PAGE, timeout });
  if (!found.opened) throw new Error(`No section of the control window shows #${value}${tab ? ` (tab ${tab})` : ''}`);
  return found.opened;
}

/** Take the one-section view off an old panel: everything the panel holds can be found again. Does not click anything. */
export async function revealWholePanel(page, tab) {
  const panel = fixedId(`tab-${tab}`);
  await page.evaluate(id => { const root = document.getElementById(id); root?.querySelectorAll('.panel-off').forEach(node => node.classList.remove('panel-off')); }, panel);
}

export async function openHeaderMenu(page) {
  if (!(await readControl(page, 'top-more-menu')).visible) await page.locator('#top-more-toggle').click();
  await page.waitForFunction(() => { const menu = document.getElementById('top-more-menu'); return !!menu && !menu.hidden; });
}
export async function closeHeaderMenu(page) {
  if ((await readControl(page, 'top-more-menu')).visible) await page.locator('#top-more-toggle').click();
  await page.waitForFunction(() => { const menu = document.getElementById('top-more-menu'); return !menu || menu.hidden; });
}

export async function openMoreMenu(pet) {
  const open = () => pet.evaluate(() => { const panel = document.getElementById('ub-more-panel'); return !!panel && !panel.hidden; });
  if (!(await open())) { await showSenseStrip(pet); await pet.locator('#ub-more').click(); } // the key is part of the strip, which only answers while the pointer is near
  await pet.waitForFunction(() => { const panel = document.getElementById('ub-more-panel'); return !!panel && !panel.hidden; });
}
export async function closeMoreMenu(pet) {
  const open = await pet.evaluate(() => { const panel = document.getElementById('ub-more-panel'); return !!panel && !panel.hidden; });
  if (open) { await showSenseStrip(pet); await pet.locator('#ub-more').click(); }
  await pet.waitForFunction(() => { const panel = document.getElementById('ub-more-panel'); return !panel || panel.hidden; });
}

/** The strip appears while the pointer is near it; leave the mouse on the 「更多」 key, which is always part of it. */
export async function showSenseStrip(pet, { timeout = 10_000 } = {}) {
  const box = await pet.locator('#ub-more').boundingBox();
  if (!box) throw new Error('The 「更多」 key has no box: the small window is not in the new interface');
  await pet.mouse.move(10, 10);
  await pet.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await pet.waitForFunction(() => document.getElementById('pet-toolbar')?.classList.contains('is-visible'), null, { timeout });
}

/** A button of the small window made reachable and returned as a locator. Buttons inside 「更多」 open it, strip buttons bring the strip up. */
export async function petControl(pet, id) {
  const value = fixedId(id);
  const place = await pet.evaluate(value => {
    const element = document.getElementById(value);
    if (!element) return 'missing';
    if (element.closest('#ub-more-panel')) return 'more';
    if (element.closest('#ub-sense-bar')) return 'strip';
    return 'other';
  }, value);
  if (place === 'missing') throw new Error(`The small window has no #${value}`);
  if (place === 'more') await openMoreMenu(pet);
  else if (place === 'strip') await showSenseStrip(pet);
  return pet.locator(`#${value}`);
}

/** 「收起这排按钮」: the strip, the talk bar and the panels go away, only she stays. */
export async function foldAll(pet) { await (await petControl(pet, 'ub-fold-all')).click(); }
