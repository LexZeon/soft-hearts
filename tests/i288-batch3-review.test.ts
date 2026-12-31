// I-288 batch 3, review round (docs/claude/2026-12-11-i288-batch3-voice-ui.md): the home card names the voice she really speaks with; the one-time
// line is only marked as shown when it was put on the screen, and joins the "no key, so her instrument speaks" notice into one sentence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { voiceInUseLine } from '../shared/voice/voice-in-use';
import { introAction, mergedIntroLine, runIntro, speakingNow, type IntroMoment } from '../shared/voice/instrument-intro';
import { characterTtsConfig } from '../shared/voice';
import { setUiLanguage, t } from '../shared/foundation/ui-language';
import { uiText } from '../src/foundation/ui-language';
import { statusTools } from '../electron/safety/agent-channel/tools/status';

const moment: IntroMoment = { controlWindow: true, settingsReady: true, speaking: 'instrument', readAloud: true, introduced: undefined, noticeFresh: false, busy: false, inFront: true };
const same = (zh: string) => zh;

test('the home card names the voice in use: her instrument and which one, a paid voice, the picked system voice', () => {
  assert.equal(voiceInUseLine({ used: 'instrument', instrument: 'square' }, '', same), '她自己的乐器声 · 方波');
  assert.equal(voiceInUseLine({ used: 'instrument', instrument: 'ocarina' }, '', same), '她自己的乐器声 · 陶笛');
  assert.equal(voiceInUseLine({ used: 'instrument' }, '', same), '她自己的乐器声 · 方波', 'no instrument named: the square she really uses');
  assert.equal(voiceInUseLine({ used: 'fish' }, '', same), 'Drama 3');
  assert.equal(voiceInUseLine({ used: 'bailian' }, '', same), '百炼');
  assert.equal(voiceInUseLine({ used: 'system' }, 'Microsoft Huihui', same), 'Microsoft Huihui');
  assert.equal(voiceInUseLine({ used: 'system' }, '', same), '系统声音', 'never "default Chinese system voice" for a voice that is not the system one');
  assert.equal(voiceInUseLine(undefined, '', same), null);
  setUiLanguage('en');
  try { assert.equal(voiceInUseLine({ used: 'instrument', instrument: 'square' }, '', t), 'Her own instrument voice · Square'); } finally { setUiLanguage('zh-CN'); }
});

test('the real resolver: Drama 3 without a key reads "her instrument voice" on the card, not the system voice', () => {
  const settings = { tts: { provider: 'fish' }, voice: { enabled: true } } as never;
  const config = characterTtsConfig(settings, { id: 'gene', name: 'Gene', voice: { provider: 'fish', voiceId: 'x' } } as never, '');
  assert.equal(config.voicePlan?.used, 'instrument');
  assert.equal(voiceInUseLine(config.voicePlan, '', same), '她自己的乐器声 · 方波');
});

test('a line that was covered is not counted: while another notice is up it waits and nothing is marked', () => {
  let marked = 0; const shown: string[] = [];
  const deps = { show: (line: string) => { shown.push(line); }, mark: () => { marked++; } };
  assert.equal(runIntro({ ...moment, busy: true }, () => 'x', deps), 'wait');
  assert.deepEqual([shown.length, marked], [0, 0], 'waiting shows nothing and marks nothing');
  assert.equal(runIntro({ ...moment, busy: false }, () => 'x', deps), 'alone');
  assert.deepEqual([shown.length, marked], [1, 1]);
});

test('a control window nobody is looking at (the app starts with it hidden) shows nothing and marks nothing, whatever is due; in front of the user it does', () => {
  let marked = 0; const shown: string[] = [];
  const deps = { show: (line: string) => { shown.push(line); }, mark: () => { marked++; } };
  for (const noticeFresh of [false, true]) assert.equal(runIntro({ ...moment, inFront: false, noticeFresh }, () => 'x', deps), 'away', String(noticeFresh));
  assert.deepEqual([shown.length, marked], [0, 0]);
  assert.equal(runIntro({ ...moment, noticeFresh: true }, () => 'x', deps), 'merged');
  assert.deepEqual([shown.length, marked], [1, 1]);
  assert.equal(introAction({ ...moment, inFront: false, introduced: true }), 'none', 'already read: nothing waits for the window');
});

test('with the voice notice due in the same pass the two are one line, and that line counts as the explanation', () => {
  assert.equal(introAction({ ...moment, noticeFresh: true, busy: true }), 'merged');
  let marked = 0, line = '';
  runIntro({ ...moment, noticeFresh: true }, () => mergedIntroLine({ wanted: 'fish', fallback: 'no-key' }, 'n', 'Gene', (zh, ...a) => zh.replace('{0}', a[0] ?? '')), { show: l => { line = l; }, mark: () => { marked++; } });
  assert.equal(line, '「Gene」的 Drama 3 还没填 Key，先用她自己的乐器声说话：不念字，字在气泡里。');
  assert.equal(marked, 1);
  assert.equal(introAction({ ...moment, introduced: true, noticeFresh: true }), 'none', 'never twice');
});

test('the merged line: Bailian, and any other reason keeps the notice with the one short sentence; English reads as English', () => {
  const tr = uiText;
  assert.match(mergedIntroLine({ wanted: 'bailian', fallback: 'no-key' }, 'n', 'Gene', tr), /百炼还没填连接和 Key.*不念字/u);
  assert.equal(mergedIntroLine({ wanted: 'fish', fallback: 'no-voice-id' }, '她的声音没编号。', 'Gene', tr), '她的声音没编号。 不念字，字在气泡里。');
  setUiLanguage('en');
  try {
    const en = mergedIntroLine({ wanted: 'fish', fallback: 'no-key' }, 'n', 'Gene', tr);
    assert.doesNotMatch(en, /[\u4e00-\u9fff]/u);
    assert.match(en, /Gene/);
  } finally { setUiLanguage('zh-CN'); }
});

test('her instrument speaks when the plan says so even if the provider asked for is a paid one', () => {
  assert.equal(speakingNow('fish', 'instrument'), 'instrument');
  assert.equal(speakingNow('fish', 'fish'), 'fish');
  assert.equal(speakingNow('system', undefined), 'system');
});

test('the status tool tells her own voice as well as the default for new characters', () => {
  const settings = { tts: { provider: 'system' }, voice: { enabled: true, volume: 0.5 }, model: null, pet: { visible: true } }; // no-pet-ok: the settings' own field name
  const bridge = { settings: () => settings, version: () => '0', windows: () => ({ pet: null, controls: null }), // no-pet-ok: the host's own window name
    characters: () => ({ activeId: 'a', cards: [{ id: 'a', name: 'A', voice: { provider: 'instrument', voiceId: '' } }] }) };
  const run = statusTools({ bridge, interconnected: () => false, readBudget: () => null, now: () => new Date(0) } as never).find(tool => tool.name === 'get_status')!.run as (...a: unknown[]) => { voice: Record<string, unknown> };
  const voice = run({}, {}).voice;
  // 2026-12-25 (readings, channel 5): `provider` is hers, not the default for new characters, which is named as what it is.
  assert.deepEqual([voice.provider, voice.speaksWith, voice.paid, voice.herOwnProvider, voice.newCharacterDefault], ['instrument', 'instrument', false, 'instrument', 'system']);
});
