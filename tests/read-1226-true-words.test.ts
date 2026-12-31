// 2026-12-26 reading round, 6-wording: what the switches and the channel's dialogs say must be what the app does.
// docs/claude/2026-12-26-read-wording-a11y.md
import test from 'node:test';
import assert from 'node:assert/strict';
import { LISTEN_PLAYING_NOTE, LISTEN_SWITCH_NOTE } from '../src/senses/ListenTogetherSwitch';
import { settingDetail, settingExtras, VOICE_CALL_ON_TEXT } from '../electron/safety/agent-channel/tools/setting-values';
import { setUiLanguage, t, uiCopy } from '../shared/foundation/ui-language';
import catalog from '../shared/safety/agent-channel-catalog.json';

const bridge = (engine: 'local' | 'compatible') => ({ settings: () => ({ voiceInput: { engine } }) }) as never;

test('和她一起看 sends the latest heard words (calls and meetings too) and the title with what is sent: both notes say so', () => {
  for (const note of [LISTEN_SWITCH_NOTE, LISTEN_PLAYING_NOTE]) assert.match(note, /和她一起看时[^；。]*你发的话/);
  assert.match(LISTEN_SWITCH_NOTE, /开会、通话的声音也算/);
  assert.doesNotMatch(LISTEN_SWITCH_NOTE, /只有整理笔记/, 'not only on those occasions');
  setUiLanguage('en');
  try { for (const note of [LISTEN_SWITCH_NOTE, LISTEN_PLAYING_NOTE]) assert.match(t(note), /while watching with her/i); }
  finally { setUiLanguage('zh-CN'); }
});

test('a call with the compatible address: the dialog does not say the sound stays on this computer', () => {
  const local = settingDetail('voice_call', true, settingExtras(bridge('local')))!;
  assert.equal(local, VOICE_CALL_ON_TEXT);
  const away = settingDetail('voice_call', true, settingExtras(bridge('compatible')))!;
  assert.doesNotMatch(away, /只在这台电脑上识别/);
  assert.match(away, /每段话会发到你填的识别服务地址/);
  setUiLanguage('en');
  try {
    const english = settingDetail('voice_call', true, settingExtras(bridge('compatible')), uiCopy)!;
    assert.match(english, /sent to the recognition address you entered/);
    assert.doesNotMatch(english, /this computer only|[一-鿿]/);
  } finally { setUiLanguage('zh-CN'); }
});

test('根据画面主动聊天 also uses the camera when 发图片 is on: the dialog and the catalog say so', () => {
  assert.match(settingDetail('proactive_vision', true)!, /摄像头「发图片」/);
  assert.match(catalog.settings.find(item => item.id === 'proactive_vision')!.description, /摄像头「发图片」/);
  setUiLanguage('en');
  try { assert.match(settingDetail('proactive_vision', true, undefined, uiCopy)!, /camera/i); }
  finally { setUiLanguage('zh-CN'); }
});
