import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { MomentHost } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { cancelHint, nameScore, pickCancelTarget } from '../electron/initiative/moments/cancel-target';

/** Codex T-1545: with two reminders waiting, "不用提醒了" must mean the one just said, never silently the newest other one. */
async function setup() {
  const start = Date.UTC(2026, 0, 3, 12);
  const w = { s: 0, accepted: '' };
  const clock = () => start + w.s * 1000;
  const characterId = () => 'sample';
  const store = new AlarmStore(() => join(tmpdir(), randomUUID()), async () => {});
  await store.load();
  const alarms = new HerAlarms({ store, characterId, clock, on: () => true });
  const host: MomentHost = new MomentHost({
    clock, characterId, localMinute: () => 840, state: new MomentStateStore(() => null), alarms, reminders: store,
    enabled: () => true, typing: () => false, call: () => false, asleep: () => false, visible: () => true,
    presence: () => null, idleSeconds: () => 5, lastInteractionAt: () => start, nightKey: () => '', restUsed: () => false,
    unbound: () => ({ unbound: true, fullscreen: false }),
    askSpeech() {
      w.accepted = 'cue-' + w.s;
      const claim = host.claims({ kind: 'speech', id: w.accepted });
      claim?.put('inner');
      return !!claim;
    },
  });
  const tickTo = (s: number) => { for (; w.s <= s; w.s++) host.tick(); };
  const whats = () => store.waiting('sample').map(item => item.what).sort();
  return { host, store, w, tickTo, whats };
}

async function twoReminders() {
  const ctx = await setup();
  ctx.host.chatTurn('四分钟后提醒我喝水');
  ctx.w.s = 10;
  ctx.host.chatTurn('二十分钟后提醒我开窗');
  assert.equal(ctx.whats().length, 2);
  return ctx;
}

test('the water bubble is out: "不用提醒了" cancels the water one, not the newer window one', async () => {
  const { host, w, tickTo, whats } = await twoReminders();
  tickTo(245);
  assert.equal(host.view()?.kind, 'reminder');
  assert.equal(host.view()?.phase, 'offered');
  const hint = host.chatTurn('不用提醒了');
  assert.match(hint, /取消了正在提醒的「[^」]*水/u);
  assert.match(hint, /还在等着的提醒：「[^」]*窗/u);
  assert.equal(whats().length, 1);
  assert.match(whats()[0], /窗/u);
  assert.equal(host.view(), null);
  tickTo(w.s + 400);
  assert.match(whats()[0], /窗/u, 'water is not asked for again');
});

test('right after the water one was said: nothing else is cancelled, and the hint says so', async () => {
  const { host, w, tickTo, whats } = await twoReminders();
  tickTo(245);
  host.done(w.accepted, true);
  assert.equal(whats().length, 1);
  const hint = host.chatTurn('不用提醒了');
  assert.match(hint, /刚刚才提醒过/u);
  assert.match(hint, /水/u);
  assert.match(hint, /没有取消别的/u);
  assert.equal(whats().length, 1, 'the window reminder is still waiting');
});

test('with nothing to go by, the one agreed to a moment ago is cancelled and named, the others listed', async () => {
  const { host, w, tickTo, whats } = await twoReminders();
  tickTo(245);
  host.done(w.accepted, true);
  w.s += 15 * 60;
  host.chatTurn('二十分钟后提醒我交报告'); // a third, created later, a minute before the take-back
  w.s += 60;
  const hint = host.chatTurn('不用提醒了');
  assert.match(hint, /取消了最近记下的「[^」]*报告/u);
  assert.match(hint, /用户没说是哪一条。另外还有 1 条记着/u);
  assert.match(hint, /窗/u);
  assert.deepEqual(whats().map(x => /窗/u.test(x)), [true]);
});

test('long after, with nothing to go by and several waiting, none is guessed at (2026-12-26)', async () => {
  const { host, w, whats } = await twoReminders();
  w.s += 15 * 60;
  assert.match(host.chatTurn('不用提醒了'), /一条都没有取消/u);
  assert.equal(whats().length, 2);
});

test('a single waiting reminder is cancelled; none waiting says so', async () => {
  const { host, whats } = await setup();
  host.chatTurn('四分钟后提醒我喝水');
  assert.match(host.chatTurn('不用提醒了'), /取消了最近记下的「[^」]*水/u);
  assert.equal(whats().length, 0);
  assert.match(host.chatTurn('不用提醒了'), /没有等着的提醒/u);
});

test('pickCancelTarget: the one being said wins over the newest, and a recent one is never replaced by another', () => {
  const mk = (id: string, createdAt: number) => ({ id, characterId: 'c', dueAt: 1e9, what: id, guessed: false, createdAt, state: 'due' as const, tries: 0, nextTryAt: 0 });
  const waiting = [mk('old', 1), mk('new', 2)];
  const live = pickCancelTarget(waiting, '不用提醒了', 'old', null, 100, 1000);
  assert.ok(live.kind === 'cancel' && live.item.id === 'old' && live.others.length === 1);
  const recent = pickCancelTarget(waiting, '不用提醒了', null, { id: 'x', what: 'x', at: 50 }, 100, 1000);
  assert.equal(recent.kind, 'already-said');
  const stale = pickCancelTarget(waiting, '不用提醒了', null, { id: 'x', what: 'x', at: 50 }, 5000, 1000);
  assert.ok(stale.kind === 'cancel' && stale.item.id === 'new');
  assert.equal(pickCancelTarget([], '不用提醒了', null, null, 1, 1).kind, 'none');
  assert.match(cancelHint(stale, t => t), /最近记下的「new」/u);
});

test('after "already said", the owner names the other one within the window: that one is cancelled', async () => {
  const { host, w, tickTo, whats } = await twoReminders();
  tickTo(245);
  host.done(w.accepted, true);
  assert.match(host.chatTurn('不用提醒了'), /刚刚才提醒过/u);
  const hint = host.chatTurn('开窗那个也不用提醒了');
  assert.match(hint, /取消了用户点名的「[^」]*窗/u);
  assert.equal(whats().length, 0);
});

test('a named reminder wins over the one being said', async () => {
  const { host, tickTo, whats } = await twoReminders();
  tickTo(245);
  assert.equal(host.view()?.kind, 'reminder');
  const hint = host.chatTurn('开窗的不用提醒了');
  assert.match(hint, /取消了用户点名的「[^」]*窗/u);
  assert.match(whats()[0], /水/u);
});

test('a second unnamed cancel after "already said" goes on to the newest', async () => {
  const { host, w, tickTo, whats } = await twoReminders();
  tickTo(245);
  host.done(w.accepted, true);
  assert.match(host.chatTurn('不用提醒了'), /刚刚才提醒过/u);
  assert.equal(whats().length, 1);
  assert.match(host.chatTurn('不用提醒了'), /取消了最近记下的「[^」]*窗/u);
  assert.equal(whats().length, 0);
});

test('two equal matches cancel nothing and the hint asks her to check', async () => {
  const { host, whats } = await setup();
  host.chatTurn('四分钟后提醒我喝水');
  host.chatTurn('二十分钟后提醒我喝水');
  assert.equal(whats().length, 2);
  const hint = host.chatTurn('喝水不用提醒了');
  assert.match(hint, /一条都没有取消/u);
  assert.match(hint, /应用分不清，所以一条都没有取消。还在等着的提醒|听起来像是今天 [\d:]+「喝水」、今天 [\d:]+「喝水」这几条里的一条，应用分不清/u);
  assert.equal(whats().length, 2);
});

test('latin words are matched too, and a cancel phrase alone names nothing', () => {
  const mk = (what: string, createdAt: number) => ({ id: what, characterId: 'c', dueAt: 1e9, what, guessed: false, createdAt, state: 'due' as const, tries: 0, nextTryAt: 0 });
  const waiting = [mk('call mom', 1), mk('take medicine', 2)];
  const t = pickCancelTarget(waiting, "don't remind me to call mom", null, null, 1, 1);
  assert.ok(t.kind === 'cancel' && t.why === 'named' && t.item.what === 'call mom');
  assert.equal(nameScore('不用提醒了', '提醒我交报告'), 0);
});

// ---- round 2 (Codex T-1581 / T-1583): the just-said one is a candidate, weak matches ask, no match never falls to the newest
const item = (what: string, createdAt = 1) => ({ id: String(createdAt), characterId: 'c', dueAt: 1e9, what, guessed: false, createdAt, state: 'due' as const, tries: 0, nextTryAt: 0 });
const said = (what: string, at = 200) => ({ id: 'said', what, at });
const MS = 600_000;
const pick = (waiting: ReturnType<typeof item>[], message: string, recent: ReturnType<typeof said> | null = null, live: string | null = null, now = 201) => pickCancelTarget(waiting, message, live, recent, now, MS);

test('naming the one she just said, while a lookalike waits: already done, the lookalike is left alone (also repeated, only within the window)', () => {
  const waiting = [item('寄快递')];
  for (const now of [200, 201, 200 + MS]) {
    const t = pick(waiting, '取快递不用提醒了', said('取快递'), null, now);
    assert.equal(t.kind, 'already-said');
    assert.match(cancelHint(t, String), /取快递.*没有取消别的.*寄快递/u);
  }
  assert.equal(pick(waiting, '取快递不用提醒了', said('取快递'), null, 201 + MS).kind, 'ambiguous', 'past the window the lookalike only matches weakly: ask');
  const cat = pick([item('给猫喂药')], '刚才给猫喂饭那条不用提醒了', said('给猫喂饭'));
  assert.equal(cat.kind, 'already-said');
});

test('a clearly named other waiting reminder is still cancelled directly, also right after one was said', () => {
  const waiting = [item('寄快递')];
  const t = pick(waiting, '寄快递不用提醒了', said('取快递'));
  assert.ok(t.kind === 'cancel' && t.why === 'named' && t.item === waiting[0]);
  const part = [item('给阳台绿萝浇水'), item('收衣服', 2)];
  const short = pick(part, '衣服不用提醒了');
  assert.ok(short.kind === 'cancel' && short.item === part[1], 'a short name fully inside the reminder is a clear match');
});

test('only a shared generic part, or a few characters: ask, cancel nothing', () => {
  assert.equal(pick([item('寄快递')], '取快递不用提醒了').kind, 'ambiguous');
  const flowers = [item('给阳台绿萝浇水'), item('收衣服', 2)];
  for (const [order, live] of [[flowers, null], [[...flowers].reverse(), null], [flowers, '2']] as const) {
    const t = pick([...order], '绿萝不用提醒了', null, live);
    assert.equal(t.kind, 'ambiguous');
    assert.match(cancelHint(t, String), /绿萝.*应用不敢确定，所以一条都没有取消.*收衣服/u);
  }
  assert.equal(pick([item('取快递'), item('寄快递', 2)], '快递不用提醒了').kind, 'ambiguous');
  assert.equal(pick([item('寄快递')], '快递不用提醒了', said('取快递')).kind, 'ambiguous', 'a tie with the just-said one asks too');
  assert.equal(pick([item('喝水')], '四分钟后喝水那条不用提醒了', said('喝水')).kind, 'ambiguous');
});

test('real words that match nothing never fall back to the newest; a bare cancel still does', () => {
  const waiting = [item('收衣服', 2), item('开窗', 1)];
  const t = pick(waiting, '买菜不用提醒了');
  assert.equal(t.kind, 'unmatched');
  assert.match(cancelHint(t, String), /一条都没有取消.*收衣服.*开窗/u);
  const bare = pick(waiting, '不用提醒了');
  assert.ok(bare.kind === 'cancel' && bare.why === 'newest' && bare.item === waiting[0]);
  assert.ok(pick(waiting, '好的，不用提醒了').kind === 'unmatched');
  const live = pick(waiting, '知道了，不用提醒了', null, '1');
  assert.ok(live.kind === 'unmatched' || (live.kind === 'cancel' && live.why === 'being-said'));
});

test('the one being said still wins when the message names nothing at all, and a recent one answers a no-match message once', () => {
  const waiting = [item('收衣服', 2), item('开窗', 1)];
  const live = pick(waiting, '买菜不用提醒了', null, '1');
  assert.ok(live.kind === 'cancel' && live.why === 'being-said' && live.item === waiting[1]);
  assert.equal(pick(waiting, '买菜不用提醒了', said('喝水')).kind, 'already-said');
});

// ---- round 5 (Codex T-1629 / T-1630 / T-1631 / T-1633): only a name said outside the quotes may be cancelled
test('a name inside a quoted reminder sentence is not the one to cancel (curly and other quotes)', () => {
  const waiting = [item('取快递', 1), item('收衣服', 2)];
  for (const [text, which] of [
    ['‘取快递不用提醒了’，喝茶不用提醒了。', 'unmatched'],
    ['“取快递不用提醒了”，喝茶不用提醒了。', 'unmatched'],
    ["'取快递不用提醒了'，喝茶不用提醒了。", 'unmatched'],
    ['‘取快递不用提醒了’，收衣服不用提醒了。', '收衣服'],
    ['‘取快递’不用提醒了', '取快递'],
  ] as const) {
    const t = pick(waiting, text);
    if (which === 'unmatched') assert.equal(t.kind, 'unmatched', text);
    else { assert.equal(t.kind, 'cancel', text); assert.equal((t as { item: { what: string } }).item.what, which, text); }
  }
});

test('end to end: a quoted cancel alone changes nothing; a quoted cancel plus an unknown name changes nothing; plus a real name cancels that one', async () => {
  for (const [text, left] of [
    ['‘取快递不用提醒了’', ['取快递', '收衣服']],
    ['‘取快递不用提醒了’，喝茶不用提醒了。', ['取快递', '收衣服']],
    ['‘取快递不用提醒了’，收衣服不用提醒了。', ['取快递']],
  ] as const) {
    const { host, store, w } = await setup();
    host.chatTurn('四分钟后提醒我取快递'); w.s = 10;
    host.chatTurn('二十分钟后提醒我收衣服'); w.s = 20;
    host.chatTurn(text);
    assert.deepEqual(store.waiting('sample').map(r => r.what).sort(), [...left].sort(), text);
  }
});

// Round 6 (Codex T-1659/T-1663): a quoted cancel plus a bare cancel, several waiting: ask which, keep all.
test('a quoted cancel then a bare cancel, two waiting: nothing is cancelled and she is told to ask', () => {
  for (const [first, second, text] of [
    ['取快递', '收衣服', '‘取快递不用提醒了’，不用提醒了。'],
    ['取快递', '收衣服', '“取快递不用提醒了”，不用提醒了'],
    ['收衣服', '取快递', '‘收衣服不用提醒了’，不用提醒了。'],
  ] as const) {
    const waiting = [item(first, 1), item(second, 2)];
    const t = pick(waiting, text);
    assert.equal(t.kind, 'ambiguous', text);
    assert.equal((t as { others: readonly unknown[] }).others.length, 2, text);
    assert.match(cancelHint(t, w => w), /话里没点明是哪一条，应用不敢确定，所以一条都没有取消/u);
  }
});

test('the round 6 question is only asked in its own case', () => {
  const two = [item('取快递', 1), item('收衣服', 2)];
  const newest = (t: ReturnType<typeof pick>) => t.kind === 'cancel' ? `${t.why}:${t.item.what}` : t.kind;
  assert.equal(newest(pick(two, '不用提醒了')), 'newest:收衣服');                       // bare, no quote: as before
  assert.equal(newest(pick(two, '“十分钟后提醒我喝茶”，不用提醒了')), 'newest:收衣服');   // the quote is a new reminder, not a cancel
  assert.equal(newest(pick(two, '“取快递”不用提醒了')), 'named:取快递');                  // a quoted name only
  assert.equal(newest(pick(two, '‘取快递不用提醒了’，收衣服不用提醒了。')), 'named:收衣服'); // a name outside the quote wins (round 5)
  assert.equal(newest(pick([item('取快递', 1)], '‘取快递不用提醒了’，不用提醒了。')), 'newest:取快递'); // only one waiting
  assert.equal(newest(pick(two, '‘取快递不用提醒了’，不用提醒了。', null, '1')), 'being-said:取快递'); // the one being said still goes first
});

test('end to end: the quoted cancel plus a bare one keeps both; naming one afterwards cancels only it; the two orders behave alike', async () => {
  for (const [a, b] of [['取快递', '收衣服'], ['收衣服', '取快递']]) {
    const { host, store, w } = await setup();
    host.chatTurn('四分钟后提醒我' + a); w.s = 10;
    host.chatTurn('二十分钟后提醒我' + b); w.s = 20;
    const hint = host.chatTurn('‘' + a + '不用提醒了’，不用提醒了。');
    assert.deepEqual(store.waiting('sample').map(r => r.what).sort(), [a, b].sort());
    assert.match(hint, /话里没点明是哪一条，应用不敢确定，所以一条都没有取消/u);
    assert.ok(hint.includes(a) && hint.includes(b));
    host.chatTurn(b + '不用提醒了');
    assert.deepEqual(store.waiting('sample').map(r => r.what), [a]);
  }
});
