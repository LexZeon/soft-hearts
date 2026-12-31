// I-266:
// how often she sends a standalone emoji, and only in a playful exchange, which haiku judges. Plan: docs/claude/2026-11-30-i266-emoji-density-plan.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ProviderConfig } from '../shared/foundation/settings';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import type { JournalInput } from '../shared/memory';
import { DEFAULT_EMOJI_SETTINGS, EMOJI_DENSITIES, emojiFieldSentence, readEmojiSettings, type EmojiChoice, type EmojiManner, type EmojiSettings } from '../shared/stage/single-emoji';
import { CompanionService } from '../electron/brain/companion';
import { PLAYFUL_DAILY_CAP, PLAYFUL_SYSTEM, PLAYFUL_TEXT_MAX, PlayfulGate, playfulAnswer, playfulPrompt, playfulWarmStep } from '../electron/brain/speak-only/playful';
import { speakOnlyJudgePrompt } from '../electron/brain/speak-only/judge';
import { speakOnlyRoute, type SpeakOnlyWarmPort } from '../electron/brain/speak-only/route';
import { speakOnlyAppJudge } from '../electron/brain/speak-only/wiring';
import { tailBookInput } from '../electron/brain/speak-only/book-journal';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { SingleEmojiCues, type SingleEmojiCue } from '../electron/stage/single-emoji-cues';
import { EmojiSettingsStore } from '../electron/stage/single-emoji-settings';
import type { VoiceTextLeg, VoiceTextSettlement } from '../electron/voice/voice-text-continuation';
import { steadyClock } from './helpers/steady-clock';
import { until as waitUntil } from './helpers/until';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'https://first.example/v1', model: 'a' };
const HEART: EmojiChoice = { id: 'heart', label: '爱心' }, SMILE: EmojiChoice = { id: 'smile', label: '微笑' };
const until = (done: () => unknown) => waitUntil(done);

// ---- the settings ----
test('a file from before keeps what was chosen; what it did not have is the default', async () => {
  assert.deepEqual(readEmojiSettings({ version: 1, enabled: true, source: 'system', selected: ['heart'] }),
    { version: 2, enabled: true, source: 'system', selected: ['heart'], density: 'sometimes', playfulOnly: true });
  assert.equal(readEmojiSettings({ version: 1, enabled: false, source: 'system', selected: ['heart'] }).enabled, false, 'switched off by hand stays off');
  assert.throws(() => readEmojiSettings({ version: 1, enabled: true, source: 'system', selected: ['heart'], density: 'often', playfulOnly: false }), 'not a mixture of the two');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-i266-'));
  try {
    const store = new EmojiSettingsStore(directory);
    assert.equal(store.current.enabled, false, 'off until it is read');
    await writeFile(path.join(directory, 'single-emoji-settings.json'), '{');
    await assert.rejects(store.load()); assert.equal(store.current.enabled, false, 'unreadable: off, the file is kept');
    await rm(path.join(directory, 'single-emoji-settings.json'));
    assert.deepEqual(await store.load(), DEFAULT_EMOJI_SETTINGS); assert.equal(store.current.enabled, true, 'nothing saved yet: on');
    await store.save({ ...store.current, density: 'rare', playfulOnly: false });
    const again = new EmojiSettingsStore(directory);
    assert.deepEqual([(await again.load()).density, again.current.playfulOnly], ['rare', false]);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

// ---- how often: the words, and the time between two ----
test('each density is one part of the same sentence; the middle one is the sentence as it was', () => {
  const was = '第七字段emoji：你说完这句，像真人聊天时会顺手发一个表情，就写一个最合适的；多数时候不写。只能从这里选：heart(爱心)/smile(微笑)。';
  assert.equal(emojiFieldSentence([HEART, SMILE], '你'), was);
  const said = EMOJI_DENSITIES.map(one => emojiFieldSentence([HEART, SMILE], '你', { density: one.id, playfulOnly: false }));
  assert.equal(said[1], was);
  assert.deepEqual(said.map(text => text.replace(/；[^；]*。只能/u, '；#。只能')), Array(4).fill(was.replace('多数时候不写', '#')), 'nothing else of it changes');
  assert.equal(new Set(said).size, 4);
  assert.deepEqual(EMOJI_DENSITIES.map(one => one.words), ['绝大多数时候不写，十句里最多一句', '多数时候不写', '合适就写，大约两句里一句', '几乎每句都写一个'], 'the approved words');
  assert.equal(emojiFieldSentence([], '你', { density: 'often', playfulOnly: true }), '');
});

test('she is told how many of her last lines came with one, from the third line on: the words alone made "one in two" into every line', () => {
  const manner = (lines: number, sent: number): EmojiManner => ({ density: 'often', playfulOnly: true, recent: { lines, sent } });
  assert.equal(emojiFieldSentence([HEART], '你', manner(2, 2)), emojiFieldSentence([HEART], '你', { density: 'often', playfulOnly: true }), 'two lines say nothing yet');
  assert.ok(emojiFieldSentence([HEART], '你', manner(8, 5)).includes('大约两句里一句（你最近8句里发了5个）。只能从这里选'));
  assert.ok(emojiFieldSentence([HEART], '她', manner(3, 0)).includes('大约两句里一句（她最近3句里发了0个）；只有这一来一回是在玩闹'));
});

test('only when playful: her own sentence is not told so (haiku judges it); the haiku that keeps the book is', () => {
  const manner: EmojiManner = { density: 'often', playfulOnly: true };
  assert.equal(emojiFieldSentence([HEART], '你', manner), emojiFieldSentence([HEART], '你', { density: 'often', playfulOnly: false }));
  assert.match(emojiFieldSentence([HEART], '她', manner), /大约两句里一句；只有这一来一回是在玩闹（互相逗、开玩笑、斗嘴、撒娇耍赖）时才写。只能/u);
  assert.ok(new MoodReplyProtocol(() => {}, { emoji: [HEART], emojiManner: manner }).instruction().includes(emojiFieldSentence([HEART], '你', manner)));
  const prompt = speakOnlyJudgePrompt({ userText: '你好', reply: '你好呀', moodNow: '', persona: '', emoji: [HEART], emojiManner: manner });
  assert.ok(prompt.includes(emojiFieldSentence([HEART], '她', manner)));
});

test('the time between two that come by themselves is the density\'s; a preview never waits; by her mood\'s name only while playful or not does not matter', () => {
  const shown: SingleEmojiCue[] = []; let now = 1_000_000, settings: EmojiSettings = { ...readEmojiSettings(DEFAULT_EMOJI_SETTINGS), playfulOnly: false };
  const cues = new SingleEmojiCues({ context: () => 's', settings: () => settings, available: () => true, show: cue => { shown.push(cue); return true; }, hide: () => {} }, () => now);
  let id = 0; const send = () => cues.offer(`reply-${++id}`, 'heart', 's');
  for (const [density, quiet] of [['rare', 60_000], ['sometimes', 8_000], ['often', 4_000], ['nearly-always', 0]] as const) {
    settings = { ...settings, density }; now += 100_000;
    assert.equal(send(), true, density);
    if (quiet) { now += quiet - 1; assert.equal(send(), false, density); now += 1; }
    assert.equal(send(), true, density);
  }
  assert.deepEqual(cues.manner(), { density: 'nearly-always', playfulOnly: false });
  settings = { ...settings, density: 'rare' };
  assert.equal(cues.offer('preview-1', 'smile', 's', true), true, 'your own press');
  now += 100_000; assert.equal(cues.offerMood('reply-mood', 'happy', 's'), true);
  now += 100_000; settings = { ...settings, playfulOnly: true };
  assert.equal(cues.offerMood('reply-mood-2', 'happy', 's'), false, 'without speak-only nobody judges it: a mood\'s name does not say that they play');
  assert.equal(cues.offer('reply-hers', 'heart', 's'), true, 'what she sent was judged before it comes here');
  cues.dispose();
});

// ---- haiku's question ----
test('the question: the approved words, one line each, cut; the answer: yes or no and nothing else', () => {
  assert.equal(playfulPrompt({ user: '你偷吃了我的\n布丁', reply: '没有！  布丁自己走的' }), '用户：你偷吃了我的 布丁\n她：没有！ 布丁自己走的\n是不是在玩闹？只输出yes或no。');
  const long = playfulPrompt({ user: '逗'.repeat(5000), reply: 'x' });
  assert.ok([...long].length < PLAYFUL_TEXT_MAX + 60);
  assert.match(PLAYFUL_SYSTEM, /只判断这一来一回是不是在玩闹.*拿不准就算不是。只输出yes或no/u);
  assert.ok(playfulWarmStep('问').includes(PLAYFUL_SYSTEM) && playfulWarmStep('问').endsWith('\n问') && playfulWarmStep('问').includes('不挑反应'));
  for (const [text, want] of [['yes', true], ['Yes.', true], [' "no" ', false], ['NO。', false], ['yes, they joke', null], ['不是', null], ['', null], [null, null], ['yes\nno', null]] as const)
    assert.equal(playfulAnswer(text), want, JSON.stringify(text));
});

test('the gate: one at a time; dropped, failed, too slow or over the day\'s cap is no answer', async () => {
  const exchange = { user: 'a', reply: 'b' }, signals: AbortSignal[] = [];
  const slow = new PlayfulGate((_p, _s, signal) => { signals.push(signal); return new Promise(() => {}); }, { timeoutMs: 20 });
  assert.equal(await slow.playful(exchange), null, 'too slow'); assert.equal(signals[0].aborted, true, 'and the call is ended');
  const first = slow.playful(exchange), second = slow.playful(exchange);
  assert.equal(await first, null, 'a newer one ends it'); slow.drop(); assert.equal(await second, null);
  assert.equal(await new PlayfulGate(async () => { throw new Error('no haiku'); }).playful(exchange), null);
  assert.equal(await new PlayfulGate(async () => ({ text: 'yes', via: 'warm' })).playful(exchange), true);
  let calls = 0, day = 'mon';
  const capped = new PlayfulGate(async () => { calls++; return 'no'; }, { dailyCap: 2, localDate: () => day });
  for (const want of [false, false, null]) assert.equal(await capped.playful(exchange), want);
  day = 'tue'; assert.equal(await capped.playful(exchange), false); assert.equal(calls, 3);
  assert.ok(PLAYFUL_DAILY_CAP >= 100);
});

test('it goes to the reactions\' warm haiku with its own words when that is free, else as a one-off call', async () => {
  const asked: string[] = [];
  const warm = (calling: boolean): SpeakOnlyWarmPort => ({ alive: () => true, calling: () => calling, idle: async () => {}, ask: async prompt => { asked.push('warm ' + prompt); return 'yes'; } });
  const oneShot = async (prompt: string, system: string) => { asked.push(`one ${system} ${prompt}`); return 'no'; };
  const judge = (calling: boolean) => speakOnlyAppJudge(true, oneShot, () => warm(calling), { offered: () => [HEART], chosen: () => {} })!;
  assert.deepEqual(await judge(false).playful!('问', PLAYFUL_SYSTEM, new AbortController().signal), { text: 'yes', via: 'warm' });
  assert.deepEqual(await judge(true).playful!('问', PLAYFUL_SYSTEM, new AbortController().signal), { text: 'no', via: 'one-shot' });
  assert.deepEqual(asked, ['warm ' + playfulWarmStep('问'), `one ${PLAYFUL_SYSTEM} 问`]);
  assert.equal(speakOnlyAppJudge(true, oneShot, () => null)!.playful, undefined, 'no standalone emoji: nothing to ask');
  assert.ok(speakOnlyRoute, 'the mood book\'s own way is as it was (tests/speak-only.test.ts)');
});

// ---- a typed turn ----
const fields = (extra: Record<string, unknown> = {}) => JSON.stringify({ context: 'support', delta: { O: 2 }, reason: '被逗', confidence: 0.9, gesture: 'none', ...extra });
interface World { service: CompanionService; sent: string[]; asked: string[]; books: string[]; journal: JournalInput[]; answer: { next: string | Error | Promise<string> }; manner: { now: EmojiManner } }
async function withService(run: (w: World) => Promise<void>, playful = true) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-i266-tail-')), restore = steadyClock();
  const w = { sent: [], asked: [], books: [], journal: [], answer: { next: 'yes' }, manner: { now: { density: 'sometimes', playfulOnly: true } } } as unknown as World;
  w.service = new CompanionService(directory, () => {}, { journal: { record: input => { w.journal.push(input); } } });
  w.service.setSpeakOnly({ ask: async prompt => { w.books.push(prompt); return fields({ emoji: 'heart' }); },
    ...(playful ? { playful: async prompt => { w.asked.push(prompt); const next = await w.answer.next; if (next instanceof Error) throw next; return next; } } : {}),
    emoji: { offered: () => [HEART, SMILE], manner: () => w.manner.now, chosen: (id, emoji) => { w.sent.push(`${id} ${emoji}`); } } });
  try { await w.service.load(); await w.service.context('gene', provider, 'Gene'); await run(w); }
  finally { restore(); await w.service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
const withTail = (persona: string, text: string, tail: string) => { const marker = /<sh-state-[a-f0-9]+>/u.exec(persona)?.[0]; assert.ok(marker, 'the turn asked for her tail'); return `${text}\n${marker}${tail}${marker.replace('<', '</')}`; };
async function say(w: World, id: string, tail: string, status: 'complete' | 'stopped' = 'complete', options: Parameters<CompanionService['begin']>[4] = { textMemorial: true }) {
  const turn = await w.service.begin(id, '你是不是偷吃了我的布丁', 'Gene', () => {}, options);
  turn.push('delta', withTail(turn.persona, '没有！布丁自己走的。', tail));
  await turn.finish(status);
  return turn;
}
const book = (w: World) => w.journal.find(line => line.type === 'mood-book') as { emoji?: string; playful?: string } | undefined;

test('she picked one, only when playful is on: haiku is asked once about this exchange; only its yes sends it; the journal keeps the answer', async () => {
  for (const [answer, want, kept] of [['yes', ['r heart'], 'yes'], ['no', [], 'no'], ['大概吧', [], 'no-answer'], [new Error('no haiku'), [], 'no-answer']] as const)
    await withService(async w => {
      w.answer.next = answer;
      await say(w, 'r', fields({ emoji: 'heart' }));
      await until(() => !!book(w));
      assert.deepEqual(w.sent, want, String(answer));
      assert.deepEqual(w.asked, [playfulPrompt({ user: '你是不是偷吃了我的布丁', reply: '没有！布丁自己走的。' })], 'what was said, nothing of the tail');
      assert.deepEqual([book(w)?.emoji, book(w)?.playful], ['heart', kept]);
      assert.equal(w.books.length, 0);
    });
});

test('no emoji picked, or the switch off: not asked; nobody to ask: none', async () => {
  await withService(async w => { await say(w, 'r', fields()); await until(() => !!book(w)); assert.deepEqual([w.asked, w.sent, book(w)?.playful], [[], [], undefined]); });
  await withService(async w => {
    w.manner.now = { density: 'often', playfulOnly: false };
    const turn = await say(w, 'r', fields({ emoji: 'heart' }));
    assert.ok(turn.persona.includes(emojiFieldSentence([HEART, SMILE], '你', { density: 'often', playfulOnly: false })), 'the density reaches her');
    assert.deepEqual([w.asked, w.sent, book(w)?.emoji, book(w)?.playful], [[], ['r heart'], 'heart', undefined], 'at once, as before');
  });
  await withService(async w => { await say(w, 'r', fields({ emoji: 'heart' })); await until(() => !!book(w)); assert.deepEqual([w.sent, book(w)?.playful], [[], 'no-answer']); }, false);
  await withService(async w => { await say(w, 'r', fields({ emoji: 'heart' }), 'stopped'); assert.deepEqual([w.asked, w.sent], [[], []], 'stopped'); });
});

test('while haiku is asked: a new message, a mood reset, another character: it does not come late', async () => {
  for (const meanwhile of [async (w: World) => { await w.service.begin('r2', '还有呢', 'Gene', () => {}, { textMemorial: true }); }, async (w: World) => { w.service.mood.invalidate(); },
    async (w: World) => { await w.service.context('gene', { ...provider, baseUrl: 'https://second.example/v1' }, 'Gene'); }])
    await withService(async w => {
      let give!: (value: string) => void; w.answer.next = new Promise<string>(resolve => { give = resolve; });
      await say(w, 'r', fields({ emoji: 'heart' }));
      await meanwhile(w); give('yes');
      await until(() => !!book(w));
      assert.deepEqual(w.sent, []);
    });
});

test('someone else on stage is asked about the same way', async () => {
  await withService(async w => {
    w.service.stage(['bea']); w.answer.next = 'no';
    await say(w, 'b-1', fields({ emoji: 'smile' }), 'complete', { characterId: 'bea' });
    await until(() => !!book(w)); assert.deepEqual([w.sent, w.asked.length], [[], 1]);
  });
});

test('a turn whose book the haiku keeps is not asked twice: its one question says it, and its pick is sent', async () => {
  await withService(async w => {
    const turn = await w.service.begin('r', '你好笨哦', 'Gene', () => {});
    assert.ok(!/<sh-state-/u.test(turn.persona), 'no tail asked');
    turn.push('delta', '你才笨，略略略。'); await turn.finish('complete'); await turn.speakOnlyJudged!();
    assert.deepEqual([w.asked.length, w.books.length, w.sent], [0, 1, ['r heart']]);
    assert.ok(w.books[0].includes('只有这一来一回是在玩闹'));
  });
});

test('what is counted: this character\'s last eight lines, and the ones that really came (a no from haiku did not)', async () => {
  await withService(async w => {
    const told = (persona: string) => /（你最近(\d+)句里发了(\d+)个）/u.exec(persona)?.slice(1).map(Number) ?? null;
    await w.service.relationship.setNickname('gene', '小明'); // the one-time nickname turn offers no emoji and writes no line here
    const facts: (number[] | null)[] = [];
    for (let i = 0; i < 11; i++) {
      w.answer.next = i % 2 ? 'no' : 'yes';
      facts.push(told((await say(w, `r${i}`, fields(i < 6 ? { emoji: 'heart' } : {}))).persona));
      await until(() => w.journal.filter(line => line.type === 'mood-book').length > i);
    }
    assert.deepEqual(facts.slice(0, 3), [null, null, null]);
    assert.deepEqual([facts[3], facts[5]], [[3, 2], [5, 3]], 'lines 1 and 3 came, line 2 did not; then line 5');
    assert.deepEqual(facts[10], [8, 2], 'lines 3 to 10: 3 and 5');
    w.service.stage(['bea']);
    assert.equal(told((await say(w, 'b-1', fields(), 'complete', { characterId: 'bea' })).persona), null, 'someone else has her own count');
  });
  await withService(async w => { for (let i = 0; i < 4; i++) await say(w, `s${i}`, fields({ emoji: 'heart' }), 'stopped'); assert.ok(!(await say(w, 's9', fields())).persona.includes('句里发了'), 'a stopped reply is no line of hers'); });
});

// ---- a call ----
const leg = (seq: number, text: string): VoiceTextLeg => ({ replyId: `reply-${seq}`, groupId: 'voice-group', epoch: 'e', kind: seq === 1 ? 'initial' : 'continuation', merged: false,
  inputText: text.split('\n').at(-1)!, priorUserText: text.split('\n').slice(0, -1).join('\n'), fromSeq: seq, throughSeq: seq, canonicalUserText: text, segments: [] });
const settled = (seq: number, text: string, replyId: string | null): VoiceTextSettlement => ({ groupId: 'voice-group', epoch: 'e', lastSeq: seq, canonicalUserText: text,
  status: replyId ? 'complete' : 'partial', appraisalReplyId: replyId, unsentSequences: [] });

test('a call: the same question about what was said; the next spoken line drops it', async () => {
  for (const [answer, want] of [['yes', ['reply-1 heart']], ['no', []]] as const) await withService(async w => {
    w.answer.next = answer;
    const group = await w.service.beginVoiceGroup('voice-group', '你好笨哦', 'Gene');
    const first = await group.beginLeg(leg(1, '你好笨哦'), () => {});
    first.push(withTail(first.persona, '你才笨。', fields({ emoji: 'heart' }))); await first.finish('complete');
    await group.settle(settled(1, '你好笨哦', 'reply-1'));
    await until(() => w.asked.length > 0 && w.sent.length === want.length);
    for (let i = 0; i < 200; i++) await new Promise(resolve => setImmediate(resolve)); // on 'no' nothing is to come: turns for one that wrongly does
    assert.deepEqual(w.sent, want);
    assert.deepEqual(w.asked, [playfulPrompt({ user: '你好笨哦', reply: '你才笨。' })]);
    for (const id of ['a', 'b']) await say(w, id, fields());
    assert.ok((await say(w, 'c', fields())).persona.includes(`（你最近3句里发了${want.length}个）`), 'a spoken line counts like a typed one');
  });
  await withService(async w => {
    let give!: (value: string) => void; w.answer.next = new Promise<string>(resolve => { give = resolve; });
    const group = await w.service.beginVoiceGroup('voice-group', 'A', 'Gene');
    const first = await group.beginLeg(leg(1, 'A'), () => {});
    first.push(withTail(first.persona, '好。', fields({ emoji: 'heart' }))); await first.finish('complete');
    await group.settle(settled(1, 'A', 'reply-1'));
    const next = await w.service.beginVoiceGroup('voice-group-2', 'B', 'Gene');
    await next.beginLeg({ ...leg(1, 'B'), groupId: 'voice-group-2' }, () => {});
    give('yes'); for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(w.sent, []);
  });
});

// ---- the journal ----
test('the journal line: a closed word, only beside an emoji of her own tail, in plain words', () => {
  const tr = (source: string, ...values: readonly unknown[]) => source.replace(/\{(\d+)\}/gu, (_m, i) => String(values[Number(i)]));
  const line = (playful: boolean | null | undefined) => buildJournalEntry(tailBookInput('gene', { context: 'positive', delta: {} }, null, 'r', 'heart', playful), 1_700_000_000_000)!;
  for (const [playful, words] of [[true, /发了表情：爱心/u], [undefined, /发了表情：爱心/u], [false, /想发表情：爱心，小模型说这会儿不是在玩闹，没发/u], [null, /想发表情：爱心，小模型没答上来，没发/u]] as const)
    assert.match(describeJournalEntry(line(playful), tr), words);
  const good = tailBookInput('gene', { context: 'positive', delta: {} }, null, 'r', 'heart', true);
  for (const bad of [{ ...good, playful: true }, { ...good, playful: '她说的话' }, { ...good, emoji: undefined }, { ...good, by: 'judge' }])
    assert.equal(buildJournalEntry(bad as never, 1_700_000_000_000), null, JSON.stringify(bad));
});
