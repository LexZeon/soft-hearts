// I-287, the three wording choices of 2026-12-21 (docs/claude/2026-12-21-i287-tried-as-user.md): she was in her own world while the user was away
// (the chat lines), the user is not in that time (the call and the check of what comes back), and entries are written as "I".
import assert from 'node:assert/strict';
import test from 'node:test';
import { herDayChatLines } from '../shared/memory/her-day/chat-lines';
import { createInnerLoopSource } from '../electron/memory/her-day/inner-loop-source';
import { createSaidNow } from '../electron/memory/her-day/said-now';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import type { LastStop } from '../shared/foundation/app-session';
import { acceptEntries, type EntryFilterContext } from '../shared/memory/her-day/filter';
import { innerLoopDayPrompt, joinPrompt, returnPrompt } from '../shared/memory/her-day/prompts';
import { planReturn } from '../shared/memory/her-day/timeline';
import type { HerDayBlock, HerDayLanguage, UnseenSpan } from '../shared/memory/her-day/types';
import { userPresent } from '../shared/memory/her-day/user-presence';
import { at, calendar, emptyRecord, ORDER_WORDS_EN, ORDER_WORDS_ZH, world } from './her-day-support';
import { FIRST, HOUR, MIN, makeWorld, stamp, type World } from './her-day-host-support';

const GAP: UnseenSpan = { from: at('2026-12-09', '23:10'), to: at('2026-12-10', '07:30'), reason: 'sleep' };
const SEEN: Extract<HerDayBlock, { kind: 'seen' }> = { kind: 'seen', id: 's1405', from: at('2026-12-10', '14:05'), to: at('2026-12-10', '14:50'), activity: 'humming' };

const lines = (language: HerDayLanguage, awayNames: boolean, page = world()) => herDayChatLines({ language, calendar, now: at('2026-12-10', '08:00'), today: null, yesterday: null,
  older: [], firstTurnToday: true, userText: '', world: page, factsText: 'FACTS', awayNames });

test('A: with a stretch she has not written about, the chat lines say she was in her own world; otherwise not a word more', () => {
  assert.match(lines('zh-CN', true), /^FACTS\n她不在用户屏幕上的那段时间里，她在自己的世界里过着。\n/u);
  assert.match(lines('en', true), /^FACTS\nWhile she was not on the user's screen, she was living in her own world\.\n/u);
  // Also for a character whose world page is not written yet.
  assert.match(lines('zh-CN', true, { items: [] } as never), /她在自己的世界里过着/u);
  assert.equal(lines('zh-CN', false), 'FACTS');
  assert.equal(lines('en', false), 'FACTS');
  for (const text of [lines('zh-CN', true), lines('en', true)]) { assert.doesNotMatch(text, ORDER_WORDS_ZH); assert.doesNotMatch(text, ORDER_WORDS_EN); }
});

test('B and C: the call about a stretch says the user was not there, asks for entries as "I" and for at least one', () => {
  const zh = joinPrompt(returnPrompt({ language: 'zh-CN', gap: GAP, plan: planReturn(GAP, calendar), calendar, next: [], world: world() }));
  assert.match(zh, /用户不在那里/u);
  assert.match(zh, /她用“我”写的一句话/u);
  assert.match(zh, /最少 1 条，最多 2 条/u);
  assert.doesNotMatch(zh, /怎么说/u); // "how she says it" was read as her spoken line: the entries did not come (measured 4 of 6)
  const en = joinPrompt(returnPrompt({ language: 'en', gap: GAP, plan: planReturn(GAP, calendar), calendar, next: [], world: world() }));
  assert.match(en, /the user was not there/u);
  assert.match(en, /one sentence written by her as "I"/u);
  assert.match(en, /at least 1 and at most 2/u);
  for (const text of [zh, en]) { assert.doesNotMatch(text, ORDER_WORDS_ZH); assert.doesNotMatch(text, ORDER_WORDS_EN); }
});

test('C: the entry about a stretch of screen time is asked as "I" too', () => {
  const zh = joinPrompt(innerLoopDayPrompt({ language: 'zh-CN', block: SEEN, entriesToday: 0, calendar, world: world() }));
  const en = joinPrompt(innerLoopDayPrompt({ language: 'en', block: SEEN, entriesToday: 0, calendar, world: world() }));
  assert.match(zh, /她用“我”写的一句话/u);
  assert.match(en, /one sentence written by her as "I"/u);
});

// 2026-12-24 (her day, the second look before switching it on): the call did not say that the stretch was on the user's screen, so she wrote she had
// been somewhere in her own world (at the flower shop counter, staring at the sea) while the user was watching her on screen.
test('the call about a stretch of screen time says she was on the user\'s screen then', () => {
  assert.match(joinPrompt(innerLoopDayPrompt({ language: 'zh-CN', block: SEEN, entriesToday: 0, calendar, world: world() })), /刚结束的一段：s1405 14:05-14:50，她在用户的屏幕上，/u);
  assert.match(joinPrompt(innerLoopDayPrompt({ language: 'en', block: SEEN, entriesToday: 0, calendar, world: world() })), /s1405 14:05-14:50, she was on the user's screen, /u);
});

const present = (text: string, language: HerDayLanguage = 'zh-CN', userNames: string[] = [], worldNames: string[] = []) => userPresent(text, { language, userNames, worldNames });

test('B: the user as somebody there, or doing something, is seen', () => {
  for (const text of ['搭档梦里的事绕来绕去，他去吃牛肉面。', '你昨晚陪我看了星星。', '我给你跳了一支舞。', '用户睡前又放了那首歌。', '和你一起数铜齿轮。', '阿远帮我上了发条。'])
    assert.equal(present(text, 'zh-CN', ['阿远']), true, text);
  for (const text of ['You watched the gulls with me.', 'Robin trimmed the wick while I counted.', 'Sat on the steps and showed you the log.', 'Your ramen smelled good from here.'])
    assert.equal(present(text, 'en', ['Robin']), true, text);
});

test('B: thinking of the user, keeping something for them, and the time they were not there pass', () => {
  for (const text of ['数齿轮的时候想起了你。', '在河堤上等你回来。', '捡到一颗亮的，留给阿远。', '给你留了一颗铜齿轮。', '你不在的时候，我把钟都上了一遍。', '阿灰问我「你去哪了」。', '阿灰冲窗外喊「喂，你又偷吃了」。', '拼了一个迷你齿轮。', '我把钟擦了一遍。'])
    assert.equal(present(text, 'zh-CN', ['阿远']), false, text);
  for (const text of ['Thought about you on the tide steps.', 'Saved a shell for Robin.', 'Trimmed the wick while you were away.', 'Wrote it down to tell you later: no, want to show you the log.', 'Button said "where are you" and left.', 'Read the old logbook.'])
    assert.equal(present(text, 'en', ['Robin']), false, text);
  assert.equal(present('喂了喂小你。', 'zh-CN', [], ['小你']), false, 'a name on her world page is not the user');
});

const context: EntryFilterContext = { language: 'zh-CN', bannedPhrases: [], addressTerms: ['她叫对方主人'], userNames: ['阿远'], looksLikeNote: () => false, at: at('2026-12-10', '08:00') };

test('B: the check drops such an entry about a stretch nobody saw, and only there', () => {
  const unseen: HerDayBlock = { kind: 'unseen', id: 'u0000', from: at('2026-12-10', '00:00'), to: at('2026-12-10', '07:30'), reason: 'sleep' };
  const record = emptyRecord('2026-12-10', [unseen, SEEN]);
  const run = (source: 'return' | 'inner-loop' | 'chat', block: string, text: string) => acceptEntries({ records: [record], world: world(), drafts: [{ block, text }], source, context, defaultDate: '2026-12-10' });
  for (const text of ['主人陪我看了一夜的月亮。', '阿远帮我上了发条。', '你半夜起来喝了水。']) {
    const out = run('return', 'u0000', text);
    assert.deepEqual([out.kept.length, out.dropped[0]?.reason], [0, 'user-present'], text);
    assert.equal(run('chat', 'u0000', text).dropped[0]?.reason, 'user-present', 'a line she said about that time too');
  }
  assert.equal(run('return', 'u0000', '烤面包的时候想起了阿远。').kept.length, 1);
  // Her own screen time: the user may well have been there.
  assert.equal(run('inner-loop', 's1405', '你在旁边打字，我哼了首歌。').kept.length, 1);
});

test('B: the name she calls the user, as the card port gives it, reaches the check in the app\'s own store', async () => {
  const w = makeWorld({ start: stamp('2026-12-10', '12:00') });
  try {
    w.state.card = { ...w.state.card, userNames: ['阿远'] };
    w.state.lastStop = { at: stamp('2026-12-10', '09:00'), closedMs: 3 * HOUR, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
    w.tickAt(stamp('2026-12-10', '12:00'));
    const view = await w.host.returnView(FIRST);
    const piece = view!.items[0].plan.pieces[0];
    const out = await w.host.accept({ characterId: FIRST, source: 'return', drafts: [{ block: `${piece.date}/${piece.block.id}`, text: '阿远帮我上了发条。' }] });
    assert.deepEqual([out.kept.length, out.dropped[0]?.reason], [0, 'user-present']);
  } finally { w.cleanup(); }
});

// Review of 12-21: a mention of the user is not the user being there. What she keeps, brings or wants to tell for the user stays.
const KEPT_ZH = ['昨晚我折了只纸鹤，打算送给你。', '摘了几朵野花带回来给你。', '在河边捡了块圆石头，回来拿给你看。', '我去看了场雨，下次跟你讲。', '集市上看见一顶帽子，觉得很配你。',
  '可惜你没看到。', '也做了你那一份。', '给你折了一只纸鹤。', '这朵花你应该会喜欢。', '想和你一起看。', '你喜欢的那首歌我哼了一遍。',
  '看见一朵跟你一样倔的花。', '这个对你来说可能很无聊。', '云的形状和你的发旋似的。'];
const KEPT_EN = ['I picked a shell on the beach for you.', 'I brought some flowers back for you.', 'I made tea and set a cup out for you.', 'Found a hat that would suit you.',
  'You would have liked the rain.', 'I want to tell you about the gulls.', 'Folded a paper crane to give you.', 'The kind of moon you like came up.',
  'I folded it with you in mind.'];
const CLAIMS_ZH = ['你昨晚陪我看了星星。', '昨晚你又放了那首歌。', '夜里你起来喝了水。', '我正数齿轮，你就进来了。', '我看着你睡着了。', '我抱了抱你。', '我给你看了那块石头。', '我跟你说了晚安。', '灯还亮着，原来是你在打字。'];
const CLAIMS_EN = ['You said goodnight and left the lamp on.', 'I hugged you by the door.', 'I showed you the log.', 'Sat next to you until dawn.', 'Then you came in with tea.', 'Robin and I watched the tide.', 'You and I sang until dawn.'];

test('B: what she keeps, brings or wants to tell for the user is not the user being there', () => {
  for (const text of KEPT_ZH) assert.equal(present(text), false, text);
  for (const text of KEPT_EN) assert.equal(present(text, 'en'), false, text);
});

test('B: the user doing something, or her doing something with or to them, is still seen', () => {
  for (const text of CLAIMS_ZH) assert.equal(present(text), true, text);
  for (const text of CLAIMS_EN) assert.equal(present(text, 'en', ['Robin']), true, text);
});

/** The app was closed from 23:10 to 08:20; it is 08:30. */
async function night(): Promise<{ w: World; gapTo: number }> {
  const knobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
  const stop: LastStop = { at: stamp('2026-12-09', '23:10'), closedMs: 9 * HOUR + 10 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
  const w = makeWorld({ start: stamp('2026-12-10', '08:30'), knobs });
  w.state.lastStop = stop;
  w.tickAt(stamp('2026-12-10', '08:30'));
  await w.host.saveGeneratedWorld(FIRST, world());
  return { w, gapTo: stop.at + stop.closedMs };
}
const written = (w: World) => w.host.core.store.days(FIRST).flatMap(day => day.entries);

test('B: what she tells the user she did that night, with something kept for them, is written down from the chat', async () => {
  const { w } = await night();
  try {
    const said = createSaidNow(w.host);
    const piece = '昨晚我折了只纸鹤，打算送给你';
    const out = await said.record({ characterId: FIRST, userText: '你昨晚干嘛了', reply: piece + '。' }, { text: piece, when: 'away' });
    assert.equal(out.kept, true, JSON.stringify(out));
    assert.deepEqual(written(w).map(e => [e.source, e.text]), [['chat', piece]]);
    const claim = '昨晚你陪我看了星星';
    assert.equal((await said.record({ characterId: FIRST, userText: '你昨晚干嘛了', reply: claim + '。' }, { text: claim, when: 'away' })).reason, 'user-present');
  } finally { w.cleanup(); }
});

const claimAnswer = { hasAway: true, away: [{ block: '2026-12-09/u2310', text: '你半夜起来陪我看月亮。' }] };

test('the call when the user comes back: an answer the check emptied is asked again, no more often than a failed call', async () => {
  const { w, gapTo } = await night();
  try {
    const source = createInnerLoopSource(w.host);
    for (let ask = 1; ask <= HER_DAY_KNOBS.live.returnAttempts; ask++) {
      const call = await source.begin(FIRST);
      assert.ok(call, 'ask ' + ask);
      await call.settle(claimAnswer);
      assert.equal(written(w).length, 0);
      assert.notEqual(w.host.core.ledger(FIRST).writtenUntil, gapTo, 'the stretch is still open after ask ' + ask);
    }
    assert.equal(await source.begin(FIRST), null, 'the ask ends');
    assert.equal(w.host.core.ledger(FIRST).writtenUntil, gapTo);
  } finally { w.cleanup(); }
});

test('the call when the user comes back: an empty list, or one entry kept beside a dropped one, still counts as written', async () => {
  for (const away of [[], [...claimAnswer.away, { block: '2026-12-10/u0000', text: '在小木屋里待着' }], [...claimAnswer.away, { block: '2026-12-10/u0000', text: '' }, { block: '2026-12-10/u0000', text: 'only English here, a long line' }]]) {
    const { w, gapTo } = await night();
    try {
      const call = await createInnerLoopSource(w.host).begin(FIRST);
      await call!.settle({ hasAway: true, away });
      assert.equal(w.host.core.ledger(FIRST).writtenUntil, gapTo, JSON.stringify(away));
    } finally { w.cleanup(); }
  }
});
