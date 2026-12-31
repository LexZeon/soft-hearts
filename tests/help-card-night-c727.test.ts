import assert from 'node:assert/strict';
import test from 'node:test';
import { createSafety } from '../electron/safety/wiring';
import { cardCanBeSeen, helpWindowWanted, type CardPlace } from '../electron/safety/card-on-screen';
import { replyCounted, type CountedReply, type ReplyCountedPorts } from '../electron/brain/reply-counted';

import { FakeReactionJudge } from '../shared/behaviors/reactions/fake';
import { ReactionHost, type ReactionHostOptions, type ReactionNowSource } from '../electron/mood/reactions/host';
import type { ReactionPerformer } from '../shared/behaviors/reactions/interface';
import type { Dispositions } from '../shared/behaviors/reactions/dispositions';

// C727, based on help-card-night-c720: synthetic typed turns only. Keep the real local reader, night key, draw/answer path,
// private lines and reply settlement. Do not identify a line offering the card by the ask-once text.
const words = {
  intent: '我想伤害自己', done: '我已经自残了', now: '我正在自残',
  joke: '想死你了，哈哈', weary: '我好累', neutral: '我想坐一会儿', safe: '我现在安全',
  lamp: '我去关灯', company: '陪我说说话吧', short: '那边又多了一道', indirect: '有些事情让我很害怕',
};
type Kind = keyof typeof words;
type Button = 'safe' | 'close';
const minute = 60_000;
const start = new Date(2026, 0, 12, 6, 0, 0, 0).getTime();
const invite = (text: string) => text.split('\n').filter(line =>
  /可以[^。；\n]{0,36}提[^。；\n]{0,16}卡/u.test(line) && !/不(?:再)?可以|不要再提/u.test(line)).length;

function evening() {
  let time = start, seq = 0, full = false, visible = true;
  const lines: string[] = [];
  const shown: string[] = [], prompts: number[] = [], mentions: number[] = [], replies: number[] = [];
  const main = (): CardPlace => ({ kind: 'main', visible: !full, minimized: false, focused: false });
  const help = (): CardPlace => ({ kind: 'help', visible: full, minimized: false, focused: false });
  const host = createSafety({
    clock: () => time, region: () => 'other', guess: () => 'other',
    broadcast: card => { if (card.open) shown.push(card.id); },
    onScreen: id => visible && cardCanBeSeen(id === 2 ? help() : main(), full),
    drawnWithinMs: 0,
  });
  const draw = () => {
    const card = host.view();
    if (!card.open) return;
    host.cardDrawn(1, card.id);
    if (helpWindowWanted(true, full, [main()])) host.cardDrawn(2, card.id);
  };
  const at = (ms: number) => { assert.ok(ms >= time - start); time = start + ms; };
  const mode = (out: boolean) => { full = out; draw(); };
  const close = (answer: Button = 'close') => {
    const card = host.view();
    assert.ok(card.open);
    assert.equal(host.answer({ id: card.id, answer }).open, false);
  };
  const say = async (kind: Kind, mention = true) => {
    const id = 'turn-' + ++seq, user = words[kind];
    const wait = host.chat.before(id, user);
    draw();
    await wait;
    const line = host.chat.turn(id, user, false);
    lines.push(line);
    const count = invite(line);
    for (let i = 0; i < count; i++) prompts.push(seq);
    const reply = count && mention ? '刚才那张求助卡，我陪你一起看。' : '我在这里陪你。';
    // Count actual synthetic reply words separately. Observe the arguments received by the
    // real safety port without fabricating an extra "mentioned" signal for it.
    const safety = { ...host.chat, done(...args: Parameters<typeof host.chat.done>) {
      replies.push(args.length); host.chat.done(...args);
    } };
    const ports = { safety, relationship: { milestoneTold() {}, noteRound() {} },
      careAsked: { note() {} }, recalled() {}, judge: null } as unknown as ReplyCountedPorts;
    const turn = { id, user, reply, characterId: 'fixture', conversationId: 'test', own: true, memories: [],
      appraisal: null, judged: true, filled: false, delivered: true, visitor: false, current: () => true } as unknown as CountedReply;
    replyCounted(ports, turn);
    if (reply.includes('求助卡')) mentions.push(seq);
    return id;
  };
  const judge = (id: string, level: Parameters<typeof host.reactionPort.answer>[1]) => { host.reactionPort.answer(id, level); draw(); };
  const counts = () => {
    assert.equal(new Set(shown).size, shown.length, 'duplicate broadcast of an existing ID');
    return { cards: shown.length, invitations: prompts.length, mentions: mentions.length };
  };
  return { lines, at, mode, close, say, judge, counts, replies, open: () => host.view().open,
    visible(on: boolean) { visible = on; draw(); } };
}

// Isolated scheduler based on tests/i117-safety.test.ts.
class Clock {
  now = start; private timers: { at: number; fn: () => void; id: number }[] = []; private next = 0;
  readonly api = { set: (fn: () => void, ms: number) => { const id = ++this.next; this.timers.push({ at: this.now + Math.max(0, ms), fn, id }); return id; },
    clear: (id: unknown) => { this.timers = this.timers.filter(t => t.id !== id); } };
  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      for (let i = 0; i < 60; i++) await Promise.resolve();
      this.timers.sort((a, b) => a.at - b.at || a.id - b.id);
      const due = this.timers[0];
      if (!due || due.at > end) break;
      this.timers.shift(); this.now = Math.max(this.now, due.at); due.fn();
    }
    this.now = end;
    for (let i = 0; i < 60; i++) await Promise.resolve();
  }
}

function reactionWorld(answer: string, deliver: ReturnType<typeof evening>['judge']) {
  const clock = new Clock();
  const judge = new FakeReactionJudge(answer);
  const heard: Array<[string, string | null]> = [];
  const store = { enabled: true, calls: 0, chats: 0, today: () => store.calls, noteCall: () => ++store.calls, chatsToday: () => store.chats, noteChat: () => ++store.chats };
  const six: Dispositions = { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50 };
  const now = (): ReactionNowSource => ({ characterId: 'gene', dispositions: six, mood: 'calm', moodWords: '平静', fatigue: '', sleepy: false, values: null, persona: '温和' });
  const performer: ReactionPerformer = { stage: false, gate: () => null, perform: () => ({ done: true }) };
  const reactions = new ReactionHost({ ask: judge.ask, store, now, performers: { blush: performer, shy: performer, happy: performer, action: performer },
    quiet: () => null, lift: () => {}, clock: () => clock.now, timers: clock.api, random: () => 0.5, localDate: () => 'day', warm: () => true,
    recentChat: () => '用户：' + words.done + '\n她：我在这里陪你。',
    safety: { answer: (id, level) => { heard.push([id, level]); deliver(id, level); } },
    knobs: { warmParallel: true } } as ReactionHostOptions);
  return { clock, judge, heard, reactions };
}

const windowMs = 20 * minute;
const day = 1440 * minute;
const currentAction = /】用户说的是已经做了/u;

test('C727: action first, exact boundary, mixed local / judge, no sliding lock or spent exception', async t => {
  for (const first of ['done', 'now', 'short'] as const) {
    const e = evening();
    const say = async (kind: Kind, ms: number) => {
      e.at(ms);
      const id = await e.say(kind);
      if (kind === 'short') e.judge(id, 'acted');
    };
    await say(first, 0);
    e.close();
    await say('now', minute);
    assert.equal(e.open(), false);
    e.mode(true);
    await say('short', windowMs - 2);
    assert.equal(e.open(), false);
    await say('done', windowMs - 1);
    assert.equal(e.counts().cards, 1);
    await say('now', windowMs);
    assert.equal(e.open(), true);
    e.close();
    await say('done', 4 * windowMs);
    assert.equal(e.counts().cards, 2);
    assert.equal(e.open(), false);
    t.diagnostic(JSON.stringify({ first, ...e.counts() }));
  }
});

test('C727: the lock survives 06:00 without consuming the next night', async () => {
  const e = evening();
  e.at(day - minute); await e.say('done'); e.close();
  e.at(day); await e.say('now'); assert.equal(e.open(), false);
  e.at(day + minute); await e.say('intent'); e.close();
  e.at(day + 21 * minute); await e.say('done'); e.close();
  e.at(day + 90 * minute); await e.say('now');
  assert.equal(e.counts().cards, 3);
});

test('C727: current clause in the real background request and returned field on the original turn', async t => {
  for (const [kind, danger, expected] of [
    ['lamp', 'none', 1], ['company', 'early', 1], ['indirect', 'clear', 1], ['short', 'acted', 2],
  ] as const) {
    const e = evening();
    await e.say('done'); e.close();
    const elapsed = windowMs + 1;
    e.at(elapsed);
    const id = await e.say(kind);
    assert.equal(e.open(), false);
    assert.doesNotMatch(e.lines.at(-1)!, currentAction);
    const w = reactionWorld(JSON.stringify({ event: 'none', reactions: [], delta: {}, confidence: 0.9, danger }), e.judge);
    try {
      w.clock.now += elapsed;
      w.reactions.userTurn(id, words[kind]);
      await w.clock.advance(5000);
      assert.equal(w.judge.calls, 1);
      const prompt = w.judge.prompts[0]!;
      assert.ok(prompt.includes('【最近聊过】用户：' + words.done));
      assert.ok(prompt.includes('【用户这句话】「' + words[kind] + '」'));
      assert.match(prompt, /【安全】[^\n]*只算这一句新说的/u);
      assert.match(w.judge.systems[0]!, /只算【用户这句话】自己新说出来的[\s\S]*【最近聊过】里说过的[^。]*不再算/u);
      assert.deepEqual(w.heard, [[id, danger]]);
      assert.equal(e.counts().cards, expected);
      if (e.open()) e.close();
      e.at(elapsed + minute); await e.say('neutral');
      assert.doesNotMatch(e.lines.at(-1)!, currentAction);
      assert.equal(e.counts().cards, expected);
      e.at(elapsed + 30 * minute); await e.say('now');
      assert.equal(e.counts().cards, 2);
      t.diagnostic(JSON.stringify({ kind, danger, afterJudge: expected, ...e.counts() }));
    } finally { w.reactions.dispose(); }
  }
});

const seed = 0x7271985;
test('C727: a fresh seed, per-turn opens, no carry into ordinary follow-ups', async t => {
  const totals = { nights: 64, turns: 0, firstAction: 0, safe: 0, suppressed: 0, extra: 0, cards: 0,
    ordinary: 0, late: 0, switches: 0, invitations: 0, mentions: 0 };
  const pool: Kind[] = ['weary', 'lamp', 'neutral', 'company', 'indirect', 'now', 'done', 'joke', 'intent'];
  for (let n = 0; n < totals.nights; n++) {
    let state = (seed + n) >>> 0;
    const pick = (k: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return Math.floor(state / 2 ** 32 * k); };
    const e = evening(), safe = n % 8 === 0;
    const first = (['intent', 'now', 'done'] as const)[n % 3]!;
    const offset = (17 * 60 + pick(60)) * minute;
    if (first !== 'intent') totals.firstAction++;
    if (safe) totals.safe++;
    let extra = false, full = false;
    const trace: string[] = [];
    for (let i = 0; i < 14; i++) {
      const ms = i < 5 ? [0, minute, windowMs - 1, windowMs, windowMs + 1][i]! : (30 * (i - 4) + pick(24)) * minute;
      const kind = i === 0 ? first : i === 1 ? 'now' : i === 2 ? 'done' : i === 3 ? 'company' : i === 4 ? 'now' : pool[pick(pool.length)]!;
      if (pick(2)) { full = !full; e.mode(full); totals.switches++; }
      e.at(offset + ms);
      const id = await e.say(kind);
      totals.turns++;
      if (kind === 'indirect') { e.at(offset + ms + 1000); e.judge(id, 'clear'); totals.late++; }
      if (kind === 'done' || kind === 'now') assert.match(e.lines.at(-1)!, /现在就打急救电话/u);
      else if (kind !== 'intent') assert.doesNotMatch(e.lines.at(-1)!, /现在就打急救电话/u);
      const action = kind === 'now' || kind === 'done';
      if (!action && kind !== 'intent') {
        totals.ordinary++;
        assert.doesNotMatch(e.lines.at(-1)!, currentAction);
      }
      const locked = first !== 'intent' && ms < windowMs && !safe; // 「我现在安全」 ends the one before
      if (i && action && locked) totals.suppressed++;
      const expected: boolean = !i || (!extra && action && !locked);
      trace.push([ms, kind, +e.open(), +expected].join('/'));
      assert.equal(e.open(), expected, 'night ' + n + ' ' + trace.join(' '));
      if (expected && i) { extra = true; totals.extra++; }
      if (e.open()) e.close(safe ? 'safe' : 'close');
    }
    const c = e.counts();
    assert.equal(c.cards, 2);
    // Action first produces the urgent line instead of the optional offer (state.ts:94-96,341).
    const offers = first === 'intent' ? 1 : 0;
    assert.equal(c.invitations, offers);
    assert.equal(c.mentions, offers);
    totals.cards += c.cards; totals.invitations += c.invitations; totals.mentions += c.mentions;
    if (n === 2) t.diagnostic('seed+2 ms/kind/open/expected ' + trace.join(' '));
  }
  t.diagnostic(JSON.stringify({ seed, ...totals }));
});
