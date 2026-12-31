/**
 * I-257 「打电话时先想好」 as a setting (AppSettings.callEarlyThink): off by default, one switch under 语音输入 in Chinese and English, listed for the owner's
 * own Claude (turning it on spends the user's Claude quota: their own words and the dialog), and what the call's window is told.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { ENGLISH_CHOICE_SETTINGS_UI_COPY } from '../shared/foundation/ui-copy.choice-settings.en';
import { validateSettings } from '../electron/settings/validation';
import { validateSettingsSave } from '../electron/settings/save-form';
import { AGENT_SETTINGS } from '../shared/safety';
import { CAPABILITIES } from '../shared/settings/capabilities';
import { settingDetail, settingValue } from '../electron/safety/agent-channel/tools/setting-values';
import { VoiceCallController } from '../electron/voice/voice-call/controller';
import type { VoiceCallLive, VoiceCallView } from '../shared/voice/voice-call';
import { buildVoiceJournalEntry } from '../shared/voice/journal-entries';

const ID = 'call_early_think', NAME = '打电话时先想好';

test('off by default; an older file has it off; only an explicit true turns it on, and it stays', () => {
  assert.equal(DEFAULT_SETTINGS.callEarlyThink, false);
  const { callEarlyThink: _absent, ...older } = structuredClone(DEFAULT_SETTINGS);
  assert.equal(validateSettings(older as never, DEFAULT_SETTINGS as never).callEarlyThink, false);
  for (const value of ['yes', 1, null, {}, false]) assert.equal(validateSettings({ ...DEFAULT_SETTINGS, callEarlyThink: value } as never, DEFAULT_SETTINGS as never).callEarlyThink, false, String(value));
  const saved = JSON.parse(JSON.stringify(validateSettings({ ...DEFAULT_SETTINGS, callEarlyThink: true } as never, DEFAULT_SETTINGS as never)));
  assert.equal(saved.callEarlyThink, true);
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, callEarlyThink: undefined }, saved).callEarlyThink, true, 'a save without it keeps it');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, callEarlyThink: 'x' }, saved).callEarlyThink, true, 'nonsense keeps it');
  assert.equal(validateSettingsSave({ ...DEFAULT_SETTINGS, callEarlyThink: false }, saved).callEarlyThink, false);
});

test('listed for the owner\'s own Claude: off, turning it on is a spending question; never in her own prompt', () => {
  assert.ok(CAPABILITIES.some(entry => entry.id === ID));
  const spec = AGENT_SETTINGS.find(entry => entry.id === ID)! as unknown as { kind: string; chat: unknown; label: string; confirmWhen: unknown; consent: string };
  assert.deepEqual([spec.kind, spec.chat, spec.label, spec.consent, spec.confirmWhen], ['boolean', false, NAME, 'spending', [true]]);
  const read = (callEarlyThink: boolean | undefined) => settingValue(ID as never, { ...DEFAULT_SETTINGS, callEarlyThink } as never, undefined as never, undefined as never);
  assert.deepEqual([read(undefined), read(true), read(false)], [false, true, false]);
  assert.match(settingDetail(ID as never, true) ?? '', /用量/u); assert.equal(settingDetail(ID as never, false), undefined);
});

test('its words say what it costs, in both languages', () => {
  const hint = Object.keys(ENGLISH_CHOICE_SETTINGS_UI_COPY).find(key => key.startsWith('你一停顿'))!;
  assert.match(hint, /会多用一些你的 \{0\} 用量/u); assert.match(hint, /只在这台电脑上/u); assert.match(ENGLISH_CHOICE_SETTINGS_UI_COPY[hint], /uses some more of your \{0\} quota/u);
  assert.equal(ENGLISH_CHOICE_SETTINGS_UI_COPY[NAME], 'Think ahead during a call');
});

test('the call\'s window hears about it with the call, and about a change at the next check; with nothing to say the view is as before', async () => {
  let live: VoiceCallLive = {}; const views: VoiceCallView[] = [];
  const controller = new VoiceCallController({ now: () => 0, timers: { set: () => 1, clear() {} }, voiceInput: () => ({ on: true, owner: 'controls' }), turnOnVoice: () => true, turnOffVoice() {},
    windowShown: () => true, asleep: () => false, fillers: () => null, keepWarm() {}, publish: view => { views.push(view); }, live: () => live });
  await controller.start('controls', 'button');
  assert.deepEqual(views, [{ on: true, owner: 'controls', since: 0, ended: null, fillers: null }]);
  controller.check(); assert.equal(views.length, 1, 'nothing changed: nothing is sent');
  live = { early: true }; controller.check(); controller.check();
  assert.equal(views.length, 2); assert.equal(views[1].early, true);
  live = {}; controller.check();
  assert.equal(views.length, 3); assert.equal('early' in views[2], false);
  live = { early: true };
  assert.equal('early' in controller.stop('user'), false, 'a call that is over tells the window nothing to send');
});

test('the journal: numbers and a closed word; anything else written into a row is dropped', () => {
  const row = buildVoiceJournalEntry('voice-call', { event: 'early', outcome: 'spoke-on', ms: 812.4, hearMs: 130, text: '我想去' }, 'c');
  assert.deepEqual(row, { type: 'voice-call', characterId: 'c', event: 'early', outcome: 'spoke-on', ms: 812, hearMs: 130 });
  assert.equal(buildVoiceJournalEntry('voice-call', { event: 'early', outcome: '我想去', ms: 1, hearMs: 1 }, 'c'), null);
});
