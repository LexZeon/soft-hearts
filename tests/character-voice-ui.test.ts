// I-162 step 2: the character page's 「她的声音」 as the user meets it: it is built from the card, saving goes through the host call with exactly
// the card voice, a paid provider is only a stored choice (no preview, no spending), and no key ever enters the page or what it sends.
import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCharacterVoice, withKeptVoices, type CharacterVoice } from '../shared/foundation/character-voice';
import { DEFAULT_TTS_CONFIG, capturedCharacterVoice, characterTtsConfig, inheritedPace, newCharacterVoice } from '../shared/voice';
import type { VoiceSettings } from '../shared/voice/character-voice-resolver';
import type { BoundVoiceReading } from '../shared/foundation/bound-voice-reading';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { boundVoiceNote, budgetBoundVoiceNote } from '../src/foundation/bound-voice-note';
import { all, fixture, FISH, flush, Node, withDom } from './helpers/character-voice-page';
import { setSystemVoiceWishSource, systemVoiceDelivery } from '../src/voice/voice-language';

test('the section is built from her card: provider, voice, pace, description; pitch only for the system voice', async () => withDom(async () => {
  const f = fixture();
  f.controls.select({ id: 'akiko', name: '艾琳', voice: { provider: 'bailian', voiceId: 'longanhuan_v3.1', rate: 0.9, description: '活泼的女生' } }, false);
  assert.equal(f.by('character-voice-provider').value, 'bailian');
  assert.equal(f.by('character-voice-voice').value, 'longanhuan_v3.1');
  assert.equal(f.by('character-voice-description').value, '活泼的女生');
  assert.equal(f.by('character-voice-rate').value, '0.9');
  const row = (id: string) => all(f.root).filter(node => node.tag === 'label' && all(node).includes(f.by(id))).at(-1)!;
  assert.equal(row('character-voice-rate').hidden, false);
  assert.equal(row('character-voice-pitch').hidden, true, 'a cloud voice has no pitch');
  assert.equal(row('character-voice-id').hidden, true, 'the voice id box is for Drama 3');
  // The Bailian list marks the gender where it is known; the unknown one has no mark.
  const labels = f.by('character-voice-voice').children.map(option => option.textContent);
  assert.ok(labels.includes('龙安欢 · 女声') && labels.includes('许南川 · 男声') && labels.includes('龙安风悦'));
  f.choose('character-voice-provider', 'system');
  assert.equal(row('character-voice-pitch').hidden, false);
  assert.ok(f.by('character-voice-voice').children.map(option => option.textContent).some(label => label === 'Microsoft Kangkang · zh-CN · 男声'));
  f.choose('character-voice-provider', 'fish');
  assert.equal(row('character-voice-id').hidden, false);
  assert.equal(row('character-voice-voice').hidden, true);
}));

test('a card without a voice shows the default for new characters; nothing to save until something is changed', async () => withDom(async () => {
  const f = fixture({ newDefault: { provider: 'fish', voiceId: 'g6two' } });
  f.controls.select({ id: 'akiko', name: '艾琳' }, false);
  assert.equal(f.by('character-voice-provider').value, 'fish');
  assert.equal(f.button('保存她的声音').disabled, true);
  assert.equal(f.button('恢复成新角色的默认声音').disabled, true, 'she has no voice of her own to take away');
  f.choose('character-voice-provider', 'system');
  assert.equal(f.button('保存她的声音').disabled, false);
}));

test('saving sends exactly the card voice to the host call; clearing sends null; nothing else is sent', async () => withDom(async () => {
  const f = fixture();
  f.controls.select({ id: 'akiko', name: '艾琳', voice: { provider: 'system', voiceId: 'huihui' } }, false);
  f.choose('character-voice-provider', 'bailian');
  const description = f.by('character-voice-description'); description.value = '二十出头的女生，声音亮'; description.oninput?.();
  f.button('保存她的声音').click(); await flush();
  assert.deepEqual(f.calls, [['akiko', { provider: 'bailian', voiceId: '', description: '二十出头的女生，声音亮', kept: { system: { voiceId: 'huihui' } } }]]);
  assert.deepEqual(Object.keys(f.calls[0][1] as object).sort(), ['description', 'kept', 'provider', 'voiceId']);
  assert.match(all(f.root).find(node => node.className === 'character-voice-status')!.textContent, /已保存/u);
  f.controls.select({ id: 'akiko', name: '艾琳', voice: { provider: 'bailian', voiceId: '' } }, false);
  f.button('恢复成新角色的默认声音').click(); await flush();
  assert.deepEqual(f.calls.at(-1), ['akiko', null]);
}));

test('her Drama 3 voice id and pace are on the page again after her instrument was saved and Drama 3 is chosen once more', async () => withDom(async () => {
  const f = fixture({ ready: true });
  f.controls.select({ id: 'akiko', name: '艾琳', voice: { provider: 'fish', voiceId: 'g6two', rate: 0.9 } }, false);
  f.choose('character-voice-provider', 'instrument');
  f.button('保存她的声音').click(); await flush();
  f.controls.select({ id: 'akiko', name: '艾琳', voice: f.calls[0][1] as CharacterVoice }, false);
  f.choose('character-voice-provider', 'fish');
  assert.deepEqual([f.by('character-voice-id').value, f.by('character-voice-rate').value], ['g6two', '0.9']);
  f.choose('character-voice-provider', 'instrument');
  assert.equal(f.by('character-voice-save').disabled, true, 'back where it was saved: nothing to save');
}));

test('looking at another provider and coming back leaves the page as it opened: nothing to save, and her voice can be tried (DeepSeek C-519)', async () => withDom(async () => {
  const hers: CharacterVoice = { provider: 'fish', voiceId: 'g6two', rate: 0.9 };
  for (const voice of [hers, undefined]) { // her own voice, or a card that follows the default
    const f = fixture({ ready: true, newDefault: hers });
    f.controls.select({ id: 'a', name: 'A', ...(voice ? { voice } : {}) }, false);
    f.choose('character-voice-provider', 'instrument');
    assert.deepEqual([f.by('character-voice-save').disabled, f.button('试听她现在的声音').disabled], [false, true], 'a real change: save first');
    f.choose('character-voice-provider', 'fish');
    assert.deepEqual([f.by('character-voice-save').disabled, f.button('试听她现在的声音').disabled], [true, false], voice ? 'her own voice' : 'the default');
  }
}));

test('choosing a paid provider only stores the choice: no preview runs, no key box exists, and a missing key is said with a way to fill it', async () => withDom(async () => {
  const f = fixture({ ready: false });
  f.controls.select({ id: 'akiko', name: '艾琳', voice: { provider: 'system', voiceId: '' } }, false);
  f.choose('character-voice-provider', 'fish');
  const text = all(f.root).map(node => node.textContent).join('\n');
  assert.match(text, /Drama 3 的 Key 还没有填/u);
  assert.match(text, /不会花钱/u);
  const id = f.by('character-voice-id'); id.value = 'g6two'; id.oninput?.();
  f.button('保存她的声音').click(); await flush();
  assert.deepEqual(f.calls, [['akiko', { provider: 'fish', voiceId: 'g6two' }]]);
  assert.deepEqual(f.previews, [], 'saving never plays a voice');
  f.button('去填 Drama 3 的 Key').click();
  assert.deepEqual(f.setups, ['fish'], 'the button only goes to the page where the key is filled');
  // No password or key field anywhere in the section.
  assert.ok(!all(f.root).some(node => node.type === 'password' || /api.?key/iu.test(node.id)));
}));

test('a preview is only for the character in use, only after saving, and goes through the existing preview port', async () => withDom(async () => {
  const idle = fixture({ active: false });
  idle.controls.select({ id: 'a', name: 'A', voice: { provider: 'system', voiceId: '' } }, false);
  assert.equal(idle.button('试听她现在的声音').disabled, true);
  const f = fixture({ active: true });
  f.controls.select({ id: 'a', name: 'A', voice: { provider: 'system', voiceId: '' } }, false);
  assert.equal(f.button('试听她现在的声音').disabled, false);
  f.button('试听她现在的声音').click(); await flush();
  assert.deepEqual(f.previews, ['preview']);
  f.choose('character-voice-provider', 'bailian');
  assert.equal(f.button('试听她现在的声音').disabled, true, 'unsaved changes: save first');
}));

test('an unsaved edit stays while the same card is refreshed, and a new card starts clean', async () => withDom(async () => {
  const f = fixture();
  const card = { id: 'a', name: 'A', voice: { provider: 'system' as const, voiceId: 'huihui' } };
  f.controls.select(card, false);
  const description = f.by('character-voice-description'); description.value = '半写的'; description.oninput?.();
  f.controls.select(card, false);
  assert.equal(f.by('character-voice-description').value, '半写的');
  f.controls.select({ id: 'b', name: 'B', voice: { provider: 'system', voiceId: 'kangkang' } }, false);
  assert.equal(f.by('character-voice-description').value, '');
  assert.equal(f.by('character-voice-provider').value, 'system');
}));

test('the window applies her own pace and pitch to the system voice on top of the global ones (1 when she has none)', () => {
  assert.deepEqual(systemVoiceDelivery(null), { rate: 1, pitch: 1 });
  assert.deepEqual(systemVoiceDelivery({ gender: 'female', voiceURI: '' }), { rate: 1, pitch: 1 });
  assert.deepEqual(systemVoiceDelivery({ gender: 'female', voiceURI: '', rate: 0.8, pitch: 1.2 }), { rate: 0.8, pitch: 1.2 });
  setSystemVoiceWishSource(() => ({ gender: 'female', voiceURI: '', rate: 0.7 }));
  try { assert.deepEqual(systemVoiceDelivery(), { rate: 0.7, pitch: 1 }); } finally { setSystemVoiceWishSource(() => null); }
});

test('T-1907: the character page re-reads its bound-voice note when told that usage, month or limit moved', async () => withDom(async () => {
  let reading: BoundVoiceReading | undefined = { id: 'bound-voice-one' };
  const f = fixture({ bound: () => reading });
  f.controls.select({ id: 'akiko', name: '艾琳', voice: { provider: 'fish', voiceId: '' } }, false);
  const note = () => all(f.root).find(node => node.className.includes('bound-voice-note'))!;
  assert.equal(note().textContent, boundVoiceNote('bound-voice-one'));
  reading = { id: 'bound-voice-one', budget: true }; // the month's usage reached the limit; nothing selected the card again
  f.controls.refreshBoundNote();
  assert.equal(note().textContent, budgetBoundVoiceNote('bound-voice-one'));
}));

test('English: the example in the description box is English', async () => withDom(async () => {
  setUiLanguage('en');
  try {
    const f = fixture();
    assert.match(f.by('character-voice-description').placeholder, /A young woman/);
  } finally { setUiLanguage('zh-CN'); }
}));

test('her pace pulled back to 1.00× and saved is the pace she is read at, whatever was kept with her model or for everyone', async () => withDom(async () => {
  for (const [kept, everyone] of [[0.85, 1], [undefined, 1.2]] as const) for (const own of [undefined, { provider: 'fish', voiceId: FISH } as CharacterVoice]) {
    const settings = { model: { path: 'C:/m/her.pmx' }, tts: { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'x', fishVoiceId: FISH, rate: everyone,
      ...(kept ? { styleBindings: [{ characterId: 'a', modelPath: 'C:/m/her.pmx', voice: 'longanhuan_v3.6', instruction: '', emotion: 'custom', rate: kept, fishVoiceId: FISH }] } : {}) } } as never as VoiceSettings;
    const f = fixture({ ready: true, newDefault: () => newCharacterVoice(settings), inheritedPace: () => inheritedPace(settings, 'a', 'C:/m/her.pmx') });
    f.controls.select({ id: 'a', name: '小测', ...(own ? { voice: own } : {}) }, false);
    const slider = f.by('character-voice-rate');
    assert.equal(slider.value, String(kept ?? everyone), 'what the page shows is what she is read at');
    slider.value = '1'; slider.oninput?.();
    assert.equal(f.by('character-voice-save').disabled, false);
    f.by('character-voice-save').onclick?.();
    await flush();
    const saved = JSON.parse(JSON.stringify(f.calls[0]![1])) as CharacterVoice, read = (voice: CharacterVoice) => characterTtsConfig(settings, { id: 'a', voice: normalizeCharacterVoice(voice) }, 'C:/m/her.pmx').rate;
    assert.equal(read(saved), 1);
    assert.equal(read(withKeptVoices({ provider: 'bailian', voiceId: '' }, saved)), 1, 'also as the card store writes it');
    f.controls.select({ id: 'a', name: '小测', voice: saved }, false);
    assert.equal(slider.value, '1');
  }
}));

test('a pace changed from her chat moves the slider of the open page, and never under a hand that is editing', async () => withDom(async () => {
  let now = 1;
  const f = fixture({ ready: true, newDefault: { provider: 'fish', voiceId: FISH }, inheritedPace: () => now }), slider = f.by('character-voice-rate');
  f.controls.select({ id: 'a', name: '小测' }, false);
  assert.equal(slider.value, '1');
  now = 0.85;
  f.controls.refreshBoundNote(); // what the settings of the window do as they arrive (src/wiring/settings-wiring.ts, boundVoiceHub)
  assert.deepEqual([slider.value, f.by('character-voice-save').disabled], ['0.85', true]);
  slider.value = '1.2'; slider.oninput?.();
  now = 0.7;
  f.controls.refreshBoundNote();
  assert.equal(slider.value, '1.2');
}));

test('an ordinary pace nobody chose is not written: the voice moved onto a card, and a file that differs only by it', () => {
  const settings = { tts: { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'x', fishVoiceId: FISH, rate: 1 } } as never as VoiceSettings;
  assert.equal(capturedCharacterVoice(settings, 'a', '').rate, undefined);
  assert.equal(normalizeCharacterVoice({ provider: 'system', voiceId: '', rate: 1 })?.rate, undefined);
});
