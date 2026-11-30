// no-pet-ok-file: names the existing element ids and class names of the small window (pet-look-screen, ub-more-panel, ...), which keep their old names
// I-259 round 3 (docs/claude/2026-11-28-i259-round2.md, 「收尾」): the talk bar in a narrow window. The talk box keeps a usable width; the look
// keys fold into 「更多」 by importance; the phone and send keys never fold (they shrink); the placeholder takes a wording that fits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_ON, smallWindow } from './helpers/i259-small-window';
import { LOOK_KEYS, MIN_TALK_PX, NarrowBar, SLOT, fitText, planBar, textWidth, type LookKey } from '../src/stage/window-controls/narrow-bar';
import { NarrowFold } from '../src/stage/window-controls/narrow-fold';
import { barPlaceholder, mountBottomBar, type BarTexts } from '../src/stage/window-controls/bottom-bar';
import { SHORTER_BAR_WORDS } from '../src/stage/window-controls/texts';

const strip = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const panelsCss = strip('../src/stage/window-controls/window-panels.css');
const barCss = strip('../src/stage/window-controls/window-controls.css');
const petCss = strip('../src/stage/pet.css');

const NAMES: Record<string, string> = { 'pet-look-screen': '给她看看屏幕', 'pet-look-me': '让她看看我' };
const both: LookKey[] = [{ id: 'pet-look-screen', importance: 1, shown: true }, { id: 'pet-look-me', importance: 2, shown: true }];
const only = (id: string): LookKey[] => both.map(key => ({ ...key, shown: key.id === id }));
const none: LookKey[] = both.map(key => ({ ...key, shown: false }));

test('talk bar plan: a usual window folds nothing; a narrow one folds the look keys, the less important first', () => {
  assert.deepEqual(planBar(376, both), { folded: [], compact: false, talk: 376 - 80 - 68 }, 'a 400 px window holds everything');
  assert.deepEqual(planBar(204, both).folded, ['pet-look-me'], 'room for one: 「让她看看我」 goes, 「给她看看屏幕」 stays');
  assert.equal(planBar(204, both).talk, 204 - 80 - 34);
  assert.deepEqual(planBar(184, both).folded, ['pet-look-me', 'pet-look-screen'], 'a 200 px window: both go');
  assert.equal(planBar(184, both).talk, 104);
  assert.equal(planBar(184, both).compact, false, 'the phone and send keys keep their size while the box has room');
});

test('talk bar plan: below what folding can give, the phone and send keys shrink; they never fold', () => {
  const plan = planBar(134, both); // a 150 px window
  assert.deepEqual(plan.folded, ['pet-look-me', 'pet-look-screen']);
  assert.equal(plan.compact, true);
  assert.ok(plan.talk >= MIN_TALK_PX, `the box keeps ${plan.talk} px`);
  assert.ok(![...plan.folded].some(id => /send|call|phone|stop/.test(id)), 'only look keys are ever folded');
  assert.equal(planBar(154, none).compact, true, 'even with no look key a 170 px window needs the small keys (80 + 76 > 154)');
  assert.equal(planBar(156, none).compact, false, 'and 172 px does not');
  const hopeless = planBar(100, both);
  assert.equal(hopeless.compact, true); assert.ok(hopeless.talk > 0, 'under 150 px the box gets what is left, and the plan says it honestly');
});

test('talk bar plan: the box is at least MIN_TALK_PX at every width from 150 px up, whichever look keys are showing', () => {
  for (const set of [both, only('pet-look-screen'), only('pet-look-me'), none]) {
    for (let window = 150; window <= 500; window++) {
      const barWidth = window - (window <= 380 ? 16 : 24);
      const plan = planBar(barWidth, set);
      assert.ok(plan.talk >= MIN_TALK_PX, `window ${window}: the box has ${plan.talk}`);
      const spent = (plan.compact ? SLOT.phoneCompact + SLOT.sendCompact : SLOT.phone + SLOT.send) + (set.filter(key => key.shown).length - plan.folded.length) * SLOT.look;
      assert.ok(spent + plan.talk <= barWidth, `window ${window}: nothing overflows`);
    }
  }
  assert.equal(MIN_TALK_PX >= 72 && MIN_TALK_PX <= 84, true, 'about 80 px, about five Chinese characters at 12 px with their padding');
});

test('talk bar plan: a key that is not shown needs no room and never folds', () => {
  assert.deepEqual(planBar(184, only('pet-look-me')).folded, ['pet-look-me'], 'one look key on a 200 px window: 80 + 34 + 76 > 184');
  assert.deepEqual(planBar(200, only('pet-look-screen')).folded, [], 'it fits at 216 px');
  assert.deepEqual(planBar(10, none).folded, []);
  assert.deepEqual(LOOK_KEYS.map(key => key.id), ['pet-look-screen', 'pet-look-me']);
  assert.ok(LOOK_KEYS[1].importance > LOOK_KEYS[0].importance, 'a bigger number folds first, as the registry\'s order does');
});

test('the numbers the plan uses are the stylesheet\'s numbers', () => {
  const find = (css: string, needle: RegExp) => css.split('}').find(block => needle.test(block))!;
  const sum = (width: number, rule: string) => { const [, right, , left] = rule.replace(/px/g, '').match(/margin:([\d ]+)/)![1].trim().split(/\s+/).map(Number); return width + right + left; };
  const phone = find(barCss, /\.voice-call-button\s*\{\s*grid-area:call/), look = find(barCss, /#pet-look-screen\s*\{/), send = find(barCss, /#send-chat, #stop-chat\) \{/);
  assert.equal(sum(30, phone), SLOT.phone); assert.equal(sum(30, look), SLOT.look); assert.equal(sum(30, send), SLOT.send);
  assert.match(petCss, /\.pet-chat button\s*\{\s*width:30px/, 'the 30 px those sums start from');
  const small = find(panelsCss, /ub-compact \.voice-action-slot \.voice-call-button/), smallSend = find(panelsCss, /ub-compact :is\(#send-chat/);
  assert.equal(sum(Number(small.match(/width:(\d+)px/)![1]), small), SLOT.phoneCompact);
  assert.equal(sum(Number(smallSend.match(/width:(\d+)px/)![1]), smallSend), SLOT.sendCompact);
  assert.match(panelsCss, new RegExp(`body\\.ub-narrow \\.pet-chat\\.ub-bar\\s*\\{\\s*grid-template-columns:auto minmax\\(${MIN_TALK_PX}px, 1fr\\) auto auto auto`), 'the grid itself keeps the box at its minimum');
});

test('text width estimate and fitting: a wording is chosen whole, the longest that fits, the shortest when none does', () => {
  assert.equal(textWidth('在这里和她说话', 12), Math.ceil(7 * 12 * 1.04));
  assert.ok(textWidth('abcd', 12) < textWidth('说话中说', 12), 'a Latin letter is narrower than a Chinese character');
  assert.ok(textWidth('Talk to her here', 12) > textWidth('Talk…', 12), 'and a longer English wording is wider');
  assert.equal(fitText(['在这里和她说话', '和她说话…', '说话…'], 200), '在这里和她说话');
  assert.equal(fitText(['在这里和她说话', '和她说话…', '说话…'], 70), '和她说话…');
  assert.equal(fitText(['在这里和她说话', '和她说话…', '说话…'], 40), '说话…');
  assert.equal(fitText(['在这里和她说话', '和她说话…', '说话…'], 5), '说话…', 'nothing fits: the shortest, never a cut');
  assert.equal(fitText(['在这里和她说话', '说话…'], Number.POSITIVE_INFINITY), '在这里和她说话', 'room unknown: the full words');
  assert.equal(fitText([], 100), '');
});

const texts: BarTexts = { base: '和她说话…', first: '在这里和她说话', waiting: '等待麦克风就绪…', listening: '通话中 · 在听', her: '通话中 · 她在说话', shorter: SHORTER_BAR_WORDS };
test('placeholder: with no room given it is exactly what it was; with a room, a wording that fits for every state', () => {
  assert.equal(barPlaceholder('off', true, texts), '在这里和她说话');
  assert.equal(barPlaceholder('listening', false, texts), '通话中 · 在听');
  const phases = [['off', true], ['off', false], ['waiting', false], ['listening', false], ['her', false]] as const;
  for (const [phase, first] of phases) {
    const chain = [barPlaceholder(phase, first, texts), ...Object.values(SHORTER_BAR_WORDS)].flat();
    for (let room = 20; room <= 160; room += 4) {
      const text = barPlaceholder(phase, first, texts, room);
      assert.ok(chain.includes(text), `${phase}/${room}: a whole wording`);
      const shortest = barPlaceholder(phase, first, texts, 1);
      if (text !== shortest) assert.ok(textWidth(text, 12) <= room, `${phase}/${room}: ${text} fits`);
    }
  }
  assert.equal(barPlaceholder('listening', false, texts, 60), '在听…', 'at 60 px the call status says 「在听…」, not 「通话中 · 」 cut off');
  assert.equal(barPlaceholder('off', true, texts, 88), '在这里和她说话', 'and the first-time words stay while they fit');
});

test('the bar re-reads its room: a box that gets narrow takes the short wording, and wide again the full one', t => {
  const w = smallWindow(t, { ...ALL_ON, narrowFold: false });
  const input = w.byId('chat-input') as unknown as HTMLTextAreaElement;
  let room = 200;
  const bar = mountBottomBar({ bar: w.byId('chat-form').parent as unknown as HTMLElement, input, form: w.byId('chat-form') as unknown as HTMLElement }, () => texts, null, () => room);
  assert.equal(input.placeholder, '在这里和她说话');
  room = 40; bar.refresh(); assert.equal(input.placeholder, '说话…');
  room = 200; bar.refresh(); assert.equal(input.placeholder, '在这里和她说话');
});

function barWindow(t: Parameters<typeof smallWindow>[0], width: number) {
  const w = smallWindow(t);
  const form = w.byId('chat-form');
  for (const key of LOOK_KEYS) { const button = w.document.createElement('button'); button.id = key.id; button.hidden = false; button.setAttribute('aria-label', NAMES[key.id]); form.append(button); } // LookButton names its key like this
  let barWidth = width;
  const bar = new NarrowBar({ doc: w.document as unknown as Document, barWidth: () => barWidth });
  let open = false;
  const fold = new NarrowFold({ doc: w.document as unknown as Document, viewport: () => barWidth + 16, moreOpen: () => open, after: () => bar.layout() });
  return { w, bar, fold, form, size: (next: number) => { barWidth = next; fold.layout(); }, more: (value: boolean) => { open = value; if (!value) fold.moreClosed(); } };
}
const where = (w: ReturnType<typeof smallWindow>, id: string) => w.byId(id).parent?.id || w.byId(id).parent?.className;

test('talk bar in the window: the look keys move into 「更多」 with their words and come home to the same place', t => {
  const { w, bar, form, size } = barWindow(t, 376);
  const before = form.children.map(node => node.id);
  size(376); assert.deepEqual(bar.folded, [], 'a usual window: nothing moves');
  size(184);
  assert.deepEqual([...bar.folded].sort(), ['pet-look-me', 'pet-look-screen']);
  assert.equal(where(w, 'pet-look-screen'), 'ub-more-panel');
  assert.equal(w.byId('pet-look-screen').querySelector('.ub-more-label')?.textContent, '给她看看屏幕', 'in 「更多」 a key carries its words');
  assert.equal(w.byId('pet-look-me').querySelector('.ub-more-label')?.textContent, '让她看看我');
  const panel = w.byId('ub-more-panel').children.map(node => node.id);
  assert.ok(panel.indexOf('pet-look-screen') < panel.indexOf('ub-fold-all') && panel.indexOf('pet-look-me') < panel.indexOf('ub-fold-all'), 'before 「收起这排按钮」');
  size(376);
  assert.deepEqual(form.children.map(node => node.id), before, 'back in the bar, in the order it was');
  assert.equal(w.byId('pet-look-screen').querySelector('.ub-more-label'), null);
  assert.equal(form.querySelectorAll('.ub-look-home').length, 0, 'no stand-in is left behind');
});

test('talk bar in the window: the key that is more important stays while there is room for one; a hidden key (its sense is off) needs nothing', t => {
  const { w, bar, size } = barWindow(t, 376);
  size(204); assert.deepEqual(bar.folded, ['pet-look-me']);
  assert.equal(where(w, 'pet-look-screen'), 'chat-form');
  w.byId('pet-look-screen').hidden = true; size(204); // the screen sense went off: its key goes with it and the other one has the room
  assert.deepEqual(bar.folded, [], 'the folded one is not needed in 「更多」 any more: room for the one that shows');
  assert.equal(where(w, 'pet-look-me'), 'chat-form');
  w.byId('pet-look-screen').hidden = false; w.byId('pet-look-me').hidden = true; size(204);
  assert.deepEqual(bar.folded, [], 'nothing shows but the screen key');
});

test('talk bar in the window: the keys small enough to fit, the class comes and goes, a call key and send are never moved', t => {
  const { w, bar, size } = barWindow(t, 376);
  const chat = w.byId('chat-form').parent!;
  size(134); assert.equal(bar.compact, true); assert.ok(chat.classList.contains('ub-compact'));
  assert.ok(!['send-chat', 'stop-chat'].some(id => where(w, id) === 'ub-more-panel'));
  size(376); assert.equal(bar.compact, false); assert.ok(!chat.classList.contains('ub-compact'));
});

test('talk bar in the window: while the 「更多」 panel is open nothing moves under the pointer; it settles when it closes', t => {
  const { w, bar, fold, more, size } = barWindow(t, 376);
  more(true); size(184);
  assert.deepEqual(bar.folded, [], 'open panel: the look keys stay where they are');
  assert.equal(where(w, 'pet-look-screen'), 'chat-form');
  more(false); assert.equal(bar.folded.length, 2, 'closed: the layout that waited happens now');
  assert.equal(fold.folded.length > -1, true);
});

test('talk bar in the window: a window that cannot say its width is left alone', t => {
  const { bar, size } = barWindow(t, 376);
  size(0); assert.deepEqual(bar.folded, []); assert.equal(bar.compact, false);
});

test('talk bar wired into the page: a narrow window folds the look keys and shortens the placeholder; a wide one puts both back', t => {
  const saved = Object.getOwnPropertyDescriptor(globalThis, 'getComputedStyle');
  Object.defineProperty(globalThis, 'getComputedStyle', { configurable: true, writable: true, value: () => ({ paddingLeft: '6px', paddingRight: '6px' }) });
  t.after(() => { if (saved) Object.defineProperty(globalThis, 'getComputedStyle', saved); else Reflect.deleteProperty(globalThis, 'getComputedStyle'); });
  const w = smallWindow(t);
  const form = w.byId('chat-form'), chat = form.parent!, input = w.byId('chat-input') as unknown as { clientWidth: number; placeholder: string };
  for (const key of LOOK_KEYS) { const button = w.document.createElement('button'); button.id = key.id; button.setAttribute('aria-label', NAMES[key.id]); form.append(button); } // made by the senses wiring in the real page
  const measure = (window: number, talk: number) => { w.window.innerWidth = window; chat.rect.width = window - 16; input.clientWidth = talk; w.redraw(); };
  measure(200, 104);
  assert.equal(w.byId('pet-look-screen').parent?.id, 'ub-more-panel', 'the narrow switch is on: the look keys are in 「更多」');
  assert.equal(w.byId('pet-look-me').parent?.id, 'ub-more-panel');
  measure(150, 76);
  assert.equal(chat.classList.contains('ub-compact'), true);
  assert.equal(input.placeholder, '和她说话…', 'the first-time words did not fit 64 px: the next wording, whole');
  measure(400, 228);
  assert.equal(w.byId('pet-look-screen').parent?.id, 'chat-form', 'wide again: back in the bar');
  assert.equal(chat.classList.contains('ub-compact'), false);
  assert.equal(input.placeholder, '在这里和她说话', 'and the full words are back');
});

test('talk bar with the narrow switch off: no class, no moving, the box has no minimum rule', t => {
  const w = smallWindow(t, { ...ALL_ON, narrowFold: false });
  assert.equal(w.body.classList.contains('ub-narrow'), false);
  assert.equal(w.byId('chat-form').parent!.classList.contains('ub-compact'), false);
  assert.ok(!panelsCss.split('}').some(block => /\{/.test(block) && /grid-template-columns/.test(block) && !/body\.ub-narrow/.test(block)), 'every rule of this round is under the class the switch adds');
});

test('tooltips: the strip\'s tooltip takes the width its words need, and it only does so with the new strip', () => {
  const rule = panelsCss.split('}').find(block => /\.pet-tooltip\s*\{/.test(block))!;
  assert.ok(rule, 'a rule for the tooltip');
  assert.match(rule, /body\.ub-sense \.pet-tooltip/, 'with the strip switch off the tooltip is what it was');
  assert.match(rule, /width:max-content/, 'not squeezed against the window\'s edge');
  assert.match(rule, /max-width:calc\(100vw - 12px\)/, 'and never wider than the window');
});
