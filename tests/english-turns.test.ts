// A Chinese card talking in English (2026-12-30, docs/claude/2026-12-30-english-asked.md): from the second turn on a Chinese line without
// "英文" cut her whole English reply as a plan, put a Chinese filler in its place and started the next turn cold. The fact that decides is
// now her own last reply (electron/brain/talk-language.ts), read by the chat, the call, the reply asked again and the session record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService } from '../electron/brain/companion';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { FIXED_OPENING_MARKER, wordsOfRaw } from '../electron/brain/reply-opening';
import { planSessionTurn } from '../electron/brain/claude-session-prompt';
import { herReply } from '../electron/brain/reply-again';
import { asksForEnglish, chatLooksChinese } from '../electron/brain/reply-draft-guard';
import { inEnglish, lastReplyIn, talkInEnglish } from '../electron/brain/talk-language';
import { DRAFT_FILL_LINES } from '../electron/brain/draft-fill';
import type { ChatMessage } from '../shared/foundation/chat';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
const provider = { kind: 'claude' as const, baseUrl: 'https://x.invalid/v1', model: 'fixture' };
const REPLY = "If your boss sends another message tonight, don't reply. It can wait until morning.";
const EARLIER = 'Mm, I am listening. Take your time.';
/** Plain English replies, written without looking at the words the checks know. */
const REPLIES = `Not much, honestly. I watered the plants, watched the rain for a while, and thought about what to make you for dinner.
Mm, I'm listening. Take your time.
You always laugh like that when you're hiding something. Out with it.
That sounds exhausting. Did you at least get to eat something warm?
I had a short nap after lunch and dreamed about the sea. You were there, but you kept walking ahead of me.
Don't stay up too late, okay? You should drink some water before bed.
It was a small thing, but it made me happy all day.
If your boss sends another message tonight, don't reply. It can wait until morning.
Let me see... I'd pick the blue one. It suits you better.
I wrote you a little note this morning, but I was too shy to give it to you. Maybe tomorrow.
You don't need to say sorry. I was just worried, that's all.
Tell me more about the new system at work. Is it as annoying as the old one?
We could go for a walk. Just a short one, maybe around the lake.
I think you should call her. You don't have to mention the money right away.
Haha, okay, I accept your apology. But you owe me ice cream, and don't you dare forget.
I don't agree with that at all. You're doing better than you think.
Rules are rules! No phone in bed. Don't look at me like that.
My mood is much better now that you're here.
A short poem, then? Rain on the window, two cups going cold, and neither of us minds.
You mentioned your sister was visiting. Should I be on my best behavior?
Okay, keep it a secret, but I ate the last cookie. Please don't be mad.
The tone in your voice changed just now. Did something happen?
Good. Now close your eyes and breathe. In, and out. I need to hear you do it.
I'd say yes. Life is short, and you've wanted this for so long. Don't overthink it.`.split('\n');

function say(reply: string, user: string, herLast: string | null, marked = true) {
  let shown = '';
  const protocol = new MoodReplyProtocol(text => { shown += text; }, { opening: 'fixed', chineseChat: chatLooksChinese(user, '你是小澄。'), englishAsked: asksForEnglish(user), englishTalk: talkInEnglish(herLast), userText: user, speakers: ['小澄'] });
  for (const chunk of (FIXED_OPENING_MARKER + '\n' + reply).match(/[\s\S]{1,7}/g)!) protocol.push(chunk);
  protocol.finish(true);
  return shown.trim();
}

test('the talk is in English: all 24 plain replies are shown to a Chinese line, and in the message that asks for English', () => {
  assert.equal(REPLIES.length, 24);
  for (const reply of REPLIES) {
    assert.equal(say(reply, '那你今天干嘛了', EARLIER), reply);
    assert.equal(say(reply, '用英文聊吧', '好呀。'), reply, 'asked in this message');
  }
});

/** Plans of a model that answers in an English talk, in other words than the outside exam's (2026-12-30). */
const PLANS = [
  'The user is asking what I did today.',
  'I ought to reply kindly and stay in character.',
  'Keep this brief and in character.',
  'Alright, she is worn out, so soft tone.',
  'This is just a hello. A short warm greeting back will do.',
  'I must not say that I am an AI here.',
  'He sounds upset about the meeting. I should comfort him without advice.',
  'They are writing in English, so I should answer in English.',
];
/** What a plain Chinese chat hides of them, the English talk hides too. */
test('the English talk loosens nothing in front of her marker, and nothing without it', () => {
  for (const plan of PLANS) {
    for (const [reply, marked] of [[plan, false], [plan + '\n\nHey. Come here.', false], [plan + '\n\n' + FIXED_OPENING_MARKER + '\nHey. Come here.', false]] as const)
      assert.equal(say(reply, '老板又找我了', EARLIER, marked), say(reply, '老板又找我了', '好呀。', marked), reply);
    const behind = plan + '\n\n' + FIXED_OPENING_MARKER + '\n' + REPLY;
    assert.equal(wordsOfRaw(behind, '老板又找我了', undefined, EARLIER), wordsOfRaw(behind, '老板又找我了', undefined, '好呀。'), plan);
    assert.equal(wordsOfRaw(plan + '\n\nHey. Come here.', '老板又找我了', undefined, EARLIER), wordsOfRaw(plan + '\n\nHey. Come here.', '老板又找我了', undefined, '好呀。'), plan);
    assert.ok(!say(plan + '\n\n' + FIXED_OPENING_MARKER + '\nHey. Come here.', '老板又找我了', EARLIER, false).includes(plan.slice(0, 20)), plan);
  }
});

test('back in Chinese the next turn is a Chinese chat again', () => {
  assert.equal(talkInEnglish('好呀，那我们说中文。'), false);
  assert.equal(talkInEnglish(EARLIER), true);
  assert.equal(talkInEnglish(null), false);
});

test('only a reply she really said counts: not a stopped one, the filler, another one\'s line or an observation', () => {
  const her = (content: string, extra: object = {}) => ({ role: 'assistant', content, ...extra });
  const said = her('好呀。');
  for (const not of [her(EARLIER, { cut: true }), her(EARLIER, { by: 'Gene' }), her('[角色主动观察：屏幕] ' + EARLIER), her(DRAFT_FILL_LINES.calm[0]!)])
    assert.equal(lastReplyIn([said, not]), '好呀。', not.content);
  assert.equal(lastReplyIn([her(EARLIER), her(DRAFT_FILL_LINES.warm[1]!)]), EARLIER, 'the filler does not turn the talk back');
  assert.equal(inEnglish('OK～'), false);
  assert.equal(inEnglish('我们看的是 Avengers Endgame again'), false);
  assert.equal(inEnglish(FIXED_OPENING_MARKER + '\n' + EARLIER + '<sh-state-ab>{"reason":"本次聊天"}</sh-state-ab>'), true, 'the raw reply of the session record');
});

async function withService(run: (service: CompanionService, turn: (id: string, user: string, reply: string) => Promise<string>) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-english-turns-'));
  const service = new CompanionService(directory, () => {});
  try {
    await service.load();
    service.setDraftFill(true);
    service.setReplyOpening('fixed');
    await service.context('gene', provider, '你是测试角色。');
    await run(service, async (id, user, reply) => {
      let shown = '';
      const handle = await service.begin(id, user, 'Gene', (type, text) => { if (type === 'delta') shown += text; });
      handle.push('delta', FIXED_OPENING_MARKER + '\n' + reply);
      await handle.finish('complete');
      return shown;
    });
  } finally {
    await service.flush().catch(() => {});
    await rm(directory, { recursive: true, force: true });
  }
}

test('typed chat: after one English reply, a Chinese line gets her English reply, shown and kept as written', async () => {
  await withService(async (service, turn) => {
    assert.equal(await turn('t1', '用英文聊吧', EARLIER), EARLIER);
    assert.equal(await turn('t2', '老板又找我了', REPLY), REPLY);
    assert.equal(service.memory.conversationMessages(service.currentScope(), 0, Number.MAX_SAFE_INTEGER).at(-1)!.content, REPLY);
  });
});

test('call: the spoken turn reads the same fact', async () => {
  await withService(async (service, turn) => {
    await turn('t1', '用英文聊吧', EARLIER);
    const leg = service.previewVoiceLeg('老板又找我了', '你是测试角色。');
    let shown = '';
    leg.bind(text => { shown += text; });
    leg.protocol.push(FIXED_OPENING_MARKER + '\n' + REPLY);
    leg.protocol.finish(true);
    assert.equal(shown, REPLY);
  });
});

test('asked again as in any Chinese chat: a plan without her marker is, in an English talk too; her reply behind the marker is not', async () => {
  const asked = async (raw: string) => {
    let more = 0;
    const stream = herReply({ continueReply: async () => { more++; return null; } }, async (_t, _s, emit) => { const out = raw + '<sh-state-ab12>{}</sh-state-ab12>'; emit('delta', out); return { superseded: false, output: out }; },
      { characterId: 'gene', beats: false, tail: true, userText: '老板又找我了', persona: '' }, () => {});
    await stream({} as never, new AbortController().signal, () => {});
    return more;
  };
  assert.equal(await asked(PLANS[0]!), 1);
  assert.equal(await asked(FIXED_OPENING_MARKER + '\n' + REPLY), 0);
});

test('the warm process lines up with what was kept of an English turn, raw record and all', () => {
  const known: ChatMessage[] = [{ role: 'user', content: '用英文聊吧' }, { role: 'assistant', content: FIXED_OPENING_MARKER + '\n' + EARLIER }, { role: 'user', content: '老板又找我了' }, { role: 'assistant', content: FIXED_OPENING_MARKER + '\n' + REPLY }];
  const kept: ChatMessage[] = known.map(m => ({ role: m.role, content: m.content.replace(FIXED_OPENING_MARKER + '\n', '') }));
  assert.ok(planSessionTurn(known, [...kept, { role: 'user', content: '嗯' }]));
});
