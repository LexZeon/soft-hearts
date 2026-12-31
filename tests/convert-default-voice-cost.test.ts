// Converting a character to the other language makes a card without a voice of its own, so she reads with the default voice for new characters. When that
// one is paid (Bailian, Drama 3) nothing said so: the popup spoke only of the Claude quota, and even listed paid reading among what waits for the user's
// yes (2026-12-26, docs/claude/2026-12-25-night-channel.md). Real stores and service, a fake translator, synthetic words; the popup in both languages.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { conversionIntroText, conversionVoiceCost } from '../shared/cards/character-convert';
import { setUiLanguage } from '../shared/foundation/ui-language';
import type { TtsProvider } from '../shared/foundation/tts-config';
import { wantedProvider } from '../shared/voice/character-voice-resolver';
import { createConversionTools, fitPopup } from '../electron/cards/character-convert/tools';
import { ALL_KEPT, makeFixture, withDirectory, type Fixture } from './helpers/convert-fixture';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
afterEach(() => setUiLanguage('zh-CN'));
const HAN = /[㐀-鿿　-〿＀-￯]/u;
const setDefault = (fixture: Fixture, provider: TtsProvider) => { fixture.settings.current.tts!.provider = provider; };
const popup = async (fixture: Fixture) => {
  const [prepare, convert] = createConversionTools(() => fixture.service);
  const request = convert!.validate({ characterId: fixture.sourceId, language: 'en', names: ALL_KEPT });
  const text = convert!.confirmation!(await convert!.prepare!(request));
  const answer = await prepare!.run(prepare!.validate({ characterId: fixture.sourceId, language: 'en' }) as never, {} as never) as Record<string, unknown>;
  return { ...text, answer };
};

test('a paid default voice: the popup, the assistant\'s introduction and the result all say that reading will cost money', async () => {
  for (const [provider, words] of [['bailian', /默认声音现在是百炼.*每读一句都会用你的百炼账号计费/u], ['fish', /默认声音现在是 Drama 3.*每读一句都会用你的 Fish Audio 账号计费/u]] as const) await withDirectory(async directory => {
    const fixture = await makeFixture(directory);
    setDefault(fixture, provider);
    const asked = await popup(fixture);
    assert.match(asked.detail, words, provider);
    assert.match(String(asked.answer.intro), words, `${provider}: what the assistant shows first`);
    assert.doesNotMatch(asked.detail, /付费朗读等授权/u, 'paid reading does not wait for a yes on the new card');
    await fixture.service.start({ characterId: fixture.sourceId, language: 'en', names: ALL_KEPT });
    await fixture.service.idle();
    const done = fixture.service.view()!;
    assert.equal(done.state, 'done', done.error);
    assert.match(done.carried!.voice, words);
    // and it is true: the new card has no voice of its own and reads with that provider
    const card = fixture.cards.publicState().cards.find(item => item.id === done.newCardId)!;
    assert.equal(card.voice, undefined);
    assert.equal(wantedProvider(card.voice, fixture.settings.current.tts!.provider), provider);
  });
});

test('a free default voice: nothing about money is added, every word is as before', async () => {
  for (const provider of ['instrument', 'system'] as const) await withDirectory(async directory => {
    const fixture = await makeFixture(directory);
    setDefault(fixture, provider);
    const asked = await popup(fixture);
    assert.doesNotMatch(asked.detail, /计费/u);
    assert.doesNotMatch(String(asked.answer.intro), /计费|声音：/u);
    assert.equal('voiceCost' in asked.answer, false);
    assert.match(asked.detail, /麦克风、付费朗读等授权：不带/u);
    assert.equal(conversionVoiceCost(provider), '');
  });
});

test('what it costs never falls off the end of a long popup', () => {
  const names = Array.from({ length: 80 }, (_, i) => `· name ${i} ${'x'.repeat(30)}`), kept = ['VOICE COST', 'QUOTA', 'BACKUP'];
  const text = fitPopup(names, kept, 1900);
  assert.ok(text.length <= 1900);
  assert.match(text, /\n…\nVOICE COST\nQUOTA\nBACKUP$/u);
  assert.equal(fitPopup(['a', 'b'], kept, 1900), 'a\nb\nVOICE COST\nQUOTA\nBACKUP', 'within the limit nothing changes');
});

test('the interface in English: the whole popup is English, and what the agent reads does not change', async () => withDirectory(async directory => {
  const fixture = await makeFixture(directory);
  const chinese = await popup(fixture);
  setUiLanguage('en');
  const english = await popup(fixture);
  assert.deepEqual(english.answer, chinese.answer);
  const shown = [english.title, english.detail, ...english.buttons!].join('\n');
  assert.doesNotMatch(['阿澄', '澄澄', '小雨'].reduce((text, own) => text.split(own).join('_'), shown), HAN);
  assert.doesNotMatch(shown, /\{\d+\}/u);
  assert.equal(english.detail.split('\n').length, chinese.detail.split('\n').length, 'no line is lost');
  assert.deepEqual(english.buttons, ['Don’t convert', 'Start converting']);
  assert.match(english.detail, /The default voice for new characters is Drama 3 now.*every line read with Drama 3 is charged/u);
}));

test('the introduction puts the voice\'s cost beside the quota', () => {
  const text = conversionIntroText({ source: { id: 'a', name: '阿澄', language: 'zh-CN' }, target: 'en', copied: ['x'], notCopied: ['y'], cost: 'Q', voiceCost: 'V' });
  assert.match(text, /\n声音：V\n额度：Q$/u);
});
