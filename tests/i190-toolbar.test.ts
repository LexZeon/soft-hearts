// I-190 and the toolbar foundation pass:
// the companion toolbar's ▾ source menus (open, mark the one in use, a pick only chooses, Esc and folding close them), the camera panel's
// source section, a switch that waits for the host showing it is busy, and the tooltip that a mouse click no longer brings back.
// docs/claude/2026-11-22-i190-source-pickers.md.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { installPetWindow, type FakeElement } from './helpers/pet-window-dom'; // no-pet-ok: the existing helper's names
import { PetUI, renderPet } from '../src/stage/PetUI'; // no-pet-ok: the existing file and class names
import type { RuntimeState } from '../shared/foundation/runtime-state';
import type { ToolbarSourceKind } from '../src/stage/toolbar-sources';

const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
const MIC = 'pet-voice-input', MIC_CARET = 'pet-voice-input-sources', SCREEN_CARET = 'pet-screen-sharing-sources'; // no-pet-ok: existing element ids
const runtime = (patch: Partial<RuntimeState> = {}): RuntimeState => ({ voiceInput: false, screenSharing: false, cameraSharing: false, voiceOwner: null, cameraOwner: null, ...patch });

function companion(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  // no-pet-ok: the existing helper's and host calls' names
  const dom = installPetWindow(t, { openControls: async () => {}, updatePetReply: async () => undefined, setPetWindowOperation: async () => undefined });
  renderPet(dom.app as unknown as HTMLElement); // no-pet-ok: the existing function name
  const calls: unknown[] = [];
  let answer: (() => void) | null = null;
  const ui = new PetUI({ // no-pet-ok: the existing class name
    edit: value => calls.push(['edit', value]),
    feature: feature => { calls.push(['feature', feature]); return new Promise<void>(resolve => { answer = resolve; }); },
    camera: async patch => { calls.push(['camera', patch]); return runtime(); },
    systemAudio: () => calls.push('audio'), watchTogether: () => calls.push('watch'),
    popups: { 'screen-sharing-options': { isOpen: () => false, close() {} }, 'mood-companion': { isOpen: () => false, close() {} } },
    send: () => calls.push('send'), stop: () => calls.push('stop'), error: message => { throw Error(message); },
  });
  dom.beforeClose(() => ui.dispose());
  const chosen: Array<[ToolbarSourceKind, string]> = [];
  let current = 'default';
  const listeners = new Set<() => void>();
  const ports = {
    menu: async (kind: ToolbarSourceKind) => ({ kind, title: kind === 'camera' ? '用哪个摄像头' : '用哪个麦克风', items: [
      { id: 'default', label: '跟着系统默认', checked: current === 'default' }, { id: 'name:USB Mic', label: 'USB Mic', checked: current === 'name:USB Mic', own: true }] }),
    choose: async (kind: ToolbarSourceKind, id: string) => { chosen.push([kind, id]); current = id; for (const l of listeners) l(); },
    onChange: (callback: () => void) => { listeners.add(callback); return () => { listeners.delete(callback); }; },
  };
  return { ...dom, ui, calls, chosen, ports, answer: () => answer?.() };
}

test('the ▾ menus: disabled until the lists arrive, open with the one in use checked, a pick only chooses, Esc closes and gives focus back', async t => {
  const c = companion(t);
  const caret = c.byId(MIC_CARET);
  assert.equal(caret.disabled, true, 'no lists yet: the ▾ cannot open an empty menu');
  c.ui.setSources(c.ports);
  assert.equal(caret.disabled, false);
  assert.equal(c.byId(SCREEN_CARET).disabled, false);
  caret.click(); await flush();
  const popup = c.document.querySelector('.source-popup')!;
  assert.ok(popup, 'the menu opened'); assert.equal(caret.getAttribute('aria-expanded'), 'true');
  const items = popup.querySelectorAll('.source-list-item');
  assert.deepEqual(items.map(item => [item.textContent, item.getAttribute('role'), item.getAttribute('aria-checked')]),
    [['跟着系统默认', 'menuitemradio', 'true'], ['USB Mic', 'menuitemradio', 'false']]);
  assert.equal(c.document.activeElement, items[0], 'focus lands on the one in use (keyboard users start there)');
  items[1].click(); await flush();
  assert.deepEqual(c.chosen, [['microphone', 'name:USB Mic']]);
  assert.equal(c.document.querySelector('.source-popup'), null, 'a pick closes the menu');
  assert.equal(c.document.activeElement, caret, 'focus goes back to the ▾');
  assert.deepEqual(c.calls, [], 'choosing a source never touched a switch (no feature, no camera request)');
  caret.click(); await flush();
  const again = c.document.querySelector('.source-popup')!;
  assert.equal(again.querySelector('.source-list-item[aria-checked="true"]')?.textContent, 'USB Mic', 'the new choice is the one checked');
  again.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' }));
  assert.equal(c.document.querySelector('.source-popup'), null); assert.equal(caret.getAttribute('aria-expanded'), 'false');
  caret.click(); await flush();
  c.byId('pet-toolbar-toggle').click(); // no-pet-ok: an existing element id
  assert.equal(c.document.querySelector('.source-popup'), null, 'folding the toolbar closes the menu too (I-028)');
});

test('the camera panel shows which camera, from the same lists; a pick there never turns a camera switch', async t => {
  const c = companion(t);
  c.ui.setSources(c.ports);
  c.byId('pet-camera-sharing').click(); await flush(); // no-pet-ok: an existing element id
  const section = c.document.querySelector('.camera-sharing-sources')!;
  assert.ok(section, 'the camera panel has its source section');
  const items = section.querySelectorAll('.source-list-item');
  assert.deepEqual(items.map(item => item.textContent), ['跟着系统默认', 'USB Mic']);
  items[1].click(); await flush();
  assert.deepEqual(c.chosen, [['camera', 'name:USB Mic']]);
  assert.deepEqual(c.calls.filter(call => Array.isArray(call) && call[0] === 'camera'), [], 'no camera switch request');
});

test('a switch clicked here shows it is waiting for the host, and stops when the host answers or its state changes', async t => {
  const c = companion(t);
  c.ui.applyRuntime(runtime());
  const button = c.byId(MIC);
  button.click();
  assert.equal(button.dataset.pending, 'true'); assert.equal(button.getAttribute('aria-busy'), 'true');
  assert.match(button.dataset.tooltip ?? '', /正在打开/);
  c.ui.applyRuntime(runtime({ voiceInput: true }));
  assert.equal(button.dataset.pending, undefined, 'the host said it is on: not busy');
  assert.equal(button.getAttribute('aria-pressed'), 'true');
  assert.match(button.dataset.tooltip ?? '', /已开启/);
  button.click(); assert.equal(button.dataset.pending, 'true');
  c.answer(); await flush();
  assert.equal(button.dataset.pending, undefined, 'the request settled (refused, or the same state): not busy');
});

test('a mouse click no longer brings the tooltip straight back; every button renders from the one state', async t => {
  const c = companion(t);
  const tip = c.byId('pet-tooltip'); // no-pet-ok: an existing element id
  const button = c.byId('pet-screen-sharing') as FakeElement; // no-pet-ok: an existing element id
  button.dispatchEvent(new Event('pointerenter'));
  assert.equal(tip.classList.contains('hidden'), false, 'hover shows it');
  button.dispatchEvent(new Event('pointerdown'));
  button.dispatchEvent(new Event('focus')); // the click focuses the button: not keyboard focus
  assert.equal(tip.classList.contains('hidden'), true, 'the click hid it and the mouse focus did not bring it back');
  c.ui.setListenState({ on: true, tooltip: '和她一起听：开着，点开面板可以关掉' });
  c.ui.applyRuntime(runtime({ screenSharing: true }));
  assert.equal(c.byId('pet-system-audio-sharing').getAttribute('aria-pressed'), 'true', 'an unrelated update keeps the listening button as it was'); // no-pet-ok: an existing element id
  c.ui.setAudioDanceState(false, '');
  assert.equal(c.byId('pet-system-audio-sharing').getAttribute('aria-pressed'), 'true'); // no-pet-ok: an existing element id
  assert.equal(button.getAttribute('aria-pressed'), 'true');
});

test('2026-12-30: the note button is lit by its own switch only, not by a capture 「和她一起看」 opened; the words are the same as its panel says', async t => {
  const c = companion(t), { listenButtonLook } = await import('../shared/senses'), { createAudioReadingView } = await import('../shared/voice/audio-reading-toggles');
  const note = c.byId('pet-system-audio-sharing'), view = createAudioReadingView('s'); view.sources['system-audio'].movie.intent = true; // no-pet-ok: an existing element id
  c.ui.setSystemAudioState({ active: true }, ''); c.ui.setListenState(listenButtonLook(view, true));
  assert.equal(note.getAttribute('aria-pressed'), 'false'); assert.match(note.dataset.tooltip!, /^和她一起听：关着.*和她一起看/u);
  view.sources['system-audio'].music.intent = true; view.sources['system-audio'].capture.phase = 'ready'; c.ui.setListenState(listenButtonLook(view, true));
  assert.equal(note.getAttribute('aria-pressed'), 'true'); assert.match(note.dataset.tooltip!, /^和她一起听：开着/u);
});

test('2026-12-30: Esc hides the tooltip, and a later change of state does not bring it back while the button only keeps the focus', async t => {
  const c = companion(t), tip = c.byId('pet-tooltip'), button = c.byId('pet-screen-sharing') as FakeElement; // no-pet-ok: existing element ids
  const shown = () => !tip.classList.contains('hidden'), key = (name: string) => c.document.dispatchEvent(Object.assign(new Event('keydown'), { key: name }));
  let focused = true, hovered = false;
  button.matches = (selector: string) => (focused && selector.includes(':focus-visible')) || (hovered && selector.includes(':hover'));
  key('Tab'); button.dispatchEvent(new Event('focus'));
  assert.equal(shown(), true, 'reached by keyboard: shown');
  c.ui.applyRuntime(runtime({ screenSharing: true })); assert.match(tip.textContent, /已开启/u, 'the one showing gets the new words');
  key('Escape'); assert.equal(shown(), false);
  c.ui.applyRuntime(runtime()); assert.equal(shown(), false, 'the switch changed: it stays away');
  button.dispatchEvent(new Event('focus')); assert.equal(shown(), false, 'focus given back when a panel closed is not the user going there');
  focused = false; hovered = true; c.ui.applyRuntime(runtime({ screenSharing: true })); assert.equal(shown(), true, 'under the pointer: as before');
});

test('the companion microphone switch keeps the local no-device reason after it turns off, until the next attempt', async t => {
  const c = companion(t);
  const { setUiLanguage, currentUiLanguage } = await import('../shared/foundation/ui-language');
  const { MicrophoneInput } = await import('../src/senses/MicrophoneInput');
  const { micDescriptor } = await import('./helpers/busy-mic');
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator'), lang = currentUiLanguage();
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: {
    getUserMedia: async () => { throw new DOMException('Requested device not found', 'NotFoundError'); }, enumerateDevices: async () => [] } } });
  try {
    for (const language of ['zh-CN', 'en'] as const) {
      setUiLanguage(language);
      const input = new MicrophoneInput({ owner: 'pet', acknowledge: async () => true, onPcm: () => {}, onError: () => {}, // no-pet-ok: existing names
        onVoiceStartFailed: line => c.ui.bar.voiceStartFailed(line) });
      c.ui.applyRuntime(runtime({ voiceInput: true, voiceOwner: 'pet' })); // no-pet-ok: existing names
      try { await input.apply(micDescriptor({ owner: 'pet' })); } finally { await input.dispose(); } // no-pet-ok: existing names
      c.ui.applyRuntime(runtime());
      assert.match(c.byId(MIC).dataset.tooltip ?? '', language === 'en' ? /(?:no microphone|connect a microphone|plug in a microphone|microphone.*not found)/i : /接上麦克风/u);
      c.ui.applyRuntime(runtime({ voiceInput: true, voiceOwner: 'pet' })); // no-pet-ok: existing names
      c.ui.applyRuntime(runtime());
      assert.doesNotMatch(c.byId(MIC).dataset.tooltip ?? '', /接上麦克风|no microphone|connect a microphone/iu);
    }
  } finally {
    setUiLanguage(lang);
    if (before) Object.defineProperty(globalThis, 'navigator', before); else delete (globalThis as any).navigator;
  }
});

test('push to talk describes the owning window and release in both languages', async t => {
  const c = companion(t);
  const { setUiLanguage, currentUiLanguage } = await import('../shared/foundation/ui-language');
  const { renderControlsHtml } = await import('./helpers/settings-layout');
  const before = currentUiLanguage();
  try {
    for (const language of ['zh-CN', 'en'] as const) {
      setUiLanguage(language);
      const en = language === 'en';
      c.ui.applyRuntime(runtime({ voiceInput: true, voiceOwner: 'controls' }));
      assert.match(c.byId(MIC).dataset.tooltip ?? '', en ? /control window.*hold T.*release/i : /控制窗口.*按住 T.*松开/u);
      c.ui.applyRuntime(runtime({ voiceInput: true, voiceOwner: 'pet' })); // no-pet-ok: existing names
      assert.doesNotMatch(c.byId(MIC).dataset.tooltip ?? '', /control window|控制窗口/iu);
      const html = renderControlsHtml();
      assert.match(html, en ? /hold T.{1,60}release/i : /按住 T.{1,45}松开/u);
      assert.doesNotMatch(html, /停顿时自动转写|Transcribe microphone speech after a pause/u);
    }
  } finally { setUiLanguage(before); }
});
