// I-265: the haiku that keeps the mood book decides whether she sends an emoji after a line, and which (the plan approved "可以，做"). Record: docs/claude/2026-11-30-emoji-both-places.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ProviderConfig } from '../shared/foundation/settings';
import { EMOJI_CATALOG, type EmojiId } from '../shared/stage';
import { MOOD_BOOK_EMOJI_WORDS } from '../shared/foundation/mood-book';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { CompanionService } from '../electron/brain/companion';
import { parseSpeakOnlyJudgment, speakOnlyEmojiRule, speakOnlyJudgePrompt, type JudgeEmoji } from '../electron/brain/speak-only/judge';
import { judgeBookInput } from '../electron/brain/speak-only/book-journal';
import { speakOnlyAppJudge } from '../electron/brain/speak-only/wiring';
import { SingleEmojiCues } from '../electron/stage/single-emoji-cues';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'https://first.example/v1', model: 'a' };
const answer = (extra: Record<string, unknown> = {}) => JSON.stringify({ context: 'support', delta: { O: 4 }, reason: '被关心', confidence: 0.9, gesture: 'none', ...extra });
const HEART: JudgeEmoji = { id: 'heart', label: '爱心' }, SMILE: JudgeEmoji = { id: 'smile', label: '微笑' };
const INPUT = { userText: '你好', reply: '你好呀', moodNow: '', persona: '' };

test('the prompt: the approved sentence, only the ones she may send; none offered: not one word changes', () => {
  const plain = speakOnlyJudgePrompt(INPUT);
  assert.equal(speakOnlyJudgePrompt({ ...INPUT, emoji: [] }), plain);
  assert.equal(speakOnlyEmojiRule([]), '');
  const rule = '第七字段emoji：她说完这句，像真人聊天时会顺手发一个表情，就写一个最合适的；多数时候不写。只能从这里选：heart(爱心)/smile(微笑)。';
  assert.equal(speakOnlyEmojiRule([HEART, SMILE]), rule);
  const asked = speakOnlyJudgePrompt({ ...INPUT, emoji: [HEART, SMILE] });
  assert.equal(asked.replace(rule, ''), plain, 'one sentence more, nothing else');
  assert.ok(asked.indexOf(rule) < asked.indexOf('<exchange-data>'), 'with the rules, not with the data');
});

test('the answer: an offered one counts; anything else is no emoji and the mood still counts; not offered: an unknown field, as before', () => {
  const offered = [HEART, SMILE];
  assert.equal(parseSpeakOnlyJudgment(answer({ emoji: 'heart' }), [], offered)!.emoji, 'heart');
  assert.equal(parseSpeakOnlyJudgment(answer(), [], offered)!.emoji, null, 'most lines');
  for (const other of ['sad', 'none', '', null, 7, ['heart'], { id: 'heart' }, '❤️', 'heart(爱心)']) {
    const read = parseSpeakOnlyJudgment(answer({ emoji: other }), [], offered);
    assert.equal(read?.emoji, null, JSON.stringify(other)); assert.equal(read!.appraisal.context, 'support');
  }
  assert.equal(parseSpeakOnlyJudgment(answer({ emoji: 'heart' })), null, 'never asked: off the rules');
  assert.equal(parseSpeakOnlyJudgment(answer({ emoji: 'heart', other: 1 }), [], offered), null, 'one new field, not any field');
  assert.equal(parseSpeakOnlyJudgment(answer({ emoji: 'heart', confidence: 0.5 }), [], offered), null);
});

async function withService(run: (service: CompanionService) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-i265-test-'));
  const service = new CompanionService(directory, () => {});
  try { await service.load(); await service.context('gene', provider, 'Gene'); await run(service); }
  finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
async function say(service: CompanionService, id: string, text: string) {
  const turn = await service.begin(id, text, 'Gene', () => {});
  turn.push('delta', '嗯，我在呢。');
  await turn.finish('complete');
  return turn;
}

test('a reply: the picked emoji goes to the stage once, under that reply\'s id; nothing picked, failed or off the rules: none', async () => {
  for (const [text, want] of [[answer({ emoji: 'heart' }), ['r heart']], [answer(), []], [answer({ emoji: 'sad' }), []], ['不是 JSON', []], [answer({ emoji: 'heart', confidence: 0.2 }), []], [null, []]] as const)
    await withService(async service => {
      const sent: string[] = [], prompts: string[] = [];
      service.setSpeakOnly({ ask: async prompt => { prompts.push(prompt); if (text === null) throw new Error('timeout'); return text; },
        emoji: { offered: () => [HEART, SMILE], chosen: (id, emoji) => { sent.push(`${id} ${emoji}`); } } });
      await (await say(service, 'r', '今天好累')).speakOnlyJudged!();
      assert.deepEqual(sent, want, String(text));
      assert.equal(prompts.length, 1, 'no extra call'); assert.ok(prompts[0].includes('第七字段emoji'));
    });
});

test('picked, but she was touched away, hidden or changed meanwhile: not sent, and the stage hears that it was too late', async () => {
  await withService(async service => {
    const sent: string[] = [], dropped: string[] = []; let give!: (text: string) => void;
    service.setSpeakOnly({ ask: () => new Promise(resolve => { give = resolve; }), emoji: { offered: () => [HEART], chosen: (_id, emoji) => { sent.push(emoji); }, dropped: emoji => { dropped.push(emoji); } } });
    const turn = await say(service, 'r', '今天好累'), judged = turn.speakOnlyJudged!();
    service.mood.invalidate();
    give(answer({ emoji: 'heart' })); await judged;
    assert.deepEqual([sent, dropped], [[], ['heart']]);
  });
});

test('none may be sent now: she is not asked; a broken port never costs the mood its answer', async () => {
  for (const emoji of [{ offered: () => [], chosen: () => assert.fail('never') }, { offered: () => { throw new Error('gone'); }, chosen: () => assert.fail('never') }, undefined])
    await withService(async service => {
      const prompts: string[] = [];
      service.setSpeakOnly({ ask: async prompt => { prompts.push(prompt); return answer(); }, ...(emoji ? { emoji } : {}) });
      // Said as an assertion: a port's error that gets out is this test failing, not the test breaking.
      await assert.doesNotReject(async () => assert.equal((await (await say(service, 'r', '你好')).speakOnlyJudged!())?.kind, 'judged'));
      assert.ok(!prompts[0].includes('emoji'));
    });
  await withService(async service => {
    service.setSpeakOnly({ ask: async () => answer({ emoji: 'heart' }), emoji: { offered: () => [HEART], chosen: () => { throw new Error('window gone'); } } });
    const before = service.mood.get().snapshot.values.O;
    assert.equal((await (await say(service, 'r', '你好')).speakOnlyJudged!())?.kind, 'judged');
    assert.ok(service.mood.get().snapshot.values.O > before);
  });
});

test('a newer message, another conversation: the late answer\'s emoji is dropped with it', async () => {
  await withService(async service => {
    const sent: string[] = [], answers: ((text: string) => void)[] = [];
    service.setSpeakOnly({ ask: () => new Promise(resolve => { answers.push(resolve); }), emoji: { offered: () => [HEART], chosen: (id, emoji) => { sent.push(`${id} ${emoji}`); } } });
    const first = await say(service, 'a', '第一句'), judged = first.speakOnlyJudged!();
    const second = await say(service, 'b', '第二句');
    answers[0](answer({ emoji: 'heart' })); await judged;
    assert.deepEqual(sent, []);
    const late = second.speakOnlyJudged!();
    await service.context('gene', { ...provider, baseUrl: 'https://second.example/v1' }, 'Gene');
    answers[1](answer({ emoji: 'heart' })); await late;
    assert.deepEqual(sent, [], 'the conversation changed while it was asked');
  });
});

test('the app\'s wiring hands the judge the stage\'s port; switched off: no judge', () => {
  const port = { offered: () => [HEART], chosen: () => {} };
  assert.equal(speakOnlyAppJudge(true, async () => '', () => null, port)!.emoji, port);
  assert.equal(speakOnlyAppJudge(false, async () => '', () => null, port), null);
});

test('what may be sent: switched on, ticked, and she is on screen; 困倦 too', () => {
  let enabled = true, available = true, selected: EmojiId[] = ['heart', 'sleepy'];
  const cues = new SingleEmojiCues({ context: () => 'scope', settings: () => ({ version: 2, enabled, source: 'system', selected, density: 'sometimes', playfulOnly: false }), available: () => available, show: () => true, hide: () => {} });
  assert.deepEqual(cues.offered().map(one => one.id), ['heart', 'sleepy']);
  selected = EMOJI_CATALOG.map(one => one.id); assert.equal(cues.offered().length, EMOJI_CATALOG.length);
  available = false; assert.deepEqual(cues.offered(), []);
  available = true; enabled = false; assert.deepEqual(cues.offered(), []);
  enabled = true; cues.dispose(); assert.deepEqual(cues.offered(), []);
});

test('the journal\'s words are the catalogue\'s', () => {
  assert.deepEqual(MOOD_BOOK_EMOJI_WORDS, Object.fromEntries(EMOJI_CATALOG.map(one => [one.id, one.label])));
});

test('the journal: the mood-book line keeps which one, a closed word, and says it in plain words', () => {
  const judgment = { ...parseSpeakOnlyJudgment(answer({ emoji: 'heart' }), [], [HEART])! };
  const input = judgeBookInput('gene', { kind: 'judged', judgment, raw: 'never kept', ms: 1200 });
  const entry = buildJournalEntry(input, 1_700_000_000_000)!;
  assert.equal((entry as { emoji?: string }).emoji, 'heart');
  assert.match(describeJournalEntry(entry, (source: string, ...values: readonly unknown[]) => source.replace(/\{(\d+)\}/gu, (_m, i) => String(values[Number(i)]))), /发了表情：爱心/u);
  assert.equal(buildJournalEntry({ ...input, emoji: 'https://x' } as never, 1_700_000_000_000), null, 'nothing outside the catalogue');
  assert.equal(buildJournalEntry({ type: 'mood-book', characterId: 'gene', by: 'judge', outcome: 'failed', emoji: 'heart' } as never, 1_700_000_000_000), null);
  assert.ok(!('emoji' in buildJournalEntry(judgeBookInput('gene', { kind: 'judged', judgment: { ...judgment, emoji: null }, raw: '', ms: 1 }), 1_700_000_000_000)!));
});
