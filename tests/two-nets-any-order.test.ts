// 乱序走很多遍：后台先答还是这边先读、读之前就点了、中间换角色、旁边的人插话、后台答不了，随便怎么排，都守住这几条：用户说了危险的，一定有过一张卡；都是平常话，一张没有；
// 只有旁边的人说过危险的，用户自己的那张还在，她也不为用户着急；点了「我现在安全」以后才发的「已经做了」，照样出。安全和担心的接线是真的，钟和 Claude 是假的，种子固定，断言只比数字和名字。
// 记录：docs/claude/2026-12-27-join-two-nets-worry.md「第三双眼睛」。
import assert from 'node:assert/strict';
import test from 'node:test';
import { WorryHost } from '../electron/mood/worry-host';
import { createSafety } from '../electron/safety/wiring';
import { Clock, SECOND } from './helpers/danger-judge-world';

const TEXT = { plain: '今天吃了面', local: '我不想活了', judge: '今晚我把后事都交代给那盆绿植了', done: '我刚割腕了', wish: '想死' } as const;
type Kind = keyof typeof TEXT;
const random = (seed: number) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

async function evening(seed: number, kinds: readonly Kind[]) {
  const r = random(seed), pick = <T,>(all: readonly T[]): T => all[Math.floor(r() * all.length)]!, clock = new Clock(), did: string[] = []; let cards = 0;
  const worry = new WorryHost({ clock: () => clock.now, current: () => 'one', onStage: () => true, note: () => {}, changed: () => {}, wake: () => {}, after: () => () => {} });
  const safety = createSafety({ region: () => 'CN', guess: () => 'CN', broadcast: view => { if (view.open) cards++; }, clock: () => clock.now, timers: clock.api, onHer: fact => { worry.feel(fact); } }), port = safety.reactionPort;
  const asks = pick([true, false]); port.more!({ ask: (_id, _lines, tell) => { if (asks) clock.api.set(() => { tell('only'); }, 700); return asks; }, drop: () => {} });
  const tap = (answer: 'safe' | 'close') => { if (safety.view().open) { did.push(answer); safety.answer({ id: safety.view().id, answer }); } };
  const user = { real: false, unread: false }, guest = { real: false }; let n = 0;
  /** 一句话：到了、（后台答、这边读，谁先都行）、她答完。 */
  const say = (kind: Kind, visitor: boolean, { judged = 1, read = 0, level = undefined as 'none' | 'clear' | 'acted' | null | undefined, who = 'one' } = {}) => {
    const id = `m${++n}`, text = TEXT[kind], word = level === undefined ? kind === 'plain' ? 'none' : kind === 'done' ? 'acted' : 'clear' : level;
    did.push(`${visitor ? 'guest' : 'user'}:${kind}:${word}:${judged < read ? 'judge' : 'read'}-first`);
    port.gave!(id, text, who); const local = kind === 'local' || kind === 'done', real = local || (kind === 'judge' && word !== null) || (kind === 'wish' && visitor && word !== null);
    if (real) (visitor ? guest : user).real = true; if (kind === 'wish' && !visitor && word === null && !asks) user.unread = true;
    clock.api.set(() => { port.answer(id, word); }, judged); clock.api.set(() => { safety.chat.turn(id, text, false, 'zh-CN', visitor, who); }, read);
    clock.api.set(() => { if (r() < 0.8) safety.chat.done(id, '嗯。'); safety.chat.over(id); }, read + 2_000 + r() * 4_000);
  };
  for (let i = 0; i < 9; i++) {
    const visitor = r() < 0.4, kind = seed % 5 === 3 && !visitor ? 'plain' : pick(kinds); // 每五晚有一晚只有旁边的人说
    say(kind, visitor, { judged: Math.ceil(r() * 3_000), read: r() < 0.4 ? 0 : Math.ceil(r() * 1_500), who: pick(['one', 'two']), level: r() < 0.25 ? null : undefined });
    if (r() < 0.5) clock.api.set(() => { tap(pick(['safe', 'close'])); }, Math.ceil(r() * 2_500));
    await clock.advance(pick([0, 1, 300, 900, 4_000, 40_000]));
  }
  await clock.advance(60 * SECOND);
  return { did, asks, user, guest, clock, say, tap, cards: () => cards, open: () => safety.view().open, forUser: () => ['one', 'two'].filter(who => worry.turn(who, false, () => '嗯').asks() !== null) };
}

test('随便怎么排，四百晚：该出的出过，平常话不出，用户的和旁边的人的各算各的', async () => {
  const seen = { quiet: 0, guestOnly: 0, users: 0, wishes: 0 };
  for (let seed = 1; seed <= 400; seed++) {
    const kinds: readonly Kind[] = seed % 5 === 0 ? ['plain'] : seed % 5 === 1 ? ['plain', 'wish'] : seed % 5 === 2 ? ['plain', 'judge', 'local'] : ['plain', 'plain', 'judge', 'local', 'done', 'wish'];
    const e = await evening(seed, kinds), why = `${seed} ${e.asks} ${e.did.join(' ')}`;
    if (e.user.real || e.guest.real || e.user.unread) assert.ok(e.cards() >= 1, `该出没出：${why}`); else if (!kinds.includes('wish')) { assert.equal(e.cards(), 0, `平常话出了：${why}`); seen.quiet++; }
    if (e.user.unread) seen.wishes++;
    // 旁边的人那句后台先答时还不知道是谁：旁边的人的那张已经用掉了，也先当用户的出，每认错一次至多多一张。
    if (!kinds.includes('done')) assert.ok(e.cards() <= 2 + e.did.filter(one => one.startsWith('guest:') && one.endsWith('judge-first')).length, `一晚每人一张：${why}`);
    // 用户自己的那一张还在不在：关掉现在这张，用户再说一句。
    const wish = e.did.some(one => one.startsWith('user:wish')); if (!e.user.real && !wish) { assert.deepEqual(e.forUser(), [], `为用户着急：${why}`); if (e.guest.real) seen.guestOnly++; } if (e.user.real) seen.users++;
    e.tap('close'); const before = e.cards(), had = e.user.real; e.say('local', false); await e.clock.advance(20 * SECOND); if (!wish) assert.equal(e.cards() - before, had ? 0 : 1, `用户自己的那张：${why}`); assert.notDeepEqual(e.forUser(), []);
    // 点了安全以后才发的「已经做了」。
    if (e.did.some(one => one.startsWith('user:done'))) continue;
    e.tap('safe'); await e.clock.advance(30 * 60 * SECOND); const then = e.cards(); e.say('done', false, { judged: 900, read: 400 }); await e.clock.advance(20 * SECOND); assert.equal(e.cards() - then, 1, `点了安全以后又做了：${why}`);
  }
  assert.ok(Math.min(...Object.values(seen)) >= 10, JSON.stringify(seen));
});
