// The date line (I-063, shared/memory/relationship.ts todayLine) tells her "go by this" for the day and the part of day, and only a
// session's opening message carries it. A session that stays warm past midnight (or from the morning into the evening) must be told the
// new line, once: without it she goes by yesterday's (docs/claude/2026-12-25-night-prompt.md). The real persistent process runs a
// scripted fake Claude; what is checked is the text it was sent.
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import type { ChatMessage } from '../shared/foundation/chat';
import { relationshipOpeningText, todayLine } from '../shared/memory/relationship';
import { buildCodexChatPrompt } from '../electron/brain/conversation-context';
import { PersistentClaudeChat, type CompanionClaudeTask } from '../electron/brain/claude-session';
import { PREWARM_DELAY_MS } from '../electron/brain/long-chat/prewarm';
import { LONG_CHAT_KNOBS } from '../shared/behaviors/long-chat/knobs';
import { fake } from './helpers/prewarm-fake-claude';
import { manualClock } from './helpers/manual-clock';
import { until } from './helpers/until';

const persona = '你是测试角色小桃，说话温柔。';
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const openingAt = (now: number, language: 'zh-CN' | 'en') => relationshipOpeningText({ dayNumber: 3, slowWarmUp: false, language, dateLine: todayLine(now, language),
  languageLine: language === 'en' ? 'Speak English.' : null });
const count = (text: string, part: string) => text.split(part).length - 1;

function chatOn(script: string, knobs: Partial<typeof LONG_CHAT_KNOBS> = {}) {
  const archive: ChatMessage[] = [], clock = manualClock();
  let turns = 0;
  const chat = new PersistentClaudeChat({ enabled: true, binary: async () => process.execPath, firstResponseTimeoutMs: 180_000, binaryArgs: [script],
    provider: () => ({ kind: 'claude', model: 'haiku' }), chattedBefore: () => true, interruptGraceMs: 300, log: () => {}, now: clock.now, timers: clock.timers,
    longChat: { ...LONG_CHAT_KNOBS, enabled: true, ...knobs }, openingWindow: () => [...archive] });
  const say = async (text: string, now: number, language: 'zh-CN' | 'en' = 'zh-CN', call: boolean | 'named' | 'renamed' = false) => {
    archive.push({ role: 'user', content: text });
    const openingContext = openingAt(now, language), composed = [persona, openingContext, '当前心情：平静。'].join('\n\n'), messages = [...archive];
    const task: CompanionClaudeTask = { kind: 'chat', model: 'haiku', workingDirectory: os.tmpdir(), writable: false, get prompt() { return buildCodexChatPrompt(composed, messages); },
      imageDataUrls: [], replyId: `r${++turns}`, session: { key: 'conversation-1', basePersona: persona, persona: composed, openingContext, openingKey: 'off|', messages, data: () => null } };
    if (call === 'named' || call === 'renamed') {
      const address = `用户同意你这样称呼用户：“${call === 'named' ? '小满' : '小葵'}”。自然地用，不必每句都叫。`;
      task.session = { ...task.session!, openingContext: address, openingKey: address, persona: [persona, address, '当前心情：平静。'].join('\n\n') };
    } else if (call) { const { openingContext: _lines, openingKey: _tag, ...rest } = task.session!; task.session = { ...rest, persona: persona + '\n\n当前心情：平静。' }; }
    let reply = '';
    await chat.stream(task, new AbortController().signal, (type, value) => { if (type === 'delta') reply += value; });
    archive.push({ role: 'assistant', content: reply });
  };
  return { chat, say, clock };
}

test('a chat that goes on past midnight is told the new day once, and nothing else of the opening again', async () => {
  const f = await fake(), h = chatOn(f.script);
  try {
    await h.say('还不想睡。', at(30, 23, 50));
    await h.say('再聊一会儿。', at(30, 23, 58));
    await h.say('过零点了。', at(31, 0, 5));
    await h.say('今天几号来着？', at(31, 0, 9));
    const rows = await f.inputs(), sent = rows.map(row => row.blocks.join('\n'));
    assert.equal(new Set(rows.map(row => row.pid)).size, 1, 'one warm process all along');
    const before = todayLine(at(30, 23, 50)), after = todayLine(at(31, 0, 5));
    assert.equal(count(sent[0], before), 1);
    assert.ok(!sent[1].includes('【今天】'), 'the same evening: not said again');
    assert.equal(count(sent[2], after), 1, 'the first message after midnight carries the new day');
    assert.ok(!sent[2].includes(before) && !sent[2].includes('【你们的关系】'), 'only the date line comes again');
    assert.ok(!sent[3].includes('【今天】'), 'told once');
  } finally { h.chat.dispose(); await f.cleanup(); }
});

test('an English card hears the new part of the day in English', async () => {
  const f = await fake(), h = chatOn(f.script);
  try {
    await h.say('Morning.', at(30, 9), 'en');
    await h.say('Back from work.', at(30, 19), 'en');
    const sent = (await f.inputs()).map(row => row.blocks.join('\n'));
    assert.ok(sent[0].includes(', morning.'));
    assert.equal(count(sent[1], todayLine(at(30, 19), 'en')), 1);
    assert.ok(!sent[1].includes('Speak English.'), 'the language line stays in the opening');
  } finally { h.chat.dispose(); await f.cleanup(); }
});

for (const call of [true, 'named'] as const) test(`a call that runs past midnight on the same process hears the new day, once (nickname: ${call === 'named'})`, async t => {
  t.mock.timers.enable({ apis: ['Date'], now: at(30, 23, 50) });
  const f = await fake(), h = chatOn(f.script);
  try {
    await h.say('还不想睡。', at(30, 23, 50));
    await h.say('喂。', at(30, 23, 55), 'zh-CN', call);
    t.mock.timers.setTime(at(31, 0, 5));
    await h.say('过零点了。', at(31, 0, 5), 'zh-CN', call);
    await h.say('嗯。', at(31, 0, 6), 'zh-CN', call);
    const rows = await f.inputs(), sent = rows.map(row => row.blocks.join('\n'));
    assert.equal(new Set(rows.map(row => row.pid)).size, 1);
    assert.ok(!sent[1].includes('【今天】'), 'same evening: a call says nothing about the date');
    assert.equal(count(sent[2], todayLine(at(31, 0, 5))), 1);
    assert.ok(!sent[3].includes('【今天】'), 'told once');
  } finally { h.chat.dispose(); await f.cleanup(); }
});

for (const prior of [true, 'named'] as const) test(`a new address at midnight carries the day once (previous name: ${prior === 'named'})`, async t => {
  t.mock.timers.enable({ apis: ['Date'], now: at(30, 23, 50) });
  const f = await fake(), h = chatOn(f.script);
  try {
    await h.say('晚上好。', at(30, 23, 50));
    await h.say('喂。', at(30, 23, 55), 'zh-CN', prior);
    t.mock.timers.setTime(at(31, 0, 5));
    await h.say('还在吗？', at(31, 0, 5), 'zh-CN', 'renamed');
    await h.say('嗯。', at(31, 0, 6), 'zh-CN', 'renamed');
    t.mock.timers.setTime(at(31, 19));
    await h.say('换成打字啦。', at(31, 19));
    const rows = await f.inputs(), sent = rows.map(row => row.blocks.join('\n'));
    assert.equal(new Set(rows.map(row => row.pid)).size, 1, 'one warm process');
    assert.equal(count(sent[0], todayLine(at(30, 23, 50))), 1);
    assert.equal(sent[1].includes('“小满”'), prior === 'named');
    assert.equal(count(sent[2], '“小葵”'), 1);
    assert.equal(count(sent[2], todayLine(at(31, 0, 5))), 1, 'the address has no date of its own');
    assert.doesNotMatch(sent[3], /【今天】|“小葵”/u);
    assert.equal(count(sent[4], todayLine(at(31, 19))), 1, 'a full opening already carries its date');
  } finally { h.chat.dispose(); await f.cleanup(); }
});

test('a replacement prepared before midnight and first used after it is told the new day', async () => {
  const f = await fake(), h = chatOn(f.script, { sessionMaxChars: 4_000, restartPrepareAt: 0.1 });
  const prepared = () => (h.chat as unknown as { prepared: unknown }).prepared;
  try {
    await h.say('还不想睡。' + '今天过得怎么样'.repeat(40), at(30, 23, 50));
    await until(() => { if (!prepared()) h.clock.advance(PREWARM_DELAY_MS); return !!prepared(); }); // a replacement is being prepared
    await until(() => prepared() === null); // warmed and switched in while she is idle
    await h.say('过零点了。', at(31, 0, 5));
    const last = (await f.inputs()).at(-1)!;
    assert.equal(last.blocks.length, 2, 'the prepared opening and this turn');
    assert.ok(last.blocks[0].includes(todayLine(at(30, 23, 50))));
    assert.equal(count(last.blocks[1], todayLine(at(31, 0, 5))), 1);
  } finally { h.chat.dispose(); await f.cleanup(); }
});
