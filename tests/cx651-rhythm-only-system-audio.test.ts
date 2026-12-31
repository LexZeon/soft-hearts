// T-651 (Codex senses audit, 2026-11-26; docs/claude/2026-11-27-codex-five-audits.md): when 「和她一起听」 is on but the words cannot be
// heard (no local recognition, or 识别方式 is not local), the computer's sound stays on for the rhythm alone (I-016,
// electron/wiring/senses-listen-wiring.ts: the refused intent leaves the system-audio capture in dance mode, both purposes' intents
// off). The facts the chat cards and the internal channel read used only the two intents, so the sound read as 关着 and
// "把电脑声音关掉" got no card. Now the facts carry the rhythm too: the card says so, and its 关掉电脑声音 goes through the same off
// path as before (which also stops the rhythm). Real host bridge, real ChatSettingProposals, real AudioCaptureHost; the handlers behind
// the fake IPC do what the listen wiring does with the capture.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { listenSwitchOn } from '../shared/senses';
import { ChatSettingProposals } from '../electron/brain/chat-settings';
import { AudioCaptureHost } from '../electron/senses/audio-capture-host';
import { createHostBridge, type AgentHostWiring, type IpcHandler } from '../electron/safety/agent-channel/bridge';
import { senseCardApplier } from '../electron/senses/sense-cards';
import { senseTools } from '../electron/safety/agent-channel/tools/senses';
import { setUiLanguage } from '../shared/foundation/ui-language';

setUiLanguage('zh-CN');
const COMPANION = 2, CONTROLS = 1, OWNER = 77;

/** 「和她一起听」 behind the real bridge; `words` false: the local recognition is refused, as on a computer without it. */
function world(options: { words: boolean }) {
  const audio = { music: false, movie: false };
  const capture = new AudioCaptureHost({ available: () => true, publish: () => {}, lost: () => {} });
  const view = () => ({ sources: { 'system-audio': { music: { intent: audio.music }, movie: { intent: audio.movie } } } }) as unknown as Parameters<typeof listenSwitchOn>[0];
  const handlers: Record<string, IpcHandler> = {
    getRuntimeState: () => ({ cameraSharing: false, cameraImages: false, cameraLocal: false, voiceInput: false, screenSharing: false }),
    getAudioReadingView: () => view(),
    getAudioCaptureState: () => capture.getState(),
    // What senses-listen-wiring.ts setAudioReadingIntent does with the capture: refused words keep the rhythm on (I-016); otherwise
    // the one switch sets both the words and the rhythm.
    setAudioReadingIntent: (_event, input) => {
      if (input.enabled && !options.words) { capture.setDance(true, 'system-audio'); return; }
      audio[input.purpose as 'music' | 'movie'] = input.enabled;
      capture.setDance(listenSwitchOn(view(), false), 'system-audio');
    },
  };
  const window = (id: number) => ({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id, isDestroyed: () => false, send: () => {} } });
  const bridge = createHostBridge({ operations: new Map(Object.entries(handlers)), controls: () => window(CONTROLS), pet: () => window(COMPANION), // no-pet-ok: the bridge wiring's existing field name
    admit: (_guard: unknown, run: () => unknown) => run(), version: () => '0' } as unknown as AgentHostWiring);
  const apply = senseCardApplier(bridge, { confirm: async () => { throw new Error('a sense card never opens a dialog'); }, notice: () => {}, audit: () => {} });
  const chatSettings = new ChatSettingProposals({ settings: () => structuredClone(DEFAULT_SETTINGS), send: () => {}, now: () => 1_000 });
  chatSettings.connect(async () => ({ ok: true, result: { previous: null, value: null } }), { senses: { read: () => ({ perception: bridge.perception!(), facePhase: null }), apply } });
  return { audio, capture, bridge, chatSettings, dancing: () => capture.getState().slots['system-audio']?.dance === true };
}

test('rhythm only: the facts say the computer\'s sound is on for the rhythm, and "把电脑声音关掉" gets the off card that stops it', async () => {
  const w = world({ words: false });
  await w.bridge.setPerception!('system_audio', true, ['music'], () => {});
  assert.equal(w.dancing(), true, 'the words were refused, the rhythm stays on (I-016)');
  assert.deepEqual(w.bridge.perception!().systemAudio, { music: false, movie: false });
  assert.equal(w.bridge.perception!().systemAudioRhythmOnly, true, 'the facts carry the rhythm');

  const turn = w.chatSettings.beginTurn('把电脑声音关掉');
  const card = w.chatSettings.offer(turn.ticket, OWNER, 'r', '{"id":"sense_system_audio","value":"off"}');
  assert.ok(card, 'a card to turn the computer\'s sound off');
  assert.equal(card.current, '只听得到节奏');
  const done = await w.chatSettings.choose(OWNER, { proposalId: card.proposalId, choiceId: 'c0' });
  assert.equal(done?.state, 'applied');
  assert.equal(w.dancing(), false, 'the off card stops the rhythm too');
  assert.equal(w.bridge.perception!().systemAudioRhythmOnly ?? false, false);
});

test('set_perception on, the words refused: the answer says the sound is captured for the rhythm, never that nothing was opened; off stops it (2026-12-30)', async () => {
  const w = world({ words: false });
  const tool = senseTools({ bridge: w.bridge } as never).find(item => item.name === 'set_perception')!, context = { check: () => {}, unchanged: () => {}, offerUndo: () => {} } as never;
  const on = await tool.run(tool.validate({ kind: 'system_audio', state: 'on' }), context) as { rhythmOnly?: boolean; note?: string };
  assert.equal(w.dancing(), true); assert.equal(on.rhythmOnly, true); assert.match(on.note!, /在采.*只听得到节奏/u); assert.doesNotMatch(on.note!, /^没有打开/u);
  const off = await tool.run(tool.validate({ kind: 'system_audio', state: 'off' }), context) as { on: boolean; rhythmOnly?: boolean; note?: string };
  assert.deepEqual([w.dancing(), off.on, off.rhythmOnly, off.note], [false, false, undefined, undefined]);
});

test('with words, the facts are as before: the purpose is on, no rhythm-only mark; nothing on, no off card', async () => {
  const w = world({ words: true });
  const idle = w.chatSettings.beginTurn('把电脑声音关掉');
  assert.equal(w.chatSettings.offer(idle.ticket, OWNER, 'r', '{"id":"sense_system_audio","value":"off"}'), null, 'already off: no card');
  await w.bridge.setPerception!('system_audio', true, ['movie'], () => {});
  assert.deepEqual(w.bridge.perception!().systemAudio, { music: false, movie: true });
  assert.equal(w.bridge.perception!().systemAudioRhythmOnly ?? false, false, 'a purpose with words is not "rhythm only"');
});

test('a host without the capture reader (an older wiring) reads as before', () => {
  const handlers: Record<string, IpcHandler> = { getRuntimeState: () => ({}), getAudioReadingView: () => ({ sources: {} }) };
  const window = (id: number) => ({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id, isDestroyed: () => false, send: () => {} } });
  const bridge = createHostBridge({ operations: new Map(Object.entries(handlers)), controls: () => window(CONTROLS), pet: () => window(COMPANION), // no-pet-ok: the bridge wiring's existing field name
    admit: (_guard: unknown, run: () => unknown) => run(), version: () => '0' } as unknown as AgentHostWiring);
  assert.deepEqual(bridge.perception!().systemAudio, { music: false, movie: false });
  assert.equal(bridge.perception!().systemAudioRhythmOnly ?? false, false);
});
