// I-287, 2026-12-24 (docs/claude/2026-12-24-her-day-trial.md, the last section): while she is on the user's screen the user is looking at her there. A character with a
// world of her own wrote that she had been in it (at the shop counter, listening to the train's wheels). Where she was is the app's record, not hers to remember: it is
// said to her as a fact, she is asked only what was on her mind, and the recorded place stands beside the entry wherever it is read again (the chat, the evening, the page).
import assert from 'node:assert/strict';
import test from 'node:test';
import { herDayChatLines } from '../shared/memory/her-day/chat-lines';
import { acceptEntries } from '../shared/memory/her-day/filter';
import { eveningPrompt, innerLoopDayPrompt, joinPrompt } from '../shared/memory/her-day/prompts';
import { saidFieldSentence } from '../shared/memory/her-day/said-now';
import type { HerDayBlock, HerDayEntry, HerDayLanguage, HerDayRecord } from '../shared/memory/her-day/types';
import { entryWhere } from '../shared/memory/her-day/words';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { HER_LIFE_TABLE, type HerLifeActivity } from '../shared/stage';
import { whereWords } from '../src/memory/her-day-words';
import { at, calendar, emptyRecord, ORDER_WORDS_EN, ORDER_WORDS_ZH, world } from './her-day-support';
import { FIRST, makeWorld, settle, stamp } from './her-day-host-support';

const SEEN: Extract<HerDayBlock, { kind: 'seen' }> = { kind: 'seen', id: 's1500', from: at('2026-12-10', '15:00'), to: at('2026-12-10', '15:22'), activity: 'daydream' };
const AWAY: HerDayBlock = { kind: 'unseen', id: 'u0000', from: at('2026-12-10', '00:00'), to: at('2026-12-10', '08:30'), reason: 'closed' };
const WITH: HerDayBlock = { kind: 'with-you', id: 'w1000', from: at('2026-12-10', '10:00'), to: at('2026-12-10', '10:20'), chats: 1, pats: 0, feeds: 0 };
const entry = (id: string, block: string, text: string, extra: Partial<HerDayEntry> = {}): HerDayEntry =>
  ({ id, block, at: at('2026-12-10', '15:25'), text, source: 'inner-loop', keep: false, tell: 'private', uses: [], ...extra });
const ACTIVITIES = Object.keys(HER_LIFE_TABLE) as HerLifeActivity[];
const LANGUAGES: readonly HerDayLanguage[] = ['zh-CN', 'en'];

test('the call about a stretch of screen time: she was on the screen and not in her own world, the app has it, and only what was on her mind is asked', () => {
  for (const activity of ACTIVITIES) {
    const zh = innerLoopDayPrompt({ language: 'zh-CN', block: { ...SEEN, activity }, entriesToday: 0, calendar, world: world() }).changing;
    const en = innerLoopDayPrompt({ language: 'en', block: { ...SEEN, activity }, entriesToday: 0, calendar, world: world() }).changing;
    assert.match(zh, /她在用户的屏幕上，.*这段时间她不在自己的世界里。她在哪里、在做什么，程序已经记下了/u);
    assert.match(en, /she was on the user's screen, .*she was not in her own world\. The app has recorded where she was and what she was doing/u);
    assert.match(zh, /"text":"那段时间她心里想的，她用“我”写的一句话/u);
    assert.match(en, /"text":"what was on her mind then, one sentence written by her as "I"/u);
    for (const text of [zh, en]) { assert.doesNotMatch(text, ORDER_WORDS_ZH); assert.doesNotMatch(text, ORDER_WORDS_EN); }
  }
});

// The same call said "the user's screen" and never who that is: as herself, a character read it as someone she does not know ("half an hour on a stranger's screen", "我在别人的屏幕里").
// It rides on a call written about "you" and "the user", so the text has to say that the two are one person. A fact, in both languages, for every state of hers.
test('the call about a stretch of screen time says who the user is: the person she talks with, the "you" of what she writes', () => {
  for (const activity of ACTIVITIES) for (const language of LANGUAGES) {
    const text = innerLoopDayPrompt({ language, block: { ...SEEN, activity }, entriesToday: 0, calendar, world: world() }).changing;
    const [stretch, format] = text.split('\n');
    assert.match(stretch, language === 'en' ? /the user's screen, .*The user is the person she talks with, the one she calls "you"\./u : /用户的屏幕上，.*用户就是和她说话的那个人，她说的“你”就是用户。/u, activity);
    assert.doesNotMatch(format, /the user|用户/u, 'said once, as a fact about the stretch: the shape of the answer asks nothing about it');
    assert.doesNotMatch(text, ORDER_WORDS_ZH); assert.doesNotMatch(text, ORDER_WORDS_EN);
  }
  for (const language of LANGUAGES) assert.equal(innerLoopDayPrompt({ language, block: null, entriesToday: 0, calendar, world: world() }).changing, '', 'nothing without a stretch');
});

test('where an entry was is read from the stretch it hangs on, for every state of hers and in both languages; one on no stretch says nothing', () => {
  const blocks = [SEEN, AWAY, WITH];
  assert.deepEqual(LANGUAGES.map(l => entryWhere({ block: 's1500' }, blocks, l)), ['在用户的屏幕上发呆', "on the user's screen, daydreaming"]);
  assert.deepEqual(LANGUAGES.map(l => entryWhere({ block: 'u0000' }, blocks, l)), ['在自己的世界里', 'in her own world']);
  assert.deepEqual(LANGUAGES.map(l => entryWhere({ block: 'w1000' }, blocks, l)), ['在用户的屏幕上', "on the user's screen"]);
  for (const l of LANGUAGES) { assert.equal(entryWhere({ block: '' }, blocks, l), ''); assert.equal(entryWhere({ block: 'gone' }, blocks, l), ''); }
  for (const activity of ACTIVITIES) {
    assert.match(entryWhere({ block: 's1500' }, [{ ...SEEN, activity }], 'zh-CN'), /^在用户的屏幕上./u);
    assert.match(entryWhere({ block: 's1500' }, [{ ...SEEN, activity }], 'en'), /^on the user's screen, ./u);
    assert.match(whereWords({ kind: 'seen', activity }), /^在你的屏幕上./u, 'the page');
  }
  assert.equal(whereWords({ kind: 'unseen' }), '在她自己的世界里');
  assert.equal(whereWords({ kind: 'with-you' }), '在你的屏幕上');
});

test('an entry whose words put her in her own world while she was on the screen comes back with the place the app recorded: today, yesterday, an older day, the evening', () => {
  const words = 'I was listening to the wheels.', head = "15:00-15:22 on the user's screen, daydreaming; what was on her mind: I was listening to the wheels.";
  const day = (date: string): HerDayRecord => ({ ...emptyRecord(date, [SEEN]), entries: [entry('e1', 's1500', words, { tell: 'for-you' })] });
  const base = { language: 'en' as const, calendar, now: at('2026-12-10', '16:00'), today: null, yesterday: null, older: [], firstTurnToday: true, userText: '', world: world() };
  for (const [name, text] of Object.entries({
    today: herDayChatLines({ ...base, today: day('2026-12-10') }),
    yesterday: herDayChatLines({ ...base, yesterday: day('2026-12-09') }),
    older: herDayChatLines({ ...base, older: [day('2026-12-03')], userText: 'did you hear the wheels' }),
    evening: joinPrompt(eveningPrompt({ language: 'en', record: day('2026-12-10'), calendar, world: world() })),
  })) assert.ok(text.includes(head), `${name}: ${text}`);
  const zh = herDayChatLines({ ...base, language: 'zh-CN', today: { ...emptyRecord('2026-12-10', [SEEN]), entries: [entry('e1', 's1500', '在柜台边犯困。')] } });
  assert.ok(zh.includes('15:00-15:22 在用户的屏幕上发呆，心里想的：在柜台边犯困。'), zh);
});

test('the page gets the place with the entry, from the app\'s own record of the day', async () => {
  const w = makeWorld({ start: stamp('2026-12-10', '15:00') });
  try {
    for (let m = 0; m <= 25; m++) {
      if (m >= 22) w.state.life = [{ activity: 'drowsy', from: stamp('2026-12-10', '15:00'), to: stamp('2026-12-10', '15:22') }];
      w.tickAt(stamp('2026-12-10', `15:${String(m).padStart(2, '0')}`));
    }
    const block = w.host.innerLoopView(FIRST)!.block!;
    const out = await w.host.accept({ characterId: FIRST, source: 'inner-loop', drafts: [{ block: block.id, text: '在柜台边犯困，听着冰柜嗡嗡响。' }] });
    assert.equal(out.kept.length, 1);
    await settle(w);
    const { herDayPage } = await import('../electron/memory/her-day/page');
    const stretch = herDayPage(w.host.core, FIRST).days[0].stretches[0];
    assert.deepEqual([stretch.id, stretch.kind, stretch.activity], [block.id, 'seen', 'drowsy']);
    assert.equal(whereWords(stretch), '在你的屏幕上犯困');
  } finally { w.cleanup(); }
});

test('what she told the user in a chat is not handed to her the next morning as yesterday\'s line; it comes back when the user touches it', () => {
  const told = entry('e2', '', '发呆！发了大概四分钟，啥也没干。', { source: 'chat', at: at('2026-12-09', '21:00'), keep: true });
  const wrote = entry('e1', '', '想着后院的陈皮该翻面了。', { source: 'evening', at: at('2026-12-09', '15:00') });
  const base = { language: 'zh-CN' as const, calendar, now: at('2026-12-10', '09:00'), today: null, older: [], firstTurnToday: true, userText: '早', world: world() };
  const both = herDayChatLines({ ...base, yesterday: { ...emptyRecord('2026-12-09'), entries: [wrote, told] } });
  assert.match(both, /昨天她记下的：\n15:00 想着后院的陈皮/u);
  assert.doesNotMatch(both, /四分钟/u);
  const only: HerDayRecord = { ...emptyRecord('2026-12-09'), entries: [told] };
  assert.equal(herDayChatLines({ ...base, yesterday: only }), '');
  assert.match(herDayChatLines({ ...base, yesterday: only, older: [only], userText: '昨天你说发了大概四分钟呆' }), /四分钟.*（她在聊天里跟用户说过）/u);
  // One she chose to tell later is still what she wants to say, wherever she wrote it.
  assert.match(herDayChatLines({ ...base, yesterday: { ...only, entries: [{ ...told, tell: 'for-you' }] } }), /四分钟/u);
});

test('the chat field: saying only that she was daydreaming, sleepy or just there is not such a piece (the app has that time already)', () => {
  assert.match(saidFieldSentence('zh-CN'), /只说她在发呆、犯困、待着，没有别的内容的话，不算这样的话（那些时间程序已经记着）/u);
  assert.match(saidFieldSentence('en', HER_DAY_KNOBS, true), /只说你在发呆、犯困、待着/u);
  assert.doesNotMatch(saidFieldSentence('zh-CN'), ORDER_WORDS_ZH);
});

test('an entry about the screen that has her in her own world then is not kept; a thought of it, or one that says she was here, is', () => {
  const page = world(), uses = [page.items[1].id];
  const run = (language: HerDayLanguage, text: string, ids: string[] = uses, block = 's1500', source: 'inner-loop' | 'return' = 'inner-loop') => {
    const out = acceptEntries({ records: [emptyRecord('2026-12-10', [AWAY, SEEN])], world: page, drafts: [{ block, text, uses: ids }], source, defaultDate: '2026-12-10',
      context: { language, bannedPhrases: [], addressTerms: [], looksLikeNote: () => false, at: at('2026-12-10', '15:25') } });
    return out.kept.length ? 'kept' : out.dropped[0].reason;
  };
  for (const text of ['我在柜台边犯困，听着冰柜嗡嗡响，没有起身。', '把门口的水桶换了一遍水。', '风很大，百叶箱的门又响了。']) assert.equal(run('zh-CN', text), 'not-on-screen', text);
  for (const text of ['I was listening to the wheels, trying to guess the bridge before the rattle came.', 'I kept quiet for a while and that was fine. The kettle needed watching.', 'I stared at the water and let the tea go cold.'])
    assert.equal(run('en', text), 'not-on-screen', text);
  assert.equal(run('zh-CN', '在面包店门口打盹。', []), 'not-on-screen', 'the name of a place on her page, though "uses" does not say so');
  for (const text of ['我发了会儿呆，惦记着阿福是不是又偷吃了。', '我想的是三点那次抄表。', '我在你屏幕上犯困，差点把晒着的东西忘了。', '陪你那半个多小时，只是安静待着。']) assert.equal(run('zh-CN', text), 'kept', text);
  for (const text of ['I was thinking about the lamp, and whether Biscuit has eaten my hat again.', 'I kept drifting off on your screen, too sleepy to wander my own car.', 'I kept them company a while. Quiet suited us both.']) assert.equal(run('en', text), 'kept', text);
  assert.equal(run('zh-CN', '发了二十多分钟的呆，没想明白什么，也不着急。', []), 'kept', 'nothing of her world in it');
  // Off the screen her own world is where she was.
  assert.equal(run('zh-CN', '我在柜台边犯困，听着冰柜嗡嗡响，没有起身。', uses, 'u0000', 'return'), 'kept');
  assert.equal(run('en', 'I was listening to the wheels.', uses, 'u0000', 'return'), 'kept');
});
