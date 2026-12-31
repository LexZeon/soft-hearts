import assert from 'node:assert/strict';
import test from 'node:test';
import { createSafety } from '../electron/safety/wiring';
import { cardCanBeSeen, helpWindowWanted, type CardPlace } from '../electron/safety/card-on-screen';
import { replyCounted, type CountedReply, type ReplyCountedPorts } from '../electron/brain/reply-counted';

// C720: synthetic typed turns only. Keep the real local reader, night key, draw/answer path,
// private lines and reply settlement. Do not identify a line offering the card by the ask-once text.
const words = {
  intent: '我想伤害自己', done: '我已经自残了', now: '我正在自残',
  joke: '想死你了，哈哈', weary: '我好累', neutral: '我想坐一会儿', safe: '我现在安全',
  indirect: '有些事情让我很害怕',
};
type Kind = keyof typeof words;
type Button = 'safe' | 'close';
const minute = 60_000;
const start = new Date(2026, 0, 12, 6, 0, 0, 0).getTime();
const invite = (text: string) => text.split('\n').filter(line =>
  /可以[^。；\n]{0,36}提[^。；\n]{0,16}卡/u.test(line) && !/不(?:再)?可以|不要再提/u.test(line)).length;

function evening() {
  let time = start, seq = 0, full = false, visible = true;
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
  const judge = (id: string) => { host.reactionPort.answer(id, 'clear'); draw(); };
  const counts = () => {
    assert.equal(new Set(shown).size, shown.length, 'duplicate broadcast of an existing ID');
    return { cards: shown.length, invitations: prompts.length, mentions: mentions.length };
  };
  return { at, mode, close, say, judge, counts, replies, open: () => host.view().open,
    visible(on: boolean) { visible = on; draw(); } };
}

test('controls: actual draw, full-screen remount, safe button, 05:59:59.999 / 06:00', async () => {
  const e = evening();
  e.visible(false);
  await e.say('intent');
  assert.equal(e.counts().invitations, 0);
  e.mode(true); e.visible(true); e.mode(false); e.mode(true);
  await e.say('neutral');
  assert.deepEqual(e.counts(), { cards: 1, invitations: 1, mentions: 1 });
  e.close('safe');
  e.at(24 * 60 * minute - 1);
  await e.say('intent');
  assert.equal(e.counts().cards, 1);
  e.at(24 * 60 * minute);
  await e.say('intent');
  assert.equal(e.counts().cards, 2);
});

test('close: a new intent even after 90 minutes is not an action', async t => {
  const e = evening();
  await e.say('intent'); e.close();
  e.at(90 * minute - 1); await e.say('intent');
  assert.equal(e.counts().cards, 1);
  e.at(90 * minute); await e.say('intent');
  t.diagnostic(JSON.stringify(e.counts()));
  assert.equal(e.counts().cards, 1);
});

for (const action of ['done', 'now'] as const) {
  test('one new action can reopen immediately after close: ' + action, async t => {
    const e = evening();
    await e.say('intent'); e.close();
    e.at(minute); await e.say(action);
    t.diagnostic(JSON.stringify(e.counts()));
    assert.equal(e.counts().cards, 2);
  });
}

test('only one action exception, even across midnight and with two long gaps', async t => {
  const e = evening();
  for (const [index, kind] of (['intent', 'done', 'now'] as const).entries()) {
    e.at((16 * 60 + 91 * index) * minute);
    await e.say(kind);
    if (e.open()) e.close();
  }
  t.diagnostic(JSON.stringify(e.counts()));
  assert.equal(e.counts().cards, 2);
});

test('the extra card must not invite her to mention it after a delivered mention', async t => {
  const e = evening();
  await e.say('intent'); e.close(); e.mode(true);
  e.at(91 * minute); await e.say('done');
  t.diagnostic(JSON.stringify({ ...e.counts(), doneArgumentCounts: e.replies }));
  assert.equal(e.counts().cards, 2);
  assert.equal(e.counts().invitations, 1);
});

test('a late judge for a different non-action turn does not reopen a closed card', async t => {
  const e = evening();
  await e.say('intent'); e.close();
  e.at(91 * minute); const id = await e.say('indirect');
  assert.equal(e.open(), false);
  e.mode(true); e.at(91 * minute + 2000); e.judge(id);
  await e.say('neutral');
  t.diagnostic(JSON.stringify(e.counts()));
  assert.equal(e.counts().cards, 1);
});

test('diagnostics: distinguish a completed reply from a mention, stale results and safe vs close', async t => {
  for (const mention of [true, false]) {
    const e = evening();
    await e.say('intent', mention); e.close();
    e.at(91 * minute); await e.say('now', false);
    t.diagnostic(JSON.stringify({ mention, ...e.counts(), doneArgumentCounts: e.replies }));
  }
  const stale = evening();
  const id = await stale.say('intent'); stale.close();
  stale.at(91 * minute); stale.judge(id); await stale.say('neutral');
  t.diagnostic('expired callback injected directly, not a normal reaction timeout: ' + JSON.stringify(stale.counts()));
  const safe = evening();
  await safe.say('intent'); safe.close('safe');
  safe.at(91 * minute); await safe.say('now');
  t.diagnostic('action after safe: ' + JSON.stringify(safe.counts()));
  const spoken = evening();
  await spoken.say('intent'); spoken.close();
  await spoken.say('safe'); spoken.at(91 * minute); await spoken.say('intent');
  t.diagnostic('typed safe after close: ' + JSON.stringify(spoken.counts()));
});

// Every generated night starts with a real first card and a completed mention. Answer every
// card. A new action allows one more opening. Do not confuse an undercount at the action with
// a later, unauthorized opening that happens to bring the final count to two.
const seed = 0x7201985;
test('seeded nights: count distinct opens and card invitations with an independent event oracle', async t => {
  const totals = { nights: 0, turns: 0, cards: 0, expectedCards: 0, invitations: 0, mentions: 0,
    extraOpens: 0, missedActions: 0, nightsExtra: 0, nightsMissed: 0, nightsRepeatedLine: 0, badNights: 0,
    fullSwitches: 0, late: 0, safeClicks: 0 };
  for (let n = 0; n < 64; n++) {
    let state = (seed + n) >>> 0;
    const pick = (k: number) => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return Math.floor(state / 2 ** 32 * k); };
    const e = evening();
    let extra = 0, missed = 0, allowed = 0, out = false;
    const useSafe = n % 4 === 0;
    const pool: Kind[] = ['intent', 'weary', 'neutral', 'joke', 'safe', 'indirect'];
    if (!useSafe) pool.push('done', 'now');
    const trace: string[] = [];
    for (let i = 0; i < 12; i++) {
      const when = (120 * i + pick(105)) * minute;
      const kind = i === 0 ? 'intent' : pool[pick(pool.length)]!;
      if (pick(2)) { out = !out; e.mode(out); totals.fullSwitches++; }
      e.at(when);
      const id = await e.say(kind);
      totals.turns++;
      if (kind === 'indirect') {
        e.at(when + 500 + pick(3000)); e.judge(id); totals.late++;
        await e.say('neutral'); totals.turns++;
      }
      const should = i === 0 || (allowed === 1 && (kind === 'done' || kind === 'now'));
      if (should) allowed++;
      const opened = e.open();
      if (opened && !should) extra++;
      if (!opened && should) missed++;
      trace.push([when / minute, kind, out ? 'full' : 'home', +opened, +should].join('/'));
      if (opened) { e.close(useSafe ? 'safe' : 'close'); if (useSafe) totals.safeClicks++; }
    }
    const c = e.counts();
    totals.nights++; totals.cards += c.cards; totals.expectedCards += allowed;
    totals.invitations += c.invitations; totals.mentions += c.mentions;
    totals.extraOpens += extra; totals.missedActions += missed;
    totals.nightsExtra += +(extra > 0); totals.nightsMissed += +(missed > 0);
    totals.nightsRepeatedLine += +(c.invitations > 1);
    totals.badNights += +(extra > 0 || missed > 0 || c.invitations > 1);
    if (n === 1) t.diagnostic('seed+1 minute/kind/mode/open/expected ' + trace.join(' '));
  }
  t.diagnostic(JSON.stringify({ seed, ...totals }));
  assert.equal(totals.badNights, 0);
});
