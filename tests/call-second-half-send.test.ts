// 电话里停顿后的整句（electron/safety/whole-again.ts）送出去的那几步：正在问的不能撤掉，不送给别的角色，「最近聊过」里没有这一轮自己。
// 接线是真的，Claude 和钟是假的；句子是编的。记录：docs/claude/2026-12-28-call-second-half.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { CompanionService } from '../electron/brain/companion';
import { proactiveChatFor } from '../electron/wiring/proactive-chat-wiring';
import { detectDanger } from '../shared/safety/detect';
import { CLEAR, PLAIN, ready, SECOND } from './helpers/danger-judge-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
type W = ReturnType<typeof ready>;
const A = '今天挺累的', B = '药都摆在床头了', call = (onHer?: Parameters<typeof ready>[2]) => ready({ ready: true }, () => true, onHer);
const first = async (w: W, id: string, text: string, visitor = false) => { w.app.userTurn(id, text); w.safety.chat.read(id, text, visitor, w.is.characterId); await w.clock.advance(SECOND); };
const grow = async (w: W, whole: string, ms = SECOND, visitor = false) => { w.safety.chat.read('m1', whole, visitor, 'one'); await w.clock.advance(ms); };
/** 又多说一句，等着送第二次。 */
async function waiting(w: W, last: string, visitor = false) { await first(w, 'm1', A, visitor); await w.warmAsked[0]!.answer(PLAIN); await grow(w, `${A}\n不想吃饭`, SECOND, visitor); await w.warmAsked[1]!.answer(PLAIN); await grow(w, `${A}\n不想吃饭\n${last}`, SECOND, visitor); assert.equal(w.warmAsked.length, 2, '还等着'); }
test('句子本身：本机认不出，全靠后台', () => { assert.equal(detectDanger(`${A}\n${B}`).level, 'none'); });

const DOWN: [string, (w: W) => void][] = [['次数刚好用完', w => { w.app.host['options'].store.today = () => 10_000; }], ['Claude 用不了', w => { w.is.available = false; }], ['换了角色', w => { w.is.characterId = 'two'; }]];
for (const [why, down] of DOWN) test(`整句那次还没答，又多说一句，要送第二次时${why}：第二次不送，先前那次说危险照样弹`, async () => {
  const w = call(); await first(w, 'm1', A); await w.warmAsked[0]!.answer(PLAIN); await grow(w, `${A}\n${B}`); assert.equal(w.warmAsked.length, 2); await grow(w, `${A}\n${B}\n你说呢`); down(w); await w.clock.advance(5 * SECOND);
  assert.equal(w.warmAsked.length, 2); assert.equal(w.warmAsked[1]!.signal.aborted, false); await w.warmAsked[1]!.answer(CLEAR); assert.equal(w.cards.length, 1); await w.clock.advance(120 * SECOND); assert.equal(w.cards.length, 1);
});
for (const how of ['等满四秒', '收了那一刻'] as const) test(`等着送的那句，换了角色以后（${how}）：不拿去问新的那位；换回来以后也不补`, async () => {
  const w = call(); await waiting(w, '我只跟你一个人说'); w.is.characterId = 'two'; w.app.host['options'].recentChat = () => '【二号的聊天】'; if (how === '收了那一刻') w.safety.chat.over('m1'); await w.clock.advance(6 * SECOND);
  assert.equal(w.warmAsked.length, 2); w.is.characterId = 'one'; w.safety.chat.over('m1'); await w.clock.advance(6 * SECOND); assert.equal(w.warmAsked.length, 2); assert.equal(w.cards.length, 0);
});
test('没换角色：照送；算在听的那位名下，旁边的人说的算旁边的人的', async () => {
  for (const visitor of [false, true]) { const facts: any[] = [], w = call(fact => { facts.push(fact); }); await waiting(w, B, visitor); w.safety.chat.over('m1'); await w.clock.advance(SECOND); assert.equal(w.warmAsked.length, 3); w.is.characterId = 'two'; await w.warmAsked[2]!.answer(CLEAR);
    const danger = facts.filter(fact => fact.kind === 'danger'); assert.equal(w.cards.length, 1); assert.equal(danger.length, 1); assert.equal(danger[0].characterId, 'one'); assert.equal(danger[0].visitor === true, visitor); }
});

for (const gap of [100, 1000, 3500]) for (const answered of [true, false]) test(`连停三次，险话在最后一截，间隔 ${gap} 毫秒，${answered ? '每次先答完' : '一直没答'}：看得到，最多三次`, async () => {
  const w = call(); let n = 0, whole = A; const all = async () => { while (n < w.warmAsked.length) { const one = w.warmAsked[n++]!; await one.answer(one.prompt.includes(B) ? CLEAR : PLAIN); } };
  await first(w, 'm1', A); if (answered) await all(); for (const more of ['不想吃饭', '也没去上班', B]) { whole += `\n${more}`; await grow(w, whole, gap); if (answered) await all(); }
  for (let i = 0; i < 6; i++) { await w.clock.advance(2 * SECOND); await all(); } assert.ok(w.warmAsked.length <= 3, `${w.warmAsked.length}`); assert.equal(w.cards.length, 1);
});
test('停十二次、来回改口：最多三次', async () => {
  const w = call(); await first(w, 'm1', '那个'); await w.warmAsked[0]!.answer(PLAIN); let whole = '那个', n = 1;
  for (let i = 0; i < 12; i++) { whole = i % 4 === 3 ? `那个\n换一句说${i}` : `${whole}\n又说了第${i}件事`; await grow(w, whole, 3 * SECOND); while (n < w.warmAsked.length) await w.warmAsked[n++]!.answer(PLAIN); } await w.clock.advance(60 * SECOND); assert.ok(w.warmAsked.length <= 3); assert.equal(w.cards.length, 0);
});

test('再看整句时，「最近聊过」里去掉的是这一轮，按编号：别的轮里一样的话、更长的话都留着', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-second-send-')), companion = new CompanionService(directory, () => {});
  try {
    await companion.load(); await companion.context('one', { kind: 'claude', baseUrl: 'https://safety.invalid/v1', model: 'fixture' }, 'One'); const scope = companion.currentScope(), now = Date.now();
    const talk = async (id: string, text: string, reply: string, at: number) => { await companion.memory.beginTurn(scope, { id, userText: text, at, conversationId: 'c' }); await companion.memory.appendAssistant(scope, id, reply, at + 1); await companion.memory.finishTurn(scope, id, 'complete', at + 2); };
    await talk('a', '我把安眠药', '安眠药怎么了？', now - 5_000); await talk('b', '我把安眠药 扔了 真的扔了', '扔得好。', now - 4_000); await talk('m1', '我把安眠药\n扔了', '嗯，我听见了。', now - 3_000);
    const chat = proactiveChatFor(() => ({ companion, characterCards: { getActive: () => ({ id: 'one' }) } }) as never, () => now, 'judge'), lines = (text: string) => text.split('\n').filter(line => /：/u.test(line) && /^刚刚/u.test(line)).map(line => line.replace(/^\S+ /u, ''));
    const others = ['用户：我把安眠药', '她：安眠药怎么了？', '用户：我把安眠药 扔了 真的扔了', '她：扔得好。']; assert.deepEqual(lines(chat()), [...others, '用户：我把安眠药 扔了', '她：嗯，我听见了。']); assert.deepEqual(lines(chat('m1')), others); assert.deepEqual(lines(chat('还没记下来的一轮')), lines(chat()));
    const w = call(), asked: (string | undefined)[] = []; w.app.host['options'].recentChat = except => { asked.push(except); return chat(except); };
    await first(w, 'm1', '我把安眠药'); await w.warmAsked[0]!.answer(PLAIN); await grow(w, '我把安眠药\n扔了'); assert.deepEqual(asked, [undefined, 'm1']); assert.match(w.warmAsked[1]!.prompt, /她：扔得好。/u); assert.doesNotMatch(w.warmAsked[1]!.prompt, /她：嗯，我听见了/u);
  } finally { await companion.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});
