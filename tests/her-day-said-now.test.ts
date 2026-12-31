// 她的一天: what she says in a chat about her own day is written into it (I-287 step 1g, docs/claude/2026-12-10-i287-step1g-chat-lines-said-now.md).
// The small model that keeps her mood book is asked one optional field more only while her day is on for the shown character; the program keeps the
// piece only when it is word for word in her shown reply, not the user's own words, not too long, under the day's count, and through the door every
// entry goes through. A turn that was superseded, failed, or is no longer the current one keeps nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ProviderConfig } from '../shared/foundation/settings';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import type { LastStop } from '../shared/foundation/app-session';
import { herDayChatLines } from '../shared/memory/her-day/chat-lines';
import { readSaid, saidFieldSentence, saidProblem, SAID_FIELD } from '../shared/memory/her-day/said-now';
import { CompanionService } from '../electron/brain/companion';
import { parseSpeakOnlyJudgment, speakOnlyJudgePrompt } from '../electron/brain/speak-only/judge';
import { createHerDayChatPort } from '../electron/memory/her-day/chat-port';
import { liveRecording } from '../electron/memory/her-day/wiring';
import { FIRST, HOUR, MIN, SECOND, makeWorld, settle, stamp, type World } from './her-day-host-support';
import { calendar, emptyRecord, world, FEELING_WORDS, ORDER_WORDS_EN, ORDER_WORDS_ZH } from './her-day-support';

const T = stamp('2026-12-10', '09:00');
const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const OFF: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: false } };
const REPLY = '早呀！我刚才在河边喂了阿福，它又胖了一圈。你今天忙吗？';
const PIECE = '我刚才在河边喂了阿福';

// ---------------------------------------------------------------- the pure checks

test('the field reads only an object with text and one of the two closed words; nothing is repaired', () => {
  assert.deepEqual(readSaid({ text: ' 我刚才在河边喂了阿福 ', when: 'now' }), { text: '我刚才在河边喂了阿福', when: 'now' });
  assert.deepEqual(readSaid({ text: 'Fed the cat by the river', when: 'away' }), { text: 'Fed the cat by the river', when: 'away' });
  for (const bad of [null, '我刚才在河边喂了阿福', ['x'], {}, { text: '', when: 'now' }, { text: 'x', when: 'later' }, { text: 'x' }, { text: 7, when: 'now' }, { text: 'x', when: 'NOW' }])
    assert.equal(readSaid(bad), null, JSON.stringify(bad));
});

test('her words: in her shown reply (white space and punctuation aside), not the user\'s own words, not longer than an entry; never cut', () => {
  const turn = { reply: REPLY, userText: '早上好', language: 'zh-CN' as const };
  assert.equal(saidProblem({ text: PIECE, when: 'now' }, turn), null);
  assert.equal(saidProblem({ text: '我刚才 在河边，喂了阿福！', when: 'now' }, turn), null, 'squashed: spaces and punctuation do not count');
  assert.equal(saidProblem({ text: '我刚才在河边喂了小猫', when: 'now' }, turn), 'not-in-reply', 'a word changed');
  assert.equal(saidProblem({ text: '昨晚去集市买了线', when: 'away' }, turn), 'not-in-reply', 'made up');
  assert.equal(saidProblem({ text: '。！', when: 'now' }, turn), 'empty');
  // She repeats what the user said: dropped, whatever the words are.
  const echo = { reply: '你今天去了面包店呀，真好。', userText: '我今天去了面包店', language: 'zh-CN' as const };
  assert.equal(saidProblem({ text: '今天去了面包店', when: 'now' }, echo), 'echoes-user');
  const long = '我' + '在河边慢慢地走'.repeat(8);
  assert.equal(saidProblem({ text: long, when: 'now' }, { ...turn, reply: long }), 'too-long');
  const en = { reply: 'Morning! I fed the cat down by the river just now. Busy day?', userText: 'morning', language: 'en' as const };
  assert.equal(saidProblem({ text: 'I fed the cat down by the river just now', when: 'now' }, en), null);
  assert.equal(saidProblem({ text: 'I fed the dog down by the river just now', when: 'now' }, en), 'not-in-reply');
  // The length is measured by the piece itself, never by the card's language: a Latin piece in a Chinese card's reply gets the Latin room.
  const latin = 'I fed the cat down by the river and it followed me home';
  assert.ok(latin.length > HER_DAY_KNOBS.entry.charsZh && latin.length <= HER_DAY_KNOBS.entry.charsEn);
  assert.equal(saidProblem({ text: latin, when: 'now' }, { reply: `嗯。${latin}。`, userText: '早上好', language: 'zh-CN' }), null);
  const han = '我' + '在河边慢慢地走'.repeat(8);
  assert.equal(saidProblem({ text: han, when: 'now' }, { reply: han, userText: 'morning', language: 'en' }), 'too-long', 'a Chinese piece in an English card is counted as Chinese');
});

test('the sentence the small model reads: facts and the shape only, the entry limits of the card\'s language', () => {
  for (const language of ['zh-CN', 'en'] as const) {
    const sentence = saidFieldSentence(language);
    assert.match(sentence, new RegExp(`^可选字段${SAID_FIELD}：`));
    assert.ok(sentence.includes(language === 'en' ? `${HER_DAY_KNOBS.entry.charsEn}个字符` : `${HER_DAY_KNOBS.entry.charsZh}个字`));
    assert.doesNotMatch(sentence, ORDER_WORDS_ZH); assert.doesNotMatch(sentence, ORDER_WORDS_EN); assert.doesNotMatch(sentence, FEELING_WORDS);
  }
});

// ---------------------------------------------------------------- the judge's prompt and answer

const INPUT = { userText: '早上好', reply: REPLY, moodNow: '', persona: '' };
const FIELD = { key: SAID_FIELD, sentence: saidFieldSentence('zh-CN') };
const answer = (extra: Record<string, unknown> = {}) => JSON.stringify({ context: 'support', delta: { O: 2 }, reason: '早安', confidence: 0.9, gesture: 'none', ...extra });

test('the judge\'s prompt: not asked, not one byte changes; asked, one sentence more with the rules, before the data', () => {
  const plain = speakOnlyJudgePrompt(INPUT);
  assert.equal(speakOnlyJudgePrompt({ ...INPUT, herDay: null }), plain);
  assert.equal(speakOnlyJudgePrompt({ ...INPUT, herDay: undefined }), plain);
  const asked = speakOnlyJudgePrompt({ ...INPUT, herDay: FIELD });
  assert.equal(asked.replace(FIELD.sentence, ''), plain, 'one sentence more, nothing else');
  assert.ok(asked.indexOf(FIELD.sentence) < asked.indexOf('<exchange-data>'));
});

test('the judge\'s answer: the field is read only when asked; a bad field never costs the mood; not asked, the field is off the rules as before', () => {
  const said = { text: PIECE, when: 'now' };
  assert.deepEqual(parseSpeakOnlyJudgment(answer({ said }), [], [], SAID_FIELD)!.herDay, said);
  assert.equal(parseSpeakOnlyJudgment(answer(), [], [], SAID_FIELD)!.herDay, undefined, 'most replies: no field');
  for (const other of ['x', null, 7, [said], { text: 1 }]) {
    const read = parseSpeakOnlyJudgment(answer({ said: other }), [], [], SAID_FIELD);
    assert.equal(read!.appraisal.context, 'support', 'the mood still counts'); assert.deepEqual(read!.herDay, other, 'handed over as it came (the memory part reads it)');
  }
  assert.equal(parseSpeakOnlyJudgment(answer({ said })), null, 'never asked: an unknown field, the whole answer is off the rules as before');
  assert.equal(parseSpeakOnlyJudgment(answer({ said, other: 1 }), [], [], SAID_FIELD), null, 'one field more, not any field');
  assert.equal(parseSpeakOnlyJudgment(answer({ said, confidence: 0.4 }), [], [], SAID_FIELD), null, 'the mood\'s own rules are unchanged');
});

// ---------------------------------------------------------------- the host side

async function day(options: { knobs?: HerDayKnobs; english?: boolean; away?: boolean } = {}): Promise<World> {
  const w = makeWorld({ start: T, ...(options.knobs ? { gate: recording => liveRecording(recording, options.knobs) } : {}) });
  if (options.english) w.state.card = { language: 'en', bannedPhrases: [], text: 'An ordinary character.' };
  if (options.away) {
    const stop: LastStop = { at: stamp('2026-12-09', '23:00'), closedMs: 9 * HOUR + 50 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
    w.state.lastStop = stop;
  }
  w.tickAt(T);
  await w.host.saveGeneratedWorld(FIRST, world());
  await settle(w);
  return w;
}
const turn = (reply = REPLY, userText = '早上好') => ({ characterId: FIRST, userText, reply });
const chatEntries = (w: World) => w.host.store.days(FIRST).flatMap(d => d.entries.filter(e => e.source === 'chat').map(e => ({ date: d.date, ...e })));

test('asked only while her day is on for the shown character with a card; the day\'s count reached: not asked any more', async () => {
  const off = await day({ knobs: OFF });
  try { assert.equal(createHerDayChatPort(off.host).field(FIRST), null, 'master switch off'); } finally { off.cleanup(); }
  const w = await day({ knobs: ON });
  try {
    const port = createHerDayChatPort(w.host);
    assert.deepEqual(port.field(FIRST), FIELD);
    assert.equal(port.field(SECOND), null, 'not the shown one');
    assert.equal(port.field(undefined), null);
    w.state.recording = false; w.tickAt(T + MIN);
    assert.equal(port.field(FIRST), null, '「允许记录」 off');
    w.state.recording = true; w.tickAt(T + 2 * MIN);
    for (let i = 0; i < HER_DAY_KNOBS.chat.saidPerDay; i++) await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: `第${i}件小事。` }] });
    assert.equal(port.field(FIRST), null, 'today\'s count reached');
    w.state.card = { language: 'en', bannedPhrases: [], text: 'An ordinary character.' }; w.tickAt(stamp('2026-12-11', '09:00'));
    assert.deepEqual(port.field(FIRST), { key: SAID_FIELD, sentence: saidFieldSentence('en') }, 'a new day; an English card reads its own limit');
  } finally { w.cleanup(); }
});

test('her own switch off: the field is not asked, no lines go into her turn, an answer keeps nothing; back on, it is asked again', async () => {
  const w = await day({ knobs: ON });
  try {
    const port = createHerDayChatPort(w.host);
    assert.deepEqual(port.field(FIRST), FIELD);
    assert.equal((await w.host.setDayEnabled(FIRST, false)).ok, true);
    assert.equal(port.field(FIRST), null, 'her own switch off: the small model is not asked the extra field');
    assert.equal(port.lines({ owner: FIRST, text: '早上好' }), '');
    assert.deepEqual(await port.record(turn(), { text: PIECE, when: 'now' }), { kept: false, reason: 'off' }, 'off is said before any other reason');
    assert.deepEqual(chatEntries(w), []);
    w.tickAt(T + 10 * MIN);
    assert.equal((await w.host.setDayEnabled(FIRST, true)).ok, true);
    assert.deepEqual(port.field(FIRST), FIELD, 'back on: asked again');
  } finally { w.cleanup(); }
});

test('kept: her words go in as a chat entry on no block, at the moment the answer came back; the journal gets numbers only', async () => {
  const w = await day();
  try {
    const port = createHerDayChatPort(w.host);
    w.state.now = T + 5 * MIN;
    assert.deepEqual(await port.record(turn(), { text: PIECE, when: 'now' }), { kept: true, block: '' });
    const [entry] = chatEntries(w);
    assert.equal(entry.text, PIECE); assert.equal(entry.block, ''); assert.equal(entry.at, T + 5 * MIN); assert.equal(entry.date, '2026-12-10');
    const line = w.state.journal.at(-1)!;
    assert.deepEqual({ source: line.source, kept: line.kept }, { source: 'chat', kept: 1 });
    assert.ok(!JSON.stringify(w.state.journal).includes('阿福'), 'not a word of hers in the journal');
  } finally { w.cleanup(); }
});

test('dropped: not in her reply, the user\'s own words, too long, over the day\'s count; each a closed reason in the journal, nothing stored', async () => {
  const w = await day();
  try {
    const port = createHerDayChatPort(w.host);
    assert.equal((await port.record(turn(), { text: '我刚才在河边喂了小猫', when: 'now' })).reason, 'not-in-reply');
    assert.equal((await port.record(turn('你今天去了面包店呀，真好。', '我今天去了面包店'), { text: '今天去了面包店', when: 'now' })).reason, 'echoes-user');
    const long = '我' + '在河边慢慢地走'.repeat(8);
    assert.equal((await port.record(turn(long), { text: long, when: 'now' })).reason, 'too-long');
    assert.equal((await port.record(turn(), 'not an object')).reason, 'unreadable');
    assert.deepEqual(chatEntries(w), []);
    for (let i = 0; i < HER_DAY_KNOBS.chat.saidPerDay; i++) assert.ok((await port.record(turn(`我今天做了第${i}件事。`), { text: `我今天做了第${i}件事`, when: 'now' })).kept);
    assert.equal((await port.record(turn(), { text: PIECE, when: 'now' })).reason, 'over-day');
    assert.equal(chatEntries(w).length, HER_DAY_KNOBS.chat.saidPerDay);
    const reasons = w.state.journal.flatMap(line => Object.keys(line.dropped));
    for (const reason of ['not-in-reply', 'echoes-user', 'too-long', 'over-day']) assert.ok(reasons.includes(reason), reason);
  } finally { w.cleanup(); }
});

test('the door every entry goes through still holds: a phrase the card says she does not use is dropped there', async () => {
  const w = await day();
  try {
    w.state.card = { ...w.state.card, bannedPhrases: ['阿福'] };
    const result = await createHerDayChatPort(w.host).record(turn(), { text: PIECE, when: 'now' });
    assert.deepEqual(result, { kept: false, reason: 'banned-phrase' });
  } finally { w.cleanup(); }
});

test('away, with a stretch she has not written about: it hangs on that stretch\'s block; without one it hangs on nothing', async () => {
  const w = await day({ away: true });
  try {
    const port = createHerDayChatPort(w.host);
    w.state.now = T + 2 * MIN;
    const reply = '昨晚我在小木屋烤饼干，烤糊了一盘。', piece = '昨晚我在小木屋烤饼干';
    const kept = await port.record(turn(reply, '你昨晚干嘛了'), { text: piece, when: 'away' });
    assert.ok(kept.kept && /^2026-12-10\/u/u.test(kept.block!), JSON.stringify(kept));
    const [entry] = chatEntries(w);
    const block = w.host.store.day(FIRST, '2026-12-10')!.blocks.find(b => b.id === entry.block)!;
    assert.equal(block.kind, 'unseen');
    assert.equal(entry.at, T + 2 * MIN, 'the time is when she said it');
    // The return call still asks about that stretch: the pointer is where it was.
    assert.equal(w.host.core.ledger(FIRST).writtenUntil ?? null, null);
    assert.ok(await w.host.markReturnWritten(FIRST, T));
    const second = await port.record(turn('昨晚我还去了河边。', '还有呢'), { text: '昨晚我还去了河边', when: 'away' });
    assert.deepEqual(second, { kept: true, block: '' }, 'written about: no stretch left, on no block');
  } finally { w.cleanup(); }
});

test('her words in a chat are labelled as said in a chat in the next turns\' lines, not as kept to herself', async () => {
  const w = await day();
  try {
    await createHerDayChatPort(w.host).record(turn(), { text: PIECE, when: 'now' });
    const lines = createHerDayChatPort(w.host).lines({ owner: FIRST, text: '嗯', startedAt: T + MIN });
    assert.match(lines, /我刚才在河边喂了阿福（她在聊天里跟用户说过）/);
    const en = herDayChatLines({ language: 'en', calendar, now: T, today: { ...emptyRecord('2026-12-10'), entries: [{ id: 'e1', block: '', at: T, text: 'Fed the cat.', source: 'chat', keep: false, tell: 'private', uses: [] }] },
      yesterday: null, older: [], firstTurnToday: false, userText: '', world: world() });
    assert.match(en, /Fed the cat\. \(she told the user in a chat\)/);
  } finally { w.cleanup(); }
});

// ---------------------------------------------------------------- through the companion: only a judged, current turn

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'https://first.example/v1', model: 'a' };
async function withService(w: World, run: (service: CompanionService, prompts: string[], give: (text: string | null) => void) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-her-day-said-'));
  const service = new CompanionService(directory, () => {});
  const prompts: string[] = []; let pending: Array<(text: string | null) => void> = [];
  try {
    await service.load(); await service.context(FIRST, provider, 'Gene');
    const port = createHerDayChatPort(w.host);
    service.setSpeakOnly({ ask: (prompt, _system, signal) => new Promise((resolve, reject) => {
      prompts.push(prompt);
      pending.push(text => (text === null ? reject(new Error('timeout')) : resolve(text)));
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }), herDay: { field: id => port.field(id), said: (t, v) => port.said(t, v) } });
    await run(service, prompts, text => { const next = pending.shift(); next?.(text); });
    await port.settled();
  } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
}
async function reply(service: CompanionService, id: string, text: string, body = REPLY) {
  const t = await service.begin(id, text, 'Gene', () => {}, { characterId: FIRST });
  t.push('delta', body);
  await t.finish('complete');
  return t;
}
const tick = () => new Promise(resolve => setTimeout(resolve, 5));

test('a judged reply of the current turn: the field was asked in the same one call, and her words are kept', async () => {
  const w = await day();
  try {
    await withService(w, async (service, prompts, give) => {
      const t = await reply(service, 'r1', '早上好');
      const judged = t.speakOnlyJudged!();
      await tick();
      give(answer({ said: { text: PIECE, when: 'now' } }));
      assert.equal((await judged)?.kind, 'judged');
      assert.equal(prompts.length, 1, 'no call added'); assert.ok(prompts[0].includes(FIELD.sentence));
    });
    assert.deepEqual(chatEntries(w).map(e => e.text), [PIECE]);
  } finally { w.cleanup(); }
});

test('nothing is kept from a turn that was superseded by a newer message, that failed, or whose character changed', async () => {
  const w = await day();
  try {
    // superseded: a newer message begins before the answer
    await withService(w, async (service, _prompts, give) => {
      const a = await reply(service, 'a', '早上好'); const judgedA = a.speakOnlyJudged!();
      await tick();
      await service.begin('b', '在吗', 'Gene', () => {}, { characterId: FIRST });
      give(answer({ said: { text: PIECE, when: 'now' } }));
      assert.equal((await judgedA)?.kind, 'superseded', 'a newer message');
    });
    // failed: the call throws
    await withService(w, async (service, _prompts, give) => {
      const b = await reply(service, 'b', '早上好'); const judgedB = b.speakOnlyJudged!();
      await tick(); give(null);
      assert.equal((await judgedB)?.kind, 'failed', 'failed');
    });
    // the character changed while the answer was on its way
    await withService(w, async (service, _prompts, give) => {
      const c = await reply(service, 'c', '早上好'); const judgedC = c.speakOnlyJudged!();
      await tick();
      await service.context(SECOND, provider, 'One');
      give(answer({ said: { text: PIECE, when: 'now' } }));
      assert.equal((await judgedC)?.kind, 'superseded', 'character changed');
    });
    assert.deepEqual(chatEntries(w), []);
  } finally { w.cleanup(); }
});

test('her day off: the judge\'s prompt is byte for byte the one without the field, and an answer carrying it is off the rules as before', async () => {
  const w = await day({ knobs: OFF });
  try {
    await withService(w, async (service, prompts, give) => {
      const t = await reply(service, 'r1', '早上好');
      const judged = t.speakOnlyJudged!();
      await tick();
      give(answer({ said: { text: PIECE, when: 'now' } }));
      assert.equal((await judged)?.kind, 'unusable');
      assert.ok(!prompts[0].includes(`可选字段${SAID_FIELD}`));
    });
    assert.deepEqual(chatEntries(w), []);
  } finally { w.cleanup(); }
});
