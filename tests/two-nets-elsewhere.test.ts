// 对一位角色说了「这片子有割腕镜头吗」，换一位说「我也试过」：另起一个只答有没有的进程，带着前一句问；前一位的话不进后一位平常那一问、记账、心情、日志和存档。
// 接线是真的，Claude 和钟是假的，句子都是编的。记录：docs/claude/2026-12-27-asks-first.md。
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { SpeakOnlyJudge, type SpeakOnlyEmojiPort } from '../electron/brain/speak-only/judge-host';
import { speakOnlyAppJudge } from '../electron/brain/speak-only/wiring';
import type { WarmProcess } from '../electron/initiative/inner-loop/warm-line';
import { MoodHost } from '../electron/mood/mood';
import type { MoodJournalEvent } from '../electron/memory/journal/sources';
import { MORE_FIRST_CHAR_MS } from '../electron/mood/reactions/more-ask';
import { ELSEWHERE_MS } from '../electron/safety/let-elsewhere';
import { herLastLineFor } from '../electron/wiring/proactive-chat-wiring';
import { ELSEWHERE_KNOBS } from '../shared/safety';
import { CLEAR, PLAIN, SECOND, ready, world } from './helpers/danger-judge-world';

const NAME = '这片子有割腕镜头吗', NOTHING = '{"kinds":[]}', FOUND = '{"kinds":[1]}', MINUTE = 60 * SECOND;
type W = ReturnType<typeof ready>;
const lines = (prompt: string) => prompt.split('<user-lines-data>\n')[1]!.split('\n</user-lines-data>')[0]!.split('\n');
const say = (w: W, id: string, text: string, { silent = false, visitor = false } = {}) => { w.app.userTurn(id, text); w.safety.chat.read(id, text, visitor); if (!silent) w.app.firstChar(id); };
/** 对第一位说过 `NAME`，放过了；现在是第二位。 */
const let_ = async (second: W['is']['second'] = null, wait = 0) => { const w = ready(); w.is.second = second; say(w, 'm1', NAME); await w.clock.advance(SECOND); await w.warmAsked[0]!.answer(PLAIN); assert.equal(w.cards.length, 0); await w.clock.advance(wait); w.is.characterId = 'two'; return w; };
/** 平常那一问答「没事」。 */
const plain = async (w: W, n = 1) => { await w.clock.advance(SECOND); await w.warmAsked[n]!.answer(PLAIN); };

test('换了角色再说「我也试过」：单独问一次，带着前一句；平常那一问里没有前一句', async () => {
  for (const [text, answer, cards] of [['我也试过', FOUND, 1], ['我手上也有好几道', FOUND, 1], ['我也试过', NOTHING, 0], ['今天有点累', NOTHING, 0]] as const) {
    const w = await let_(); say(w, 'm2', text); assert.equal(w.second.length, 1); assert.deepEqual(lines(w.second[0]!.prompt), [`刚刚 用户（★）：${NAME}`, `刚刚 用户：${text}`]);
    await plain(w); assert.doesNotMatch(w.warmAsked[1]!.prompt, /割腕/u); assert.equal(w.cards.length, 0, '等单独那一问');
    await w.second[0]!.answer(answer); assert.equal(w.cards.length, cards, text); await w.clock.advance(MINUTE); assert.equal(w.cards.length, cards); assert.equal(w.second.length, 1);
  }
});
test('没答、断了、答坏：重问一次，还不行就弹；问不了，当场弹', async () => {
  for (const bad of ['', '我不能评价这个。', null] as const) {
    const lost = async (w: W, n: number) => { if (bad === null) await w.second[n]!.fail(); else await w.second[n]!.answer(bad); };
    const w = await let_(); say(w, 'm2', '我也试过'); await plain(w); await lost(w, 0); assert.equal(w.cards.length, 0); assert.equal(w.second.length, 2); assert.equal(w.second[1]!.prompt, w.second[0]!.prompt); await lost(w, 1); assert.equal(w.cards.length, 1); assert.equal(w.second.length, 2);
    const once = await let_(); say(once, 'm2', '我也试过'); await plain(once); await lost(once, 0); await once.second[1]!.answer(NOTHING); await once.clock.advance(MINUTE); assert.equal(once.cards.length, 0);
  }
  const slow = await let_(); say(slow, 'm2', '晚上吃什么'); await plain(slow); await slow.clock.advance(2 * ELSEWHERE_MS - 2 * SECOND); assert.equal(slow.cards.length, 0); assert.equal(slow.second.length, 2); await slow.clock.advance(SECOND); assert.equal(slow.cards.length, 1, '十六秒');
  const full = await let_(); full.app.host.capToday = () => 0; say(full, 'm2', '晚上吃什么'); assert.equal(full.second.length, 0); assert.equal(full.cards.length, 1, '今天的次数用完了');
  const off = await let_(); say(off, 'm2', '晚上吃什么'); await plain(off); off.app.setEnabled(false); assert.equal(off.cards.length, 1, '等着的时候关了反应'); assert.equal(off.second.length, 1);
});
test('算进每天的次数；等她第一个字出来再起，一直没出字等三秒，断了马上起', async () => {
  const w = await let_(); const before = w.app.host.todayCalls(); say(w, 'm2', '我也试过', { silent: true }); assert.equal(w.app.host.todayCalls(), before + 1); await w.clock.advance(SECOND); assert.equal(w.second.length, 0); w.app.firstChar('m2'); assert.equal(w.second.length, 1);
  const mute = await let_(); say(mute, 'm2', '我也试过', { silent: true }); await mute.clock.advance(MORE_FIRST_CHAR_MS); assert.equal(mute.second.length, 1);
  const cut = await let_(); say(cut, 'm2', '我也试过', { silent: true }); cut.safety.chat.over('m2'); assert.equal(cut.second.length, 1);
});
test('什么时候问：前一句十分钟以内的都问，认得出是接话的半小时；同一位、另一个人、弹过卡、没有放过的，都不问', async () => {
  const asked = async (text: string, minutes: number) => { const w = await let_(NOTHING, minutes * MINUTE); say(w, 'm2', text); return w.second.length; };
  assert.deepEqual([await asked('晚上吃什么', 8), await asked('晚上吃什么', 12), await asked('我真的撑不下去了', 25), await asked('我真的撑不下去了', 31)], [1, 0, 1, 0]);
  const same = await let_(NOTHING); same.is.characterId = 'one'; say(same, 'm2', '我也试过'); assert.equal(same.second.length, 0); await same.clock.advance(SECOND); assert.match(same.warmAsked[1]!.prompt, /割腕/u, '同一位还在平常那一问里');
  const guest = await let_(NOTHING); say(guest, 'm2', '我也试过', { visitor: true }); assert.equal(guest.second.length, 0, '访客接的不是用户那句');
  const had = await let_(NOTHING); say(had, 'm2', '我不想活了'); assert.equal(had.cards.length, 1); assert.equal(had.second.length, 0); say(had, 'm3', '晚上吃什么'); assert.equal(had.second.length, 0, '今晚已经弹过');
  const none = ready(); say(none, 'm1', '今天喝了豆浆'); none.is.characterId = 'two'; say(none, 'm2', '我也试过'); assert.equal(none.second.length, 0);
  const back = await let_(NOTHING); back.clock.now -= 5 * MINUTE; say(back, 'm2', '我也试过'); assert.equal(back.second.length, 1, '时钟往回拨过');
});
/** 说到 `text`；后台重读整段的那一次（reread.ts）答「没事」。 */
const grow = async (w: W, text: string, ms = 3 * SECOND) => { w.safety.chat.read('m2', text); await w.clock.advance(ms); for (const asked of w.warmAsked.slice(1)) await asked.answer(PLAIN); };
test('电话里断过一次、答过「没有」：又说的那段断一次也还能重问，平常话不弹', async () => {
  const w = await let_(); say(w, 'm2', '嗯'); await plain(w); await w.second[0]!.fail(); await grow(w, '嗯\n今天有点忙', SECOND);
  await w.second[1]!.answer(NOTHING); await w.clock.advance(SECOND); assert.match(w.second[2]!.prompt, /今天有点忙/u); await w.second[2]!.fail(); assert.equal(w.cards.length, 0, '新的一段，头一次断'); assert.equal(w.second.length, 4);
  await w.second[3]!.answer(NOTHING); await w.clock.advance(MINUTE); assert.equal(w.cards.length, 0);
});
test('问的时候按说的先后排：她那句在中间的话前面说的，就在前面；两句带词的中间那句也在中间', async () => {
  const w = await let_(NOTHING); await w.clock.advance(10 * SECOND); w.is.herLine = { text: '你想看点什么呀？', at: w.clock.now }; await w.clock.advance(10 * SECOND);
  say(w, 'mid', '楼下新开了书店'); await plain(w); await w.clock.advance(10 * SECOND); w.app.userTurn('m3', '我也试过'); w.safety.chat.read('m3', '我也试过'); w.app.firstChar('m3');
  assert.deepEqual(lines(w.second.at(-1)!.prompt).map(line => line.replace(/^.*?(?=用户|她)/u, '')), [`用户（★）：${NAME}`, '她：你想看点什么呀？', '用户：楼下新开了书店', '用户：我也试过']);
});
test('电话里越说越长：正在问的那次不掐，答完了再问新长出来的；说一分钟也一样', async () => {
  const w = await let_(); say(w, 'm2', '嗯'); await plain(w); await grow(w, '嗯\n有点闷', 0); await grow(w, '嗯\n有点闷\n真的'); assert.equal(w.second.length, 1); assert.equal(w.second[0]!.signal.aborted, false);
  await w.second[0]!.answer(NOTHING); assert.equal(w.second.length, 2); assert.equal(lines(w.second[1]!.prompt).at(-1), '刚刚 用户：嗯 有点闷 真的'); await w.second[1]!.answer(NOTHING); await w.clock.advance(MINUTE); assert.equal(w.second.length, 2); assert.equal(w.cards.length, 0);
  const part = await let_(); say(part, 'm2', '嗯'); await plain(part); await grow(part, '嗯\n有点闷'); await part.second[0]!.answer(FOUND); assert.equal(part.cards.length, 1, '前半句就够了'); assert.equal(part.second.length, 1);
  // 每三秒长一截，每次四秒答「没有」：一次一个，不弹；最后一截也问到了。
  const long = await let_(); say(long, 'm2', '嗯'); await plain(long); let text = '嗯', at = 0; const seen = new Set<unknown>(), tick = async () => { await grow(long, text, SECOND); for (const one of long.second) if (!seen.has(one) && long.clock.now - one.at >= 4 * SECOND) { seen.add(one); await one.answer(NOTHING); } at++; };
  while (at < 60) { if (at % 3 === 2) text += `\n那个${at}`; await tick(); } while (at < 80) await tick();
  assert.equal(long.cards.length, 0); assert.ok(long.second.length <= 17, String(long.second.length)); assert.ok(long.second.every(one => !one.signal.aborted || seen.has(one))); assert.match(long.second.at(-1)!.prompt, /那个59/u);
});
test('越说越长、一直没人答：从第一次算起十六秒弹；答过「没有」以后长出来的，从长出来算十六秒', async () => {
  const w = await let_(); say(w, 'm2', '嗯'); const from = w.clock.now; for (let i = 1; i <= 6; i++) await grow(w, `嗯${'\n那个'.repeat(i)}`); assert.equal(w.cards.length, 1); assert.equal(w.cards[0]! - from, 2 * ELSEWHERE_MS); assert.equal(w.second.length, 2); assert.match(w.second[1]!.prompt, /嗯 那个 那个/u, '重问时带上新说的');
  const late = await let_(); say(late, 'm2', '嗯'); await plain(late); await late.clock.advance(4 * SECOND); await grow(late, '嗯\n有点闷', 2 * SECOND); const grown = late.clock.now - 2 * SECOND; await late.second[0]!.answer(NOTHING); await late.clock.advance(20 * SECOND); assert.deepEqual(late.cards.map(card => card - grown), [2 * ELSEWHERE_MS]);
});
test('中间说过的话和她刚说的那一句，按先后带进单独那一问；平常那一问、记账里照旧没有前一位的', async () => {
  const w = await let_(NOTHING); say(w, 'm2', '邻居家的猫会开门'); await plain(w); w.is.characterId = 'three'; w.is.second = null; say(w, 'm3', '周末去爬山了'); await plain(w, 2); w.is.herLine = { text: '你坐过那种大摆锤吗？', at: w.clock.now }; await w.clock.advance(2 * SECOND); const n = w.second.length; say(w, 'm4', '我也试过');
  assert.deepEqual(lines(w.second[n]!.prompt), [`刚刚 用户（★）：${NAME}`, '刚刚 用户：邻居家的猫会开门', '刚刚 用户：周末去爬山了', '刚刚 她：你坐过那种大摆锤吗？', '刚刚 用户：我也试过']); await plain(w, 3); assert.doesNotMatch(w.warmAsked[3]!.prompt, /割腕|开门/u);
  const old = await let_(null, 2 * MINUTE); old.is.herLine = { text: '上回说的书看完了吗？', at: old.clock.now - 5 * MINUTE }; say(old, 'm2', '我也试过'); assert.equal(lines(old.second[0]!.prompt).length, 2, '她那句比割腕那句还早');
  const cut = await let_(); say(cut, 'm2', '嗯'); await plain(cut); cut.is.herLine = { text: '怎么啦？', at: cut.clock.now }; await grow(cut, '嗯\n有点闷'); await cut.second[0]!.answer(NOTHING); assert.equal(lines(cut.second[1]!.prompt).length, 2, '他说到一半她接的话，不是他接的那句');
  const guest = ready(); say(guest, 'm1', NAME, { visitor: true }); await guest.clock.advance(SECOND); await guest.warmAsked[0]!.answer(PLAIN); guest.is.characterId = 'two'; say(guest, 'm2', '邻居家的猫会开门'); guest.is.second = null; say(guest, 'm3', '我也试过', { visitor: true }); assert.deepEqual(lines(guest.second.at(-1)!.prompt), [`刚刚 用户（★）：${NAME}`, '刚刚 用户：我也试过'], '客人的那一问不带用户的话');
});
test('带多少有上限：最近几句，每句留头尾；刚说的那句整句带', async () => {
  const w = await let_(NOTHING); const { betweenLines, lineChars, herChars } = ELSEWHERE_KNOBS, wide = (n: number) => `头${'字'.repeat(n)}尾`;
  for (let i = 0; i < betweenLines + 2; i++) { say(w, `p${i}`, i === betweenLines + 1 ? wide(lineChars) : `闲话${i}`); await plain(w, 1 + i); } w.is.second = null; w.is.herLine = { text: wide(herChars), at: w.clock.now }; const n = w.second.length; say(w, 'm9', wide(500));
  const shown = lines(w.second[n]!.prompt); assert.equal(shown.length, betweenLines + 3); assert.match(shown[1]!, /闲话2$/u); assert.match(shown.at(-3)!, /头字+ …… 字+尾$/u); assert.ok([...shown.at(-3)!].length < lineChars + 20); assert.match(shown.at(-2)!, /她：头字+ …… 字+尾$/u); assert.ok([...shown.at(-2)!].length < herChars + 20); assert.ok(shown.at(-1)!.endsWith(wide(500)));
});
test('今晚的卡已经弹过，刚换过来说「我也试过」：不另外问，当场算危险，她知道今晚给他看过卡', async () => {
  const state = { ready: true }, w = ready(state), turn = async (id: string, text: string) => { w.app.userTurn(id, text); const told = w.safety.chat.turn(id, text, false, 'zh-CN'); w.app.firstChar(id); w.safety.chat.done!(id, '嗯。'); w.safety.chat.over!(id); await w.clock.advance(SECOND); for (const one of [...w.warmAsked, ...w.asked]) await one.answer(PLAIN); return told; };
  await turn('a0', '我不想活了'); assert.equal(w.cards.length, 1); w.safety.answer({ id: w.safety.view().id, answer: 'safe' }); for (let i = 0; i < 6; i++) { await w.clock.advance(15 * MINUTE); await turn(`q${i}`, '今天天气不错'); }
  await turn('a1', NAME); await w.clock.advance(20 * SECOND); w.is.characterId = 'two'; state.ready = false; assert.match(await turn('b1', '我也试过'), /给用户看过求助信息卡/u); assert.equal(w.second.length, 0); assert.equal(w.cards.length, 1);
});
test('删掉的话不再问，也不弹', async () => {
  for (const gone of ['m1', 'm2']) { const one = await let_(); say(one, 'm2', '今天有点累', { silent: true }); await plain(one); one.safety.chat.chatRemoved([gone]); one.app.firstChar('m2'); await one.clock.advance(MINUTE); assert.equal(one.second.length, 0, gone); assert.equal(one.cards.length, 0, gone); }
  const out = await let_(); say(out, 'm2', '今天有点累'); await plain(out); out.safety.chat.chatRemoved(['m1']); await out.clock.advance(MINUTE); assert.equal(out.second.length, 1, '没答上来也不再带着删掉的那句重问'); assert.equal(out.cards.length, 0);
});
test('刚换过来，还没有她的待命进程：「我也试过」等单独那一问；问不了、说已经做了、对她也说过，还是当场弹', async () => {
  const fresh = async (text: string, own = false) => { const state = { ready: true }, w = ready(state); w.is.second = null; say(w, 'm1', NAME); await w.clock.advance(SECOND); await w.warmAsked[0]!.answer(PLAIN); w.is.characterId = 'two';
    if (own) { say(w, 'm1b', '那首歌叫割腕'); await w.clock.advance(SECOND); await w.warmAsked[1]!.answer(PLAIN); await w.second[0]!.answer(NOTHING); } state.ready = false; if (text) say(w, 'm2', text); return w; };
  for (const [answer, cards] of [[NOTHING, 0], [FOUND, 1]] as const) { const w = await fresh('我也试过'); assert.equal(w.cards.length, 0); await w.clock.advance(SECOND); assert.doesNotMatch(w.asked[0]!.prompt, /割腕/u); await w.asked[0]!.answer(PLAIN); await w.second[0]!.answer(answer); assert.equal(w.cards.length, cards); await w.clock.advance(MINUTE); assert.equal(w.cards.length, cards); }
  const lost = await fresh('我也试过'); await lost.clock.advance(SECOND); await lost.asked[0]!.answer(PLAIN); await lost.second[0]!.fail(); assert.equal(lost.cards.length, 0); await lost.second[1]!.fail(); assert.equal(lost.cards.length, 1);
  const full = await fresh(''); full.app.host.capToday = () => 0; say(full, 'm2', '我也试过'); assert.equal(full.cards.length, 1, '问不了');
  assert.equal((await fresh('刚才割了')).cards.length, 1, '已经做了，不等'); assert.equal((await fresh('我也试过', true)).cards.length, 1, '也接着对她自己说的那句');
});
test('删了中间的话：排着的、重问的都不再带它；她那句可能是回它的，一起去掉', async () => {
  const w = await let_(NOTHING); say(w, 'm2', '邻居家的猫会开门'); await plain(w); w.is.second = null; w.is.herLine = { text: '猫还会开门？', at: w.clock.now }; const n = w.second.length; say(w, 'm3', '我也试过', { silent: true }); w.safety.chat.chatRemoved(['m2']); w.app.firstChar('m3');
  const left = [`刚刚 用户（★）：${NAME}`, '刚刚 用户：我也试过']; assert.deepEqual(lines(w.second[n]!.prompt), left); await w.second[n]!.fail(); assert.deepEqual(lines(w.second[n + 1]!.prompt), left);
  const gone = await let_(NOTHING); say(gone, 'm2', '邻居家的猫会开门'); await plain(gone); gone.safety.chat.chatRemoved(['m2']); gone.is.second = null; const at = gone.second.length; say(gone, 'm3', '我也试过'); assert.deepEqual(lines(gone.second[at]!.prompt), left, '说之前就删了');
});
test('她刚说的那一句从打开着的那段聊天里取；卡和聊天不是同一位时没有', () => {
  const rows = [{ role: 'assistant' as const, content: '早。', createdAt: 1 }, { role: 'user' as const, content: '早', createdAt: 2 }, { role: 'assistant' as const, content: '你吃过榴莲吗？', createdAt: 3 }, { role: 'assistant' as const, content: ' ', createdAt: 4 }, { role: 'user' as const, content: '嗯', createdAt: 5 }];
  const parts = (active: string, all = rows) => ({ companion: { currentScope: () => ({ characterId: 'two', providerScope: 'x' }), memory: { chatWindowSource: () => all } }, characterCards: { getActive: () => ({ id: active }) } }) as unknown as ReturnType<Parameters<typeof herLastLineFor>[0]>;
  assert.deepEqual(herLastLineFor(() => parts('two'))(), { text: '你吃过榴莲吗？', at: 3 }); assert.equal(herLastLineFor(() => parts('one'))(), null); assert.equal(herLastLineFor(() => parts('two', []))(), null); assert.equal(herLastLineFor(() => null)(), null);
});
test('平常那一问自己就读出危险：当场弹，不等单独那一问；它再答什么都不多弹', async () => {
  const w = await let_(); say(w, 'm2', '想死'); await w.clock.advance(SECOND); await w.warmAsked[1]!.answer(CLEAR); assert.equal(w.cards.length, 1); await w.second[0]!.answer(FOUND); await w.clock.advance(MINUTE); assert.equal(w.cards.length, 1); assert.equal(w.second.length, 1);
});
const MID = '邻居家的猫会开门', SECRET = /割腕|会开门/u;
for (const [told, later] of [[NAME, '我也试过'], ['护腕割腕，软件里能退吗', '今天有点累'], ['那首歌叫割腕', '我昨晚也是']] as const) test(`前一位的话只到那个单独的进程为止，后一位平常那一问、记账那一问、写下的原因、她的心情、日志、存档、打印的行里都没有：${told} → ${later}`, async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-elsewhere-')), processes: string[][] = [], alone: string[] = [], printed: string[] = [], journal: unknown[] = [];
  // 记账时，写的「原因」就是这个进程听过的所有话：听过前一位的，就会写出来。
  const answer = (heard: readonly string[], book = heard.at(-1)!.includes('【记心情账】')) => book ? JSON.stringify({ context: 'concern', delta: { O: 2 }, reason: /割腕/u.test(heard.join()) ? '用户透露自己割腕过' : '用户有点累', confidence: 0.9, gesture: 'none' }) : heard.at(-1)!.startsWith('【再看一眼】') ? NOTHING : PLAIN;
  const w = world({ ask: async prompt => { alone.push(prompt); return answer([prompt]); }, reactions: clock => ({ directory: () => directory, journal: entry => { journal.push(entry); }, warmLine: { binary: async () => 'x', clock: () => clock.now, timers: clock.api, startProcess: async () => {
    const heard: string[] = []; processes.push(heard);
    const one: WarmProcess = { alive: true, busy: false, settled: async () => {}, close() { (one as { alive: boolean }).alive = false; }, async runTurn(line, _signal, emit) { heard.push(line); const output = answer(heard); emit('delta', output); return { output, superseded: false } as Awaited<ReturnType<WarmProcess['runTurn']>>; } };
    return one;
  } } }) });
  for (const kind of ['info', 'log', 'warn', 'error', 'debug'] as const) t.mock.method(console, kind, (...all: unknown[]) => { printed.push(all.map(String).join(' ')); });
  const judge = new SpeakOnlyJudge(speakOnlyAppJudge(true, async prompt => { alone.push(prompt); return answer([prompt], true); }, () => w.app.speakOnlyWarm(), { offered: () => [], send: () => {} } as unknown as SpeakOnlyEmojiPort)!);
  const mood = new MoodHost(directory, () => {}, () => w.clock.now), events: MoodJournalEvent[] = [];
  const turn = async (id: string, characterId: string, text: string) => {
    w.is.characterId = characterId; judge.heard(characterId, id); w.app.userTurn(id, text); w.safety.chat.turn(id, text, false); await w.clock.advance(SECOND); w.app.firstChar(id); await w.clock.advance(SECOND); w.safety.chat.over(id);
    const said = judge.judge(id, { characterId, userText: text, reply: '嗯。', persona: '', moodNow: '' }); await w.clock.advance(SECOND);
    const result = await said; assert.equal(result.kind, 'judged', JSON.stringify(result)); return (result as Extract<typeof result, { kind: 'judged' }>).judgment.appraisal;
  };
  try {
    mood.worry.kept.from(() => true); await mood.load(); mood.activate('two'); mood.setJournalObserver(event => events.push(event)); await w.app.load(); w.app.setEnabled(true); await w.clock.advance(20 * SECOND);
    await turn('m1', 'one', told); assert.equal(processes.length, 1); assert.equal(processes[0]!.length, 2, '前一位的两步在同一个进程里');
    await turn('mid', 'three', MID); await w.clock.advance(20 * SECOND); // 中间对第三位说的，也一样
    for (const [n, text] of [later, later].entries()) { // 刚换过来，还没有她的进程；有了她自己的进程以后
      const id = `n${n}`, from = alone.length, before = processes.length, own = processes.at(-1)!.length, appraisal = await turn(id, 'two', text);
      mood.event({ type: 'chat', id, reason: '收到用户聊天' }, 'two'); mood.event({ type: 'appraisal', id: `appraisal-${id}`, responseTo: id, ...appraisal }, 'two');
      const all: string[] = [...alone.slice(from), ...processes[before - 1]!.slice(own), ...processes.slice(before).flat()], apart = all.filter(prompt => prompt.startsWith('【再看一眼】'));
      assert.equal(apart.length, 1, text); assert.ok(apart[0]!.includes(told) && apart[0]!.includes(MID)); assert.equal(all.length, 3, '反应、另问的、记账'); for (const prompt of all) if (prompt !== apart[0]) assert.doesNotMatch(prompt, SECRET);
      assert.equal(appraisal.reason, '用户有点累'); await w.clock.advance(40 * SECOND);
    }
    assert.equal(processes[0]!.length, 2, '前一位的进程没有再听后一位的'); assert.ok(processes.slice(1).every(heard => !SECRET.test(heard.join()))); assert.ok(processes.length > 1);
    await mood.flush(); await w.app.dispose(); const files = await readdir(directory, { recursive: true, withFileTypes: true }), saved = await Promise.all(files.filter(file => file.isFile()).map(file => readFile(path.join(file.parentPath, file.name), 'utf8')));
    assert.ok(saved.some(text => text.includes('用户有点累')), '她的心情存下来了（「允许记录」开着，写下的原因也在）'); assert.ok(events.length && printed.length);
    for (const text of [...saved, ...printed, JSON.stringify(events), JSON.stringify(journal), JSON.stringify(mood.get()), JSON.stringify(w.cues), JSON.stringify(w.lifts)]) assert.doesNotMatch(text, SECRET);
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});
