/**
 * I-309 (docs/claude/2026-12-25-more-finished.md): a high five after you finished something is hers to write (⟪high-five⟫ in her reply); the app reads
 * none of your words for it. The real hands host and, for the way there, the app's own chat turn; made-up words only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyHandsLedger, type HandsLedger, type HandsMood } from '../shared/behaviors/hands/choose';
import { HANDS_KNOBS } from '../shared/behaviors/hands/knobs';
import { highFiveLine, highFiveNewsLine, highFiveWritten } from '../shared/behaviors/hands/high-five';
import { HANDS_AFTER_MS, HANDS_BODY, HandsHost, type HandsJournalInput } from '../electron/initiative/hands/host';
import { BodyHoldLedger } from '../shared/actions';
import { filterSpeechBeats } from '../shared/behaviors/speech-beats/choose';
import { greyLineForUi, markOnlyLine } from '../shared/behaviors/speech-beats/grey-line';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { ENGLISH_JOURNAL_UI_COPY as JOURNAL_EN } from '../shared/foundation/ui-copy.journal.en';
import type { HandsEvent } from '../shared/behaviors/hands/interface';
import { chatWorld, evaluate, settle } from './helpers/chat-world';
import { wiringFunction } from './helpers/wiring-source';
import { turnFactsText } from '../electron/wiring/brain-turn-facts-order-wiring';
import { USER_SPEAKING } from '../shared/senses';

const V = (o: Partial<HandsMood['values']> = {}) => ({ D: 50, O: 50, E: 50, N: 50, C: 50, S: 50, ...o }) as HandsMood['values'];
type Offer = Extract<HandsEvent, { type: 'offer' }>;

/** The real host on a clock of its own. `random` 0.99: every chance of the app's own would say no. */
function rig(over: { loaded?: boolean } = {}) {
  const set = { now: new Date(2026, 11, 25, 15, 0).getTime(), who: 'gene', here: true, free: true, random: 0.99, language: 'zh-CN', values: V(), A: 0.1 as number | null };
  let stored: HandsLedger = emptyHandsLedger(), loaded = over.loaded !== false;
  const sent: HandsEvent[] = [], moments: string[] = [], journal: HandsJournalInput[] = [], timers = new Set<{ at: number; run(): void }>();
  const body = new BodyHoldLedger();
  const host = new HandsHost({
    store: { load: async () => { loaded = true; }, loaded: () => loaded, ledger: () => loaded ? stored : null, set: async (_id, next) => { stored = next; return true; }, eraseRecorded: async () => {} },
    enabled: () => true, free: () => set.free, here: () => set.here, language: () => set.language, body, characterId: () => set.who, mood: () => ({ values: set.values, baseline: V(), evidence: 1, A: set.A }),
    send: event => { sent.push(event); return true; }, moment: kind => { moments.push(kind); }, journal: entry => { journal.push(entry); }, recording: () => true, clock: () => set.now, random: () => set.random,
    timers: { set: (run, ms) => { const timer = { at: set.now + ms, run }; timers.add(timer); return timer; }, clear: handle => { timers.delete(handle as never); } },
  });
  const pass = async (ms: number) => { const until = set.now + ms; await new Promise(resolve => setImmediate(resolve));
    for (;;) { const next = [...timers].filter(t => t.at <= until).sort((a, b) => a.at - b.at)[0]; if (!next) break; timers.delete(next); set.now = Math.max(set.now, next.at); next.run(); await new Promise(resolve => setImmediate(resolve)); } set.now = until; };
  const offers = () => sent.filter((e): e is Offer => e.type === 'offer');
  const answer = (outcome: 'taken' | 'not-taken' | 'interrupted') => { const { id } = offers().at(-1)!; host.answer(true, { id, outcome }); host.answer(true, { id, back: true }); };
  return { host, set, body, moments, journal, offers, pass, answer, ledger: () => stored };
}

test('whatever you say, no hand goes up unless her reply wrote it; written, it goes up whatever you said', async () => {
  for (const [say, reply, raised] of [
    ['论文终于写完了！', '真的呀，辛苦了。', 0], ['晚点做完', '嗯，不急。', 0], ['基本做完了', '快了快了。', 0], ['half-way done', '好。', 0], ['半分完成した', 'うん。', 0], ['我同事把报告交了', '那就好。', 0],
    ['论文终于写完了！', '真的呀！⟪high-five⟫', 1], ['我考上了', '啊啊啊！⟪high-five⟫', 1],
  ] as const) {
    const r = rig();
    r.set.random = 0; // the old way rolled a die after its word list: this one always said yes
    const w = chatWorld({ stream: [reply], beats: true, passThrough: true, env: { hands: { host: r.host },
      handReplyMarks: ({ markers, owner }: { markers: readonly string[]; owner?: string }) => { (r.host as { replyDone?(marks: readonly string[], owner: string | null): void }).replyDone?.(markers, owner === 'c1' ? 'gene' : null); } } });
    w.send('one', say); await settle(() => w.settled('one'), say);
    await r.pass(20_000);
    assert.equal(r.offers().length, raised, `${say} / ${reply}`);
    assert.ok(!w.shown.join('').includes('high-five'), 'the mark never shows');
  }
});

test('it goes up as soon after her reply as before (1.2 s), as a high five of her own; you meet it: her D, and one line', async () => {
  const r = rig();
  r.host.replyDone(['high-five'], 'gene');
  await r.pass(HANDS_AFTER_MS.reply - 1); assert.equal(r.offers().length, 0);
  await r.pass(1); assert.equal(HANDS_AFTER_MS.reply, 1_200);
  assert.equal(r.offers()[0]!.use, 'high-five'); assert.deepEqual(r.offers()[0]!.why, ['reply']);
  r.answer('taken');
  assert.deepEqual(r.moments, ['high-five']); assert.deepEqual(r.journal.map(j => [j.outcome, ...j.why]), [['taken', 'reply']]);
});

test('the computer clock set an hour ahead between her reply and her hand: it still goes up', async () => {
  const r = rig();
  r.host.replyDone(['high-five'], 'gene');
  r.set.now += 3_600_000; r.host.clockMoved(3_600_000);
  await r.pass(HANDS_AFTER_MS.reply);
  assert.equal(r.offers().length, 1);
});

test('no count, gap or chance of the app holds back what she wrote, nor that you are busy; the app\'s own ones still are', async () => {
  const r = rig(); r.set.free = false;
  const times = HANDS_KNOBS.highFive.perDay + 3;
  for (let i = 0; i < times; i++) { r.host.replyDone(['high-five'], 'gene'); await r.pass(HANDS_AFTER_MS.reply); r.answer('not-taken'); }
  assert.equal(r.offers().length, times);
  r.set.free = true; r.set.random = 0;
  r.host.gameEnded('user'); await r.pass(5_000);
  assert.equal(r.offers().length, times, 'a game right after: that one is the app\'s idea');
});

test('not on the screen: she is not told of the mark, and one written anyway raises nothing', async () => {
  const r = rig();
  assert.match(r.host.turnLine('gene'), /⟪high-five⟫/u);
  assert.equal(r.host.turnLine('someone-else'), ''); assert.match(r.host.turnLine(null), /⟪high-five⟫/u);
  r.set.here = false; assert.equal(r.host.turnLine('gene'), '');
  r.host.replyDone(['high-five'], 'gene'); await r.pass(30_000); assert.equal(r.offers().length, 0);
  r.set.here = true; r.host.replyDone(['high-five'], 'someone-else'); await r.pass(30_000); assert.equal(r.offers().length, 0, 'another one\'s reply');
});

test('something still holds her body (a hug of the same reply): her hand waits for it a little; too long, and it is over, and she is told once', async () => {
  const r = rig();
  r.body.begin({ id: 'hug', kind: 'close', source: 'reply' });
  r.host.replyDone(['high-five'], 'gene'); await r.pass(4_000); assert.equal(r.offers().length, 0);
  r.body.end('hug'); assert.equal(r.offers().length, 1, 'at once when she lets go');
  r.answer('taken'); await r.pass(60_000); assert.equal(r.offers().length, 1, 'once');
  const late = rig();
  late.body.begin({ id: 'hug', kind: 'close', source: 'reply' });
  late.host.replyDone(['high-five'], 'gene'); await late.pass(HANDS_AFTER_MS.reply + HANDS_BODY.replyWaitMs);
  late.body.end('hug'); await late.pass(60_000);
  assert.equal(late.offers().length, 0, 'never long after her words'); assert.deepEqual(late.journal.map(j => [j.outcome, ...j.why]), [['interrupted', 'reply']]);
  assert.match(late.host.turnLine('gene'), /那次击掌没做成/u);
  assert.match(late.host.turnLine('gene'), /那次击掌没做成/u, 'the reply to that turn failed: told again');
  late.host.replyDone([], 'gene'); assert.doesNotMatch(late.host.turnLine('gene'), /没做成/u);
});

test('what only a state holds (your hand patting her, sleep) says nothing when it ends: her hand still goes up within the ten seconds', async () => {
  for (const kind of ['touch', 'sleep', 'game'] as const) {
    const r = rig();
    let held = true;
    r.body.probe(kind, () => held);
    r.host.replyDone(['high-five'], 'gene'); await r.pass(4_000); assert.equal(r.offers().length, 0, kind);
    held = false; // no hold begins or ends: the ledger tells nobody
    await r.pass(HANDS_BODY.replyRetryMs); assert.equal(r.offers().length, 1, `${kind}: up once it is over`); assert.deepEqual(r.journal, []);
  }
  const r = rig();
  let held = true;
  r.body.probe('sleep', () => held);
  r.host.replyDone(['high-five'], 'gene'); await r.pass(HANDS_AFTER_MS.reply + HANDS_BODY.replyWaitMs);
  held = false; await r.pass(60_000);
  assert.equal(r.offers().length, 0, 'still held when the time was up'); assert.deepEqual(r.journal.map(j => [j.outcome, ...j.why]), [['interrupted', 'reply']]);
});

test('how it went is told once, on a turn of yours that completed; you let it pass: never a word', async () => {
  const r = rig(), up = async () => { r.host.replyDone(['high-five'], 'gene'); await r.pass(2_000); };
  await up(); r.answer('not-taken'); assert.doesNotMatch(r.host.turnLine('gene'), /击了掌|没做成/u);
  await up(); r.answer('taken'); assert.match(r.host.turnLine('gene'), /你们击了掌/u);
  r.host.notTold(); r.host.replyDone([], 'gene'); // a visitor's reply
  assert.match(r.host.turnLine('gene'), /你们击了掌/u); r.host.replyDone([], 'gene'); assert.doesNotMatch(r.host.turnLine('gene'), /击了掌/u);
  await up(); r.answer('interrupted'); assert.match(r.host.turnLine('gene'), /没做成/u);
  r.set.who = 'mumi'; assert.doesNotMatch(r.host.turnLine('mumi'), /没做成/u, 'hers, not the next one\'s');
});

test('a turn that got no line (she was not on the screen) confirms nothing the failed turn before it was told', async () => {
  const r = rig(); r.host.replyDone(['high-five'], 'gene'); await r.pass(2_000); r.answer('taken');
  assert.match(r.host.turnLine('gene'), /你们击了掌/u); // the reply to it fails
  r.set.here = false; assert.equal(r.host.turnLine('gene'), ''); r.host.replyDone([], 'gene');
  r.set.here = true; assert.match(r.host.turnLine('gene'), /你们击了掌/u);
});

test('the turn itself: the line is in the user\'s turns, never in a visitor\'s, and a visitor\'s finished reply takes nothing as told', async () => {
  const r = rig(), nothing = { turnLine: () => '', notTold() {} };
  const lines = evaluate<(input: unknown) => Promise<{ text: string }>>(`${wiringFunction('turnFactLines').replace(/^export /u, '')}\nreturn turnFactLines;`,
    { hands: { host: r.host }, halfGesture: nothing, leftWithHer: { turn: async () => ({ line: '', done() {} }) }, switchedOff: { turn: () => ({ line: '', done() {} }) }, herDayHandle: {}, touchedLine: () => '', unseenBehindLock: () => ({ line: '', done() {} }), cardLanguageOf: () => 'zh-CN', turnFactsText, USER_SPEAKING, momentsChatTurn: undefined, momentsNotTold: () => '', milestoneTurnLine: undefined, objectTurnText: undefined, ownTime: undefined });
  const visitor = { visitor: true, own: <T>(_read: () => T, none: T): T => none }, ask = (speaker?: unknown) => lines({ text: '在吗', owner: 'gene', card: {}, relationship: {}, speaker });
  assert.match((await ask()).text, /⟪high-five⟫/u); assert.equal((await ask(visitor)).text, '');
  r.host.replyDone(['high-five'], 'gene'); await r.pass(2_000); r.answer('taken');
  assert.match((await ask()).text, /你们击了掌/u); // the reply to it fails
  await ask(visitor); r.host.replyDone([], 'gene');
  assert.match((await ask()).text, /你们击了掌/u);
});

test('cancelled (the character changed, she was hidden) before her hand went up: it does not, then or later; the next reply may', async () => {
  const r = rig();
  r.host.replyDone(['high-five'], 'gene'); r.host.cancel(); await r.pass(60_000); assert.equal(r.offers().length, 0); assert.deepEqual(r.journal, []);
  r.host.replyDone(['high-five'], 'gene'); r.set.who = 'mumi'; await r.pass(60_000); assert.equal(r.offers().length, 0, 'nor by the next one');
  r.host.replyDone(['high-five'], 'mumi'); await r.pass(2_000); assert.equal(r.offers().length, 1);
});

test('the first one after a start waits for her ledger, once', async () => {
  const r = rig({ loaded: false });
  r.host.replyDone(['high-five'], 'gene'); await r.pass(2_000); await r.pass(0); assert.equal(r.offers().length, 1);
  r.answer('not-taken'); await r.pass(60_000); assert.equal(r.offers().length, 1);
});

test('one hand a reply: with a half gesture in it too, that one goes out', async () => {
  const r = rig(); r.host.replyDone(['high-five', 'half-pinky'], 'gene'); await r.pass(60_000); assert.equal(r.offers().length, 0);
});

test('her mood shows in the same high five: glad, livelier; sleepy, slower; at her baseline as before', async () => {
  const style = async (values: Partial<HandsMood['values']>, A: number) => { const r = rig(); r.set.values = V(values); r.set.A = A; r.host.replyDone(['high-five'], 'gene'); await r.pass(2_000); return r.offers()[0]!.style; };
  const base = await style({}, 0.1), glad = await style({ D: 92 }, 0.1), sleepy = await style({}, 0.9);
  assert.equal(base.lively, 0); assert.ok(glad.lively > 0.5, String(glad.lively)); assert.equal(base.sleepy, false); assert.equal(sleepy.sleepy, true);
});

test('what she reads says what the mark is and how often today, never when to write it; the counts are the ledger\'s', async () => {
  assert.equal(highFiveWritten([' High-Five ']), true); for (const none of [[], ['half-five'], ['high-five|x'], null, undefined]) assert.equal(highFiveWritten(none as never), false);
  for (const language of ['zh-CN', 'en']) for (const line of [highFiveLine(language), highFiveLine(language, 2, 14), highFiveNewsLine('met', language), highFiveNewsLine('not-done', language)])
    assert.ok(!/应该|必须|不要|别|的时候写|做完|完成|must|should|when (?:the user|you)/iu.test(line), line);
  const r = rig(); assert.doesNotMatch(r.host.turnLine('gene'), /今天/u);
  r.host.replyDone(['high-five'], 'gene'); await r.pass(2_000); r.answer('not-taken'); await r.pass(14 * 60_000);
  assert.match(r.host.turnLine('gene'), /今天你抬手等过 1 次击掌，上一次是 14 分钟前/u);
  r.set.language = 'en'; assert.ok(!/[一-鿿]/u.test(r.host.turnLine('gene')));
});

test('the mark in whatever bracket leaves her words; a reply of nothing else has its grey line, and the journal its reason, in both languages', () => {
  for (const written of ['⟪high-five⟫', '⟦high-five⟧', '【high-five】']) { const { text, alarms } = filterSpeechBeats(`好耶！${written}`); assert.equal(text, '好耶！'); assert.deepEqual(alarms, ['high-five']); }
  assert.equal(filterSpeechBeats('give me a high-five!').text, 'give me a high-five!');
  assert.equal(markOnlyLine(['high-five']), '（想伸手等你碰一下）'); assert.equal(greyLineForUi({ performanceOnly: true, beats: [], line: markOnlyLine(['high-five']) }), '（想伸手等你碰一下）');
  const entry = buildJournalEntry({ type: 'hands', characterId: 'gene', use: 'high-five', outcome: 'taken', why: ['reply'] }, new Date(2026, 11, 25, 9, 5).getTime())!;
  const fill = (source: string, values: readonly unknown[]) => values.reduce<string>((s, v, i) => s.replace(`{${i}}`, String(v)), source);
  assert.equal(describeJournalEntry(entry, (source, ...values) => fill(source, values)), '09:05 你们击了掌（击掌，她在回复里自己想的）');
  assert.ok(!/[一-鿿]/u.test(describeJournalEntry(entry, (source, ...values) => fill((JOURNAL_EN as Record<string, string>)[source] ?? source, values))));
});
