// Codex T-1618: a panel that asks the control window to show 「语音输入」 must land there, not on the page's first entry (聊天模型).
import test from 'node:test';
import assert from 'node:assert/strict';
import { ControlNavigationState, type ControlPage } from '../src/settings/control-navigation-state';
import { revealCameraSwitch, revealLeaf, revealVoiceInput } from '../src/settings/control-reveal';

function realNavigation() {
  const state = new ControlNavigationState();
  return { state, navigate: (page: ControlPage, target?: string) => { state.navigate(page, target); } };
}

test('the voice-input reveal opens the voice-input section', () => {
  const nav = realNavigation();
  revealVoiceInput(nav);
  assert.equal(nav.state.current.leafId, 'voice-input-config');
  assert.equal(nav.state.current.page, 'providers');
});
test('the camera reveal opens the camera switch', () => {
  const nav = realNavigation();
  revealCameraSwitch(nav);
  assert.equal(nav.state.current.leafId, 'privacy-camera');
});
test('an unknown leaf opens nothing instead of a wrong page', () => {
  const nav = realNavigation();
  const before = nav.state.current.leafId;
  revealLeaf(nav, 'no-such-leaf');
  assert.equal(nav.state.current.leafId, before);
  assert.doesNotThrow(() => revealVoiceInput(null));
});
