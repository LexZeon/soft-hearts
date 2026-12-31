// I-287 step 1d: the words the call that comes back from a stretch nobody saw is made of. A first real measurement had her take "nobody saw her ... (the app was
// closed)" as her own situation ("I hid in your computer where nobody could see me"), so the fact is now told from where it happened: she was not on the user's screen,
// she spent the time in her own world, and the reason (the app closed, the window hidden, the screen locked, the computer asleep) is something on the user's side.
// Still only facts and shapes: the table of order words in tests/her-day-prompts.test.ts runs over every reason too.
import assert from 'node:assert/strict';
import test from 'node:test';
import { timelineFacts, timelineFactsText } from '../shared/memory/her-day/facts';
import { joinPrompt, returnPrompt } from '../shared/memory/her-day/prompts';
import { planReturn } from '../shared/memory/her-day/timeline';
import { UNSEEN_REASONS, type HerDayLanguage, type UnseenReason, type UnseenSpan } from '../shared/memory/her-day/types';
import { reasonWords } from '../shared/memory/her-day/words';
import { at, calendar, FEELING_WORDS, ORDER_WORDS_EN, ORDER_WORDS_ZH, world } from './her-day-support';

const gap = (reason: UnseenReason): UnseenSpan => ({ from: at('2026-12-09', '23:10'), to: at('2026-12-10', '08:20'), reason });
const text = (language: HerDayLanguage, reason: UnseenReason) => joinPrompt(returnPrompt({ language, gap: gap(reason), plan: planReturn(gap(reason), calendar), calendar, next: [], world: world() }));
const THEIR_OWN = /没人看见|没被看见|nobody saw|no one saw|unseen/iu;

for (const language of ['zh-CN', 'en'] as const) {
  test(`the call that comes back (${language}) says she was not on the user's screen and was in her own world, whatever the reason`, () => {
    for (const reason of UNSEEN_REASONS) {
      const prompt = text(language, reason);
      assert.doesNotMatch(prompt, THEIR_OWN, `${reason}: nobody-saw wording is gone`);
      assert.match(prompt, language === 'en' ? /She was not on the user's screen from Dec 9 23:10 to Dec 10 08:20: 9 h 10 min/ : /她不在用户的屏幕上：12 月 9 日 23:10 到 12 月 10 日 08:20，9 小时 10 分钟/, reason);
      assert.match(prompt, language === 'en' ? /She spent that time in her own world; the user was not there/ : /这段时间她在自己的世界里，用户不在那里/, reason);
      assert.match(prompt, language === 'en' ? /\((?:on the user's side|her window was hidden on the user's screen|the user's)/ : /（(?:用户|她的窗口在用户屏幕上被隐藏)/, `${reason}: the reason is told as the user's side`);
      assert.doesNotMatch(prompt, ORDER_WORDS_ZH, `${reason} (zh order words)`);
      assert.doesNotMatch(prompt, ORDER_WORDS_EN, `${reason} (en order words)`);
      assert.doesNotMatch(prompt, FEELING_WORDS, `${reason} (a feeling handed to her)`);
      assert.match(prompt, language === 'en' ? /"away" next to "action": a list of entries for the stretches above, at least 1 and at most 2/u : /"away":\[/u, 'the answer shape is still there');
    }
  });
}

test('the four reasons are told as what happened on the user\'s side, in both languages, and none of them says she hid or was shut away', () => {
  assert.deepEqual(UNSEEN_REASONS.map(reason => reasonWords(reason, 'zh-CN')), ['用户那边软件没在运行', '她的窗口在用户屏幕上被隐藏了', '用户的屏幕锁着', '用户的电脑在睡眠']);
  assert.deepEqual(UNSEEN_REASONS.map(reason => reasonWords(reason, 'en')), ["on the user's side the app was not running", "her window was hidden on the user's screen", "the user's screen was locked", "the user's computer was asleep"]);
  for (const reason of UNSEEN_REASONS) {
    assert.doesNotMatch(reasonWords(reason, 'zh-CN'), /她藏|藏起来|关起来/u);
    assert.doesNotMatch(reasonWords(reason, 'en'), /she (?:hid|was hidden|was shut)/iu);
    // What she reads names her window, never what the product is called on the shelf (I-160: nothing calls her that).
    assert.doesNotMatch(reasonWords(reason, 'zh-CN'), /桌宠|宠物/u);
    assert.doesNotMatch(reasonWords(reason, 'en'), /\bpets?\b/iu); // no-pet-ok: the check itself has to name the word
  }
});

test('the timeline fact says the same thing about the same stretch, and leaves out nobody-saw as well', () => {
  const facts = timelineFacts({ now: at('2026-12-10', '20:00'), calendar, blocks: [], gaps: [gap('closed')], open: null });
  const zh = timelineFactsText(facts, 'zh-CN', calendar, at('2026-12-10', '20:00'));
  const en = timelineFactsText(facts, 'en', calendar, at('2026-12-10', '20:00'));
  assert.match(zh, /最近一段她不在用户屏幕上的时间：昨天 23:10到今天 08:20，9 小时 10 分钟（用户那边软件没在运行）/);
  assert.match(en, /the last stretch she was not on the user's screen: yesterday 23:10 to today 08:20, 9 h 10 min \(on the user's side the app was not running\)/);
  assert.doesNotMatch(zh + en, THEIR_OWN);
});
