// The record of her reply reads it by the card's language, as the screen did (electron/brain/claude-session-prompt.ts sessionText): an
// English card answers a Chinese message in English prose, which a Chinese card's rules would take for a plan and drop. Synthetic text.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChatMessage } from '../shared/foundation/chat';
import type { CardLanguage } from '../shared/foundation/character-card';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { FIXED_OPENING_MARKER as M } from '../electron/brain/reply-opening';
import { explainDivergence, planSessionTurn, sessionText } from '../electron/brain/claude-session-prompt';
import { asksForEnglish, chatLooksChinese } from '../electron/brain/reply-draft-guard';
import { recordTurn, regroupTurns, type SessionLog } from '../electron/brain/claude-session-log';
import { adoptToldCut } from '../electron/brain/claude-session-cut';
import { voiceLegTask, type VoiceLegTask } from '../electron/voice/voice-leg-task';
import { cutMarkerText } from '../shared/foundation/reply-cut';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';

const STORY = 'Nera watched the ferryman count the lanterns one by one. She should reply to the letter before the next ferry left, she thought. The ink had dried beside the blue lamp hours ago, and the wind still lifted the curled edge of the envelope whenever the door opened.';
const CHINESE = '今天风很舒服，我想听你讲讲桥边的样子。';
const PLAN = 'The user is asking how I am. I should reply warmly in Chinese and keep the tone gentle.';
const TAIL = '\n<sh-state-0123456789abcdef0123456789abcdef>{}</sh-state-0123456789abcdef0123456789abcdef>';
const ASKED: Record<CardLanguage, string> = { 'zh-CN': '你今天怎么样', en: 'how are you today' };

/** What the live protocol showed of `raw` for this card and message. */
function screen(raw: string, userText: string, language: CardLanguage): string {
  let shown = '';
  const protocol = new MoodReplyProtocol(text => { shown += text; }, { chineseChat: chatLooksChinese(userText, '', language),
    englishAsked: asksForEnglish(userText, language), opening: 'fixed', userText });
  protocol.push(raw); // without the tail: the live protocol knows only its own turn's
  protocol.finish(true);
  return shown.trim();
}

test('the record is what was on the screen, for every card and message language', () => {
  for (const card of ['zh-CN', 'en'] as const) for (const message of ['zh-CN', 'en'] as const) for (const words of [STORY, CHINESE]) {
    for (const raw of [M + words, `${PLAN}\n\n${M}${words}`]) {
      const label = `${card} card, ${message} message, ${raw.slice(0, 24)}`;
      assert.equal(sessionText(raw + TAIL, ASKED[message], card), screen(raw, ASKED[message], card), label);
    }
  }
});

test('an English card keeps the English reply to a Chinese message; a Chinese card still drops a leaked English plan', () => {
  assert.equal(screen(M + STORY, ASKED['zh-CN'], 'en'), STORY);
  assert.equal(sessionText(M + STORY + TAIL, ASKED['zh-CN'], 'en'), STORY);
  // She forgot to put the reply behind the marker: the plan in front of her words is cut by its shape.
  const forgot = `${M}${PLAN}\n\n${CHINESE}`;
  assert.equal(sessionText(forgot + TAIL, ASKED['zh-CN'], 'zh-CN'), CHINESE);
  assert.equal(sessionText(forgot + TAIL, ASKED['zh-CN']), CHINESE, 'no card said: a Chinese card');
});

const user: ChatMessage = { role: 'user', content: ASKED['zh-CN'] };
const shown: ChatMessage = { role: 'assistant', content: STORY };

test("an English card's window lines up with the record that still holds Claude's own output", () => {
  const known: ChatMessage[] = [user, { role: 'assistant', content: M + STORY }];
  assert.deepEqual(planSessionTurn(known, [user, shown], 'en'), { opening: false, history: [] });
  assert.equal(explainDivergence(known, [user], 'en'), 'short');
  const session: SessionLog = { known: [], log: [], language: 'en' };
  recordTurn(session, 'leg-1', [], user, M + STORY);
  assert.equal(regroupTurns(session, ['leg-1'], [user, shown]), true);
  // A cut reply (the call's barge-in) takes the window's form on an English card too.
  const cut: ChatMessage = { role: 'assistant', content: `${STORY}\n${cutMarkerText({ cause: 'other', known: false, saidEnd: 0, sentenceEnd: 0 }, 'en')}` };
  const told = [user, { role: 'assistant' as const, content: M + STORY }];
  assert.equal(adoptToldCut(told, [user, cut], 'en'), true);
  assert.equal(told[1].content, cut.content);
});

test('a call leg tells the session its card language', () => {
  const task = voiceLegTask({ chatDirectory: () => 'chat', tempDirectory: () => 'temp', cardLanguage: () => 'en' }, {
    capture: { scope: 'scope', settings: DEFAULT_SETTINGS }, replyId: 'leg', messages: [user], language: null,
    persona: () => 'persona', frames: () => [], relaxed: null, cutTold: false } as unknown as VoiceLegTask);
  assert.equal(task.session!.cardLanguage, 'en');
});
