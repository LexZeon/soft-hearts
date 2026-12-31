// Reading aloud went from off to on: she is told once that she has sound, only if she was told she had none, each character for itself, and only
// what is true of the turn (electron/brain/she-hears/voice-back.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { ChatSettingProposals } from '../electron/brain/chat-settings';
import { VoiceBack, type VoiceBackTurn } from '../electron/brain/she-hears/voice-back';

function world() {
  const settings = structuredClone(DEFAULT_SETTINGS), back = new VoiceBack();
  settings.voice.enabled = false;
  const more = { hears: true, used: 'system' };
  const proposals = new ChatSettingProposals({ settings: () => settings, send: () => {}, hears: { on: () => more.hears, ask: async () => '{"id":null}' } });
  proposals.connect(async () => ({ ok: false, error: { code: 'failed', message: '' } }) as never);
  /** One typed turn: what is added about her voice; `said`: her reply came out whole. */
  const turn = (characterId = 'her', said = true, text = '念首诗给我听') => {
    const setting = proposals.beginTurn(text);
    const input: VoiceBackTurn = { characterId, on: setting.hears === true, fact: setting.fact, voice: settings.voice, speaksWith: () => more.used };
    const out = back.turn(input);
    if (said) out.done();
    return out.line;
  };
  return { settings, turn, more, back };
}
const BACK = '朗读现在开着了，你说话有声音了。';

test('the first turn after reading aloud came on says she has sound, once', () => {
  const w = world();
  assert.equal(w.turn(), '');
  w.settings.voice.enabled = true;
  assert.equal(w.turn(), BACK);
  assert.equal(w.turn(), '');
});

test('one who was never told she had no sound is told nothing', () => {
  const w = world();
  w.turn('her');
  w.settings.voice.enabled = true;
  assert.equal(w.turn('other'), '', 'another character was told nothing');
  assert.equal(w.turn('her'), BACK, 'and she is still owed it');
  const fresh = world();
  fresh.settings.voice.enabled = true;
  assert.equal(fresh.turn(), '');
});

test('it counts as told only when her reply came out whole, on both sides', () => {
  const lost = world();
  lost.turn('her', false); // the turn that carried the silence never finished
  lost.settings.voice.enabled = true;
  assert.equal(lost.turn(), '');
  const w = world();
  w.turn();
  w.settings.voice.enabled = true;
  assert.equal(w.turn('her', false), BACK);
  assert.equal(w.turn(), BACK, 'the stopped reply did not use it up');
});

test('off again before she heard it: nothing of the old line stays', () => {
  const w = world();
  w.turn();
  w.settings.voice.enabled = true;
  w.settings.voice.enabled = false;
  assert.equal(w.turn(), '', 'it is off: the fact of the turn says so instead');
  w.settings.voice.enabled = true;
  assert.equal(w.turn(), BACK);
});

test('only what is true: volume 0 waits until it can be heard, the instrument voice is named as it is', () => {
  const w = world();
  w.turn();
  w.settings.voice.enabled = true;
  w.settings.voice.volume = 0;
  assert.equal(w.turn(), '', 'no sound at volume 0');
  w.settings.voice.volume = 0.8;
  assert.equal(w.back.turn({ characterId: 'her', on: true, fact: undefined, voice: { enabled: false, volume: 1 }, speaksWith: () => 'system' }).line, '', 'off, on a turn that carries no fact');
  w.more.used = 'instrument';
  assert.equal(w.turn(), '朗读现在开着了，你说话有声音了，是你自己的乐器声，不是念得出字的人声。');
});

test('with her early features off nothing is added', () => {
  const w = world();
  w.more.hears = false;
  assert.equal(w.turn(), '');
  w.settings.voice.enabled = true;
  assert.equal(w.turn(), '');
  const out = w.back.turn({ characterId: 'her', on: false, fact: undefined, voice: { enabled: true, volume: 1 }, speaksWith: () => 'system' });
  assert.equal(out.line, '');
});
