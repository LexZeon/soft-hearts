// no-pet-ok-file: names the existing element ids and class names of the small window (pet-voice-state, voice-call-devices, ...), which keep their old names
// I-259 round 3 (docs/claude/2026-11-28-i259-round2.md, 「收尾」): the row above the talk bar is the call's one place for what it has to say.
// The voice level line (「音量偏低，请靠近麦克风」) used to float on its own in the middle; now it is in that row, one at a time with the call's hint.
// And the call hints come out in the interface's own language (the English in an earlier screenshot was markup put in by hand).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_ON, smallWindow } from './helpers/i259-small-window';
import { HINT_GAP_PX, hintRowOwner, paintHintOffset } from '../src/stage/window-controls/hint-above';
import { callStatusLine } from '../src/voice/voice-call/call-status-line';
import { CallDeviceBar } from '../src/voice/voice-call/call-devices-card';
import { CALL_DEVICE_TEXT } from '../shared/voice/call-devices';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { t as tr } from '../shared/foundation/ui-language';

const strip = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const panelsCss = strip('../src/stage/window-controls/window-panels.css');
const petCss = strip('../src/stage/pet.css');

test('the hint row has one owner at a time: the call\'s hint first, then the level line, then nobody', () => {
  assert.equal(hintRowOwner(true, true), 'hint');
  assert.equal(hintRowOwner(true, false), 'hint');
  assert.equal(hintRowOwner(false, true), 'level');
  assert.equal(hintRowOwner(false, false), null);
});

test('the room the row takes is its owner\'s, so a panel rises above whichever shows; and the hint marks the row busy', () => {
  const classes = new Set<string>();
  const body = { style: { setProperty: (_name: string, value: string) => { painted = value; } }, classList: { toggle: (name: string, force?: boolean) => { if (force) classes.add(name); else classes.delete(name); return !!force; } } };
  let painted = '';
  const item = (hidden: boolean, height: number, cls = '') => ({ hidden, offsetHeight: height, classList: { contains: (name: string) => cls.split(' ').includes(name) } });
  const dom = (hint: ReturnType<typeof item> | null, level: ReturnType<typeof item> | null) => ({ querySelector: (selector: string) => selector === '.voice-call-devices' ? hint : selector === '#pet-voice-state' ? level : null });
  assert.equal(paintHintOffset(dom(item(true, 40), item(false, 20)), body), 20 + HINT_GAP_PX, 'no hint: the level line\'s height');
  assert.equal(classes.has('ub-hint-busy'), false);
  assert.equal(paintHintOffset(dom(item(false, 40), item(false, 20)), body), 40 + HINT_GAP_PX, 'both: the hint\'s height (the level line waits)');
  assert.equal(classes.has('ub-hint-busy'), true, 'the stylesheet hides the level line meanwhile');
  assert.equal(paintHintOffset(dom(item(true, 40), item(false, 20, 'pet-voice-state hidden')), body), 0, 'the level line is hidden by its class, not by an attribute');
  assert.equal(painted, '0px'); assert.equal(classes.has('ub-hint-busy'), false);
  assert.equal(paintHintOffset(dom(null, null), body), 0);
});

test('the level line moves into the bar\'s hint row with the step on', t => {
  const on = smallWindow(t);
  assert.equal(on.byId('pet-voice-state').parent, on.byId('chat-form').parent, 'it is a child of the bar now');
});
test('the level line stays where it was with the step off', t => {
  const off = smallWindow(t, { ...ALL_ON, hintAbove: false });
  assert.notEqual(off.byId('pet-voice-state').parent, off.byId('chat-form').parent, 'with the hint step off it is where it was');
});

test('the level line and the call hint do not show together: the hint wins, the level line comes back when it is gone', t => {
  const w = smallWindow(t);
  const chat = w.byId('chat-form').parent!;
  const hint = w.document.createElement('div'); hint.className = 'voice-call-devices'; hint.hidden = true; chat.append(hint);
  const level = w.byId('pet-voice-state');
  level.textContent = '音量偏低，请靠近麦克风'; level.classList.remove('hidden'); level.offsetHeight = 22; // voice-chat-wiring.ts's own way of showing it
  w.redraw();
  assert.equal(w.body.classList.contains('ub-hint-busy'), false, 'only the level line: it shows');
  assert.equal(w.body.style.getPropertyValue('--ub-hint-h'), `${22 + HINT_GAP_PX}px`);
  hint.hidden = false; hint.offsetHeight = 40; w.redraw();
  assert.equal(w.body.classList.contains('ub-hint-busy'), true, 'a hint appears: the level line steps aside');
  assert.equal(w.body.style.getPropertyValue('--ub-hint-h'), `${40 + HINT_GAP_PX}px`);
  hint.hidden = true; w.redraw();
  assert.equal(w.body.classList.contains('ub-hint-busy'), false, 'the hint is gone: the line is on again');
  assert.equal(level.textContent, '音量偏低，请靠近麦克风', 'its words were never touched');
});

test('the stylesheet: the level line is in the hint\'s grid area with the hint\'s look, does not catch clicks, and a busy row hides it; the old floating rule is untouched', () => {
  const rule = panelsCss.split('}').find(block => /body\.ub-hint \.pet-chat\.ub-bar>#pet-voice-state\s*\{/.test(block))!;
  assert.ok(rule, 'a rule for the level line inside the bar');
  assert.match(rule, /grid-area:hint/); assert.match(rule, /background:#15222c/, 'the hint\'s solid background'); assert.match(rule, /pointer-events:none/, 'as before, it never catches a click');
  assert.match(rule, /bottom:auto/, 'no longer 82 px up in the middle');
  assert.match(panelsCss, /body\.ub-hint\.ub-hint-busy \.pet-chat\.ub-bar>#pet-voice-state\s*\{\s*display:none/);
  assert.match(petCss, /\.pet-voice-state\s*\{\s*position:absolute;\s*bottom:82px/, 'pet.css (the old look) is not changed');
});

test('the level line\'s own logic did not change: in a call the quiet line still goes through, and listening or her turn stay in the talk box', () => {
  const quiet = tr('voice.capture.quiet');
  const base = { merge: true, herTurnText: tr('voice.capture.callReading'), listeningText: tr('voice.capture.listening'), waitingText: tr('voice.capture.waiting'), foldWaiting: true };
  assert.equal(callStatusLine({ ...base, message: quiet }).show, quiet, 'it still shows');
  assert.equal(callStatusLine({ ...base, message: tr('voice.capture.listening') }).show, '');
  assert.equal(callStatusLine({ ...base, message: tr('voice.capture.waiting') }).show, '');
});

test('the call hints come out in the interface\'s own language: Chinese in a Chinese interface, English in an English one', t => {
  t.after(() => setUiLanguage('zh-CN'));
  const w = smallWindow(t);
  const slot = w.document.createElement('div'); w.document.body.append(slot);
  const bar = new CallDeviceBar(slot as unknown as HTMLElement);
  const shown = () => slot.querySelectorAll('p').map(row => [row.textContent, ...row.children.map(child => child.textContent)].join('|'));
  const hasLatinWords = (text: string) => /[A-Za-z]{3,}/.test(text);
  setUiLanguage('zh-CN');
  for (const text of [CALL_DEVICE_TEXT.speakersHint, CALL_DEVICE_TEXT.headsetMicNote]) {
    bar.clear(); bar.line(text, { label: CALL_DEVICE_TEXT.hintOff, run: () => {} });
    const [line] = shown();
    assert.ok(/[一-龥]/.test(line) && !hasLatinWords(line.replace(/USB/g, '')), `Chinese: ${line}`);
  }
  bar.clear(); bar.card('现在系统用的麦克风是「某麦克风」。', () => {});
  const [card] = shown();
  assert.ok(/[一-龥]/.test(card) && card.includes('换') && card.includes('以后再说'), `the question and its three answers in Chinese: ${card}`);
  setUiLanguage('en');
  bar.clear(); bar.line(CALL_DEVICE_TEXT.speakersHint, { label: CALL_DEVICE_TEXT.hintOff, run: () => {} });
  const [english] = shown();
  assert.ok(!/[一-龥]/.test(english), `English: ${english}`);
});
