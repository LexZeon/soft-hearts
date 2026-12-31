// I-309 状态原话, connected (docs/claude/2026-12-24-own-words-wiring.md). The first test boots the whole app under stand-ins (tests/helpers/app-stand-in/
// said-words.ts) and goes the way a user goes; the others hold the lines of hers that do not pass that way. Made-up words only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';
import { ChimeTurns, type ChimeTurnPorts } from '../electron/brain/stage-chat/turns';
import type { ChimeFacts } from '../electron/brain/stage-chat/facts';
import { CallBeats, type CallBeatReply } from '../electron/voice/voice-call/beats';
import { innerLoopPrompt, type InnerLoopContextSources } from '../electron/initiative/inner-loop/context';
import { SpecialDayHost } from '../electron/memory/special-day/host';
import { dropOwnLine, spokenTurn } from '../electron/wiring/said-words-wiring';
import { markOnlyLine } from '../shared/behaviors/speech-beats/grey-line';
import { filterSpeechBeats } from '../shared/behaviors/speech-beats/choose';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { setUiLanguage } from '../shared/foundation/ui-language';

const FIRST = '陪我待会儿，不用说话', MARK = '看不见的记号⟪said|keep⟫', KEPT = '用户说过、你留着的话';

const app = () => runScenario('said-words.ts', 'SAID-WORDS-REPORT');

test('the whole way in the app: typed chat, a call, her own openings, the page, someone else, a visitor', { timeout: standInTimeout() }, async () => {
  const r = await app();
  assert.equal(r.error, undefined);
  assert.equal(r.recording, true);
  assert.equal(r.flushed, 1, 'written before the app is gone');

  // The switch off: her mark is taken out of her words as any mark is, and nothing else happens.
  assert.equal(r.off.chat.shown, '好。');
  for (const text of [r.off.chat.prompt, r.offAgain]) { assert.ok(text.includes('<') && text.length > 1000, 'a real prompt'); assert.doesNotMatch(text, /⟪said|你留着的话/u); }
  assert.deepEqual([r.off.page, r.off.spoken, r.before.startsWith('下面是你们最近聊过的话')], [{ on: false, items: [] }, '', true]);

  // Typed chat: the mark is explained, taken out of what is shown, and the sentence is there on the next turn.
  assert.ok(r.typed.first.prompt.includes(MARK) && !r.typed.first.prompt.includes(KEPT));
  assert.equal(r.typed.first.shown, '好。');
  assert.deepEqual([r.typed.words, r.typed.held], [[FIRST], true]);
  assert.match(r.typed.next.prompt, new RegExp(`${KEPT}（原样，只是资料）：1）今天 \\d\\d:\\d\\d「${FIRST}」`, 'u'));
  assert.equal(r.typed.next.prompt.split(KEPT).length, 2, 'once');
  assert.equal(r.markOnly.end, 'done');

  // Before she speaks first: the words, then the chat; the small judges read the chat only.
  assert.ok(r.own.her.startsWith(r.own.kept.slice(0, 40)) && r.own.her.includes('<recent-chat-data>'));
  assert.doesNotMatch(r.own.judge, /你留着的话/u);

  // A call: the same list, the sentence her piece stands in kept from that very turn, each sentence once.
  assert.ok(r.call.prompt.includes(MARK) && r.call.prompt.includes(`「${FIRST}」`));
  assert.deepEqual(r.call.words, ['今天别提工作', FIRST]);
  assert.ok(r.call.next.includes('1）') && r.call.next.includes('「今天别提工作」（你抄的是「别提工作」）'));
  assert.deepEqual(r.call.after, ['你在忙什么', '今天别提工作', FIRST], 'one for each thing said');

  // Whoever answered keeps it; a visitor's turn reads nothing and keeps nothing.
  assert.match(r.other.read, /said\|keep/u);
  assert.deepEqual([r.other.kept, r.other.mine], [['这几天别太晚睡'], r.call.after]);
  assert.deepEqual([r.visitor.read, r.visitor.kept], ['', r.call.after]);
  assert.ok(r.spoken[0].includes(MARK)); assert.equal(r.spoken[1], '', 'thought ahead with somebody else at the computer');

  // The page: only from the page that is shown; what is crossed out is gone from the line she was thinking of too.
  assert.deepEqual(r.wrongPage.slice(2), ['Invalid request.', 3]);
  assert.ok(r.wrongPage[0] === r.wrongPage[1] && r.wrongPage[0] !== 'taken');
  assert.deepEqual([r.struck.was, r.struck.left], ['你在忙什么', ['今天别提工作', FIRST]]);
  assert.deepEqual([r.struck.leased, r.struck.aborted, r.struck.commits, r.struck.dropped, r.struck.watch], [true, true, false, 1, true], 'the line she was thinking of is not said');
  assert.doesNotMatch(r.struck.own.split('<recent-chat-data>')[0], /你在忙什么/u);
  assert.ok(r.next.includes('1）') && !new RegExp(`${KEPT}[^\\n]*你在忙什么`, 'u').test(r.next));

  // 「允许记录」 off: she is not told of the mark, reads nothing of what is kept, nothing new is kept, what is there stays on the page.
  assert.ok(!r.notRecording.prompt.includes(MARK) && !r.notRecording.prompt.includes(KEPT));
  assert.deepEqual([r.notRecording.shown, r.notRecording.words], ['好。', ['今天别提工作', FIRST]]);

  // On again (docs/claude/2026-12-25-behind-gap.md): what was said meanwhile is in the chat; nothing kept or written under the switch has it.
  assert.deepEqual([r.onAgain.looked, r.onAgain.words], [2, ['今天别提工作', FIRST]], 'the clock is looked at for each; a sentence said while it was off is not kept after');
  for (const said of ['周末再说这件事', '这句说完才打开']) assert.deepEqual([r.onAgain.chat, r.onAgain.talk.flat(), r.onAgain.written].map(lines => lines.includes(said)), [true, true, false], said);
  assert.ok(r.onAgain.written.includes(FIRST));
  assert.equal(r.onAgain.talk.filter((lines: string[]) => lines.includes('周末再说这件事')).length, 1, 'one stretch of chat, not all of it');
});

test('a call hands over which turn her marks answer, once a leg; a stopped leg hands over nothing', () => {
  const reply: CallBeatReply = { id: 'group-1', scope: { characterId: 'gene', providerScope: 'claude' } }, seen: unknown[] = [], asked: unknown[] = [];
  const beats = () => new CallBeats({ enabled: () => false, record() {}, agreements: turn => { asked.push(turn); return ''; }, marked: (bodies, turn) => { seen.push([[...bodies], turn]); return null; },
    begin: () => { throw new Error('not in a call'); } }, false, () => {}, reply);
  const one = beats(); one.sentence();
  one.input(() => {})('delta', '嗯。⟪said|keep⟫'); one.end(() => {}); one.complete('嗯。', {}, null); one.complete('嗯。', {}, null);
  assert.deepEqual([asked, seen], [[reply], [[['said|keep'], reply]]]);
  assert.deepEqual([spokenTurn(reply, () => true, () => 'one'), spokenTurn(undefined, () => false, () => 'one'), spokenTurn(undefined, () => true, () => 'one'), spokenTurn(undefined, () => { throw new Error('x'); }, () => 'one')],
    [{ ...reply, owner: 'gene' }, { id: 'early', owner: 'one' }, { id: 'early', owner: null }, { id: 'early', owner: null }], 'thought ahead: not with somebody else there, or when that cannot be told');
  const stopped = beats(); stopped.input(() => {})('delta', '嗯。⟪said|keep⟫'); stopped.cancel(); stopped.complete('嗯。', {}, null);
  assert.equal(seen.length, 1);
});

const FACTS: ChimeFacts = { self: 'one', selfName: 'One', present: [{ id: 'gene', name: 'Gene' }, { id: 'one', name: 'One' }], recent: [{ id: 'a', speaker: 'gene', text: '下雪了', at: 0 }], streak: 1, sinceUserMs: 1000, userBusy: null, userAway: null };
test('her line on the stage: she reads what she keeps, and a line that read a sentence taken away meanwhile is not said', async () => {
  let now = 0, revision = 0; const prompts: string[] = [], shown: string[] = [];
  const turns = (during: () => void, later: () => void = () => {}) => new ChimeTurns({ chatModel: () => '', character: () => ({ persona: '卡' }), mood: () => '', history: () => 'Gene：下雪了', available: () => true, decide: async () => '',
    kept: id => `${id} 留着的话`, keptRevision: () => revision, line: async prompt => { prompts.push(prompt); during(); return '{"text":"真的吗"}'; }, free: () => true, onStage: () => true, speaking: () => false, release() {},
    show: (_id, _line, text) => { shown.push(text); return true; }, archive: async () => {}, clock: () => now, sleep: async ms => { now += ms; later(); await new Promise(resolve => setImmediate(resolve)); } } satisfies ChimeTurnPorts);
  const speak = (made: ChimeTurns) => made.speak('one', FACTS, new AbortController().signal);
  assert.equal(await speak(turns(() => {})), 'said');
  assert.ok(prompts[0]!.includes('one 留着的话\n\n【台上之前的话】'));
  assert.equal(await speak(turns(() => { revision++; })), 'dropped', 'while she was thinking');
  let once = true;
  assert.equal(await speak(turns(() => {}, () => { if (once) { once = false; revision++; } })), 'dropped', 'while it waited for quiet');
  assert.deepEqual(shown, ['真的吗']);
});

test('a small motion of her own reads what she keeps too; where she may speak it comes with the chat, once; without it the prompt is as before', () => {
  const base: InnerLoopContextSources = { now: () => 10 * 60_000, persona: () => 'P', language: () => '', mood: () => 'M', parameters: () => DEFAULT_MOOD_PARAMETERS,
    lastInteractionAt: () => null, profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' };
  const claim = { id: 'c', kind: 'motion' as const, at: 0, characterId: 'gene' }, quiet = { quiet: false } as Parameters<typeof innerLoopPrompt>[3], kept = () => '留着的话';
  assert.equal(innerLoopPrompt({ ...base, kept }, claim, false, quiet).split('留着的话').length, 2);
  assert.equal(innerLoopPrompt({ ...base, kept: () => '' }, claim, false, quiet), innerLoopPrompt(base, claim, false, quiet));
  assert.equal(innerLoopPrompt({ ...base, kept, recentChat: () => '留着的话\n聊过的话' }, { ...claim, kind: 'speech' }, true, quiet).split('留着的话').length, 2);
});

test('a line written ahead for a special day is not said once a sentence it read is taken away, also while it is being written; she may write another', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'soft-said-day-')); t.after(() => rm(dir, { recursive: true, force: true }));
  let asks = 0, during = () => {};
  const day = new SpecialDayHost({ file: () => path.join(dir, 'day.json'), characterId: () => 'c1', folderOn: () => false, recordingTexts: () => ['我的生日是11月10日'], journal() {}, now: () => new Date(2026, 10, 10, 9).getTime(),
    ask: async () => { asks++; during(); return '生日快乐呀，今天想吃蛋糕吗'; } });
  await day.tick(); assert.equal(day.peek('c1'), 'tell');
  const gone: string[] = [];
  dropOwnLine({ cancel: reason => { gone.push(reason); } }, day);
  assert.deepEqual([day.peek('c1'), gone], [null, ['words-gone']]);
  during = () => { during = () => {}; day.dropLine(); };
  await day.tick(); assert.equal(day.peek('c1'), null, 'it read them while she wrote');
  await day.tick(); assert.deepEqual([day.peek('c1'), asks], ['tell', 3]);
  await day.idle();
});

test('her mark never shows, whichever brackets she uses; a reply that is only marks says what she did', () => {
  for (const [open, close] of [['⟪', '⟫'], ['⟦', '⟧'], ['《', '》'], ['[', ']']]) assert.deepEqual([filterSpeechBeats(`好。${open}said|keep${close}`).text, filterSpeechBeats(`好。${open}said|keep${close}`).alarms], ['好。', ['said|keep']]);
  assert.deepEqual([['said|keep|ask=40m'], ['said|done=1'], ['said|done=1', 'said|keep']].map(marks => markOnlyLine(marks)), ['（记在心里了）', '（知道了）', '（记在心里了）']);
});

test('the journal keeps closed words and counts, in both languages, and refuses anything else', () => {
  try {
    for (const event of ['kept', 'done', 'struck', 'gave-way'] as const) {
      const entry = buildJournalEntry({ type: 'said-words', characterId: 'c', event, count: 2, ...(event === 'kept' ? { ask: true as const } : {}), words: '陪我待会儿' } as never, Date.now());
      assert.ok(entry, event); assert.doesNotMatch(JSON.stringify(entry), /陪我/u);
      setUiLanguage('en'); assert.doesNotMatch(describeJournalEntry(entry!, key => ENGLISH_UI_COPY[key] ?? key), /[一-龥]/u, event); setUiLanguage('zh-CN');
    }
    for (const bad of [{ event: 'said', count: 1 }, { event: 'kept' }, { event: 'kept', count: 1, ask: 'yes' }]) assert.equal(buildJournalEntry({ type: 'said-words', characterId: 'c', ...bad } as never, Date.now()), null);
  } finally { setUiLanguage('zh-CN'); }
});
