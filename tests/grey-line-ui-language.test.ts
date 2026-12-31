// The grey line of a performance-only reply follows the UI language (Codex T-1943; found on the English UI: "（想比个 V）" under her message).
// The archive keeps what she did (beat word + the line as made) and is never rewritten; the words a person sees are rendered at display time
// by shared/behaviors/speech-beats/grey-line.ts, on every path that draws the line: live, re-read, restore, and her history turned back into a line.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { speechBeatsFor } from '../electron/brain/speech-beats/host';
import { SpeechBeatTurn } from '../electron/brain/speech-beats/turn';
import { SpeechBeatsView } from '../src/brain/speech-beats-view';
import { restoredChatRows } from '../src/brain/chat-continuity';
import { describeBeats } from '../shared/behaviors/speech-beats/choose';
import { greyLineForUi } from '../shared/behaviors/speech-beats/grey-line';
import { speechBeatShownText } from '../shared/behaviors/speech-beats/history';
import type { SpeechBeat, SpeechBeatsEvent } from '../shared/behaviors/speech-beats/interface';
import { setUiLanguage, type UiLanguage } from '../shared/foundation/ui-language';
import type { ProviderConfig } from '../shared/foundation/settings';

afterEach(() => setUiLanguage('zh-CN'));

const WORDS = [
  { word: 'v', english: '(She wants to make a V sign)' },
  { word: 'hand-cheek', english: '(She wants to put her hand by her cheek)' },
] as const;
const beat = (word: string, at = 0): SpeechBeat => ({ word, at }) as SpeechBeat;
const template = (word: string) => describeBeats([beat(word)]);
const entry = (words: readonly string[], line?: string) => ({ performanceOnly: true, beats: words.map(word => beat(word)), line: line ?? describeBeats(words.map(word => beat(word))) });

test('the owner: one v or hand-cheek beat whose line is still its own template follows the UI; nothing else does', () => {
  for (const { word, english } of WORDS) {
    setUiLanguage('en');
    assert.equal(greyLineForUi(entry([word])), english);
    setUiLanguage('zh-CN');
    assert.equal(greyLineForUi(entry([word])), template(word), 'the Chinese UI is unchanged');
  }
  setUiLanguage('en');
  assert.equal(greyLineForUi(entry(['v'], '（想比个 V，想把手放到脸边）')), '（想比个 V，想把手放到脸边）', 'a line that is not the single template stays');
  assert.equal(greyLineForUi(entry(['v'], '她比了个 V')), '她比了个 V', 'an older or mismatched line stays');
  assert.equal(greyLineForUi(entry(['v', 'hand-cheek'])), describeBeats([beat('v'), beat('hand-cheek')]), 'two beats stay');
  assert.equal(greyLineForUi(entry(['v', 'v'])), template('v'), 'a repeated beat stays');
  assert.equal(greyLineForUi(entry(['shy'])), template('shy'), 'a word with no English line stays');
  assert.equal(greyLineForUi({ ...entry(['v']), performanceOnly: false }), template('v'), 'a reply with words is not a grey line');
  assert.equal(greyLineForUi({ performanceOnly: true, beats: [], line: '' }), '');
});

function liveTurn(ui: UiLanguage) {
  setUiLanguage(ui);
  const view = new SpeechBeatsView({ now: () => 0, pacing: () => 'shown', setTimer: () => 0, clearTimer: () => {} });
  const turn = new SpeechBeatTurn(true, (speechBeats: SpeechBeatsEvent) => view.receive({ id: 'r1', kind: 'chat', type: 'beats', text: '', speechBeats }));
  return { view, turn };
}
async function finish(turn: SpeechBeatTurn, raw: string, shown = '') {
  let body = '';
  const take = (_kind: string, value: string) => { body += value; turn.shown(value); };
  turn.input(take)('delta', raw);
  await turn.end(take);
  return turn.complete(shown || body);
}

test('live: the line the windows draw follows the UI; the outcome that goes to the archive and her history do not change', async () => {
  for (const { word, english } of WORDS) for (const ui of ['en', 'zh-CN'] as const) {
    const { view, turn } = liveTurn(ui);
    const outcome = await finish(turn, `⟦${word}⟧`);
    assert.equal(outcome.line, template(word), 'what is archived is the system line as made');
    assert.equal(view.performed('r1'), ui === 'en' ? english : template(word));
    assert.equal(view.historyText('r1', ''), `⟦${word}⟧`, 'her history keeps the marker, never the line');
  }
});

test('live: her own words that look like the template are hers, and two beats are not translated', async () => {
  const same = liveTurn('en');
  const spoken = await finish(same.turn, `⟦v⟧${template('v')}`);
  assert.equal(spoken.performanceOnly, false);
  assert.equal(same.view.performed('r1'), null);
  assert.equal(spoken.history, `⟦v⟧${template('v')}`);
  const two = liveTurn('en');
  const both = await finish(two.turn, '⟦v⟧⟦hand-cheek⟧');
  assert.equal(two.view.performed('r1'), both.line);
  assert.equal(both.line, describeBeats([beat('v'), beat('hand-cheek')]));
});

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
async function withService(run: (service: CompanionService, directory: string) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-grey-ui-'));
  const service = new CompanionService(directory, () => {});
  try { await service.load(); await service.context('gene', provider, '角色名称：Gene'); await run(service, directory); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
/** A turn whose reply was only a performance: an empty complete reply, its beats and line in the beats file. */
async function perform(service: CompanionService, directory: string, id: string, words: readonly string[], line?: string): Promise<void> {
  const turn = await service.begin(id, '你好', '角色名称：Gene', () => {});
  await turn.finish('complete');
  await speechBeatsFor(directory).archive.record(service.currentScope(), id, { beats: words.map(word => beat(word)), line: line ?? describeBeats(words.map(word => beat(word))), performanceOnly: true });
}
const restored = (service: CompanionService) => restoredChatRows(service.recentChat(), 'gene', 'gene')?.filter(row => row.performed).map(row => row.content);

test('re-read and restore: the same stored reply shows in the UI language of the moment, the archive keeps its own line', async () => withService(async (service, directory) => {
  await perform(service, directory, 't1', ['v']);
  await perform(service, directory, 't2', ['hand-cheek']);
  const archive = speechBeatsFor(directory).archive, scope = service.currentScope();
  setUiLanguage('en');
  assert.deepEqual(restored(service), [WORDS[0].english, WORDS[1].english]);
  assert.equal(archive.get(scope, 't1')?.line, template('v'), 'the archive is not rewritten');
  setUiLanguage('zh-CN');
  assert.deepEqual(restored(service), [template('v'), template('hand-cheek')], 'back to Chinese: the same record shows Chinese');
}));

test('re-read: an older line, a mismatched line and two beats stay as they were archived', async () => withService(async (service, directory) => {
  await perform(service, directory, 't1', ['v'], '她比了个 V');
  await perform(service, directory, 't2', ['hand-cheek'], template('v'));
  await perform(service, directory, 't3', ['v', 'hand-cheek']);
  await perform(service, directory, 't4', ['v', 'v']);
  setUiLanguage('en');
  assert.deepEqual(restored(service), ['她比了个 V', template('v'), describeBeats([beat('v'), beat('hand-cheek')]), template('v')]);
}));

test('her history turned back into a line (markers only): follows the UI; body text and mixed or two-beat history do not', () => {
  setUiLanguage('en');
  assert.deepEqual(speechBeatShownText('⟦v⟧'), { text: '', performed: WORDS[0].english });
  assert.deepEqual(speechBeatShownText('⟦hand-cheek⟧'), { text: '', performed: WORDS[1].english });
  assert.deepEqual(speechBeatShownText('⟦v⟧⟦hand-cheek⟧'), { text: '', performed: describeBeats([beat('v'), beat('hand-cheek')]) });
  assert.deepEqual(speechBeatShownText(`⟦v⟧${template('v')}`), { text: template('v'), performed: null }, 'her own words stay as written');
  assert.deepEqual(speechBeatShownText(template('v')), { text: template('v'), performed: null }, 'no marker, no beat: just her text');
  setUiLanguage('zh-CN');
  assert.deepEqual(speechBeatShownText('⟦v⟧'), { text: '', performed: template('v') });
});
