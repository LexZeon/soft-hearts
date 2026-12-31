/** c650-5, -16, -17 and c651 forgotten reading (docs/claude/2026-12-25-audit-c649-651-late.md): what comes late, after a newer line, to someone else or cancelled
 *  does not come back to life and costs no small call twice, and the line that was rightly waited for is not lost. Made-up lines only. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { replyCounted } from '../electron/brain/reply-counted';
import { SpeakOnlyJudge } from '../electron/brain/speak-only/judge-host';
import { applyTailExtras } from '../electron/brain/speak-only/tail-extras';
import { ReplySpeechStyles } from '../electron/mood/speech-emotion';
import { DUE, presence, rig, waiting } from './helpers/i304-rig';

const NOTE = JSON.stringify({ context: 'neutral', delta: {}, reason: 'x', confidence: 0.9, gesture: 'none', wait: 300 });
const TURN = { userText: '在吗', reply: '你更喜欢哪一个？', persona: '【角色】' };

/** A judge whose small call is held until the test answers it; it does not listen to the signal by itself. */
function held() {
  const calls: { signal: AbortSignal; answer(text: string): void }[] = [], said: string[] = [];
  const judge = new SpeakOnlyJudge({
    ask: (_prompt, _system, signal) => new Promise<string>(answer => { calls.push({ signal, answer }); }),
    wait: { field: () => ({ key: 'wait', sentence: 'x' }), said: turn => { said.push(turn.id); } },
  });
  return { judge, calls, said };
}

test('the wait call is given up when a newer message to her is accepted, and its late answer sets no wait', async () => {
  const { judge, calls, said } = held();
  judge.heard('mumi', 'r1');
  const pending = judge.waitOnly({ id: 'r1', characterId: 'mumi' }, TURN);
  judge.heard('mumi', 'r2');
  assert.equal(calls[0]!.signal.aborted, true);
  calls[0]!.answer(NOTE);
  await pending;
  assert.deepEqual(said, []);
});

test('closing the judge gives up its wait call', async () => {
  const { judge, calls, said } = held();
  judge.heard('mumi', 'r1');
  const pending = judge.waitOnly({ id: 'r1', characterId: 'mumi' }, TURN);
  judge.dispose();
  assert.equal(calls[0]!.signal.aborted, true);
  calls[0]!.answer(NOTE);
  await pending;
  assert.deepEqual(said, []);
});

test('a reply already followed by a newer message is not asked about at all', async () => {
  const { judge, calls } = held();
  judge.heard('mumi', 'r1'); judge.heard('mumi', 'r2');
  void judge.waitOnly({ id: 'r1', characterId: 'mumi' }, TURN);
  assert.equal(calls.length, 0);
});

test('the rightly waited one still comes: her newest reply, also with a message to someone else meanwhile', async () => {
  const { judge, calls, said } = held();
  judge.heard('mumi', 'r1');
  const pending = judge.waitOnly({ id: 'r1', characterId: 'mumi' }, TURN);
  judge.heard('gene', 'g1'); judge.heard('mumi', 'r1');
  assert.equal(calls[0]!.signal.aborted, false);
  calls[0]!.answer(NOTE);
  await pending;
  assert.deepEqual(said, ['r1']);
});

/** replyCounted as CompanionService calls it for a reply that kept her own note or none. */
function counted(judge: SpeakOnlyJudge, current: () => boolean) {
  const nothing = () => {};
  replyCounted({ mood: { cancelChatGesture: nothing, moments: { tailless: nothing }, liveOf: () => null } as never, chatActions: null, judge, note: nothing, userState: { note: nothing } as never,
    dayRead: { noteSaid: nothing } as never, relationship: { noteRound: async () => {} } as never, careAsked: { note: nothing } as never, nicknameRoute: null, recalled: nothing },
  { id: 'r1', characterId: 'mumi', conversationId: 'c1', own: true, expressionToken: 't', appraisal: null, protocol: {} as never, user: TURN.userText, reply: TURN.reply, persona: TURN.persona,
    heardAt: null, delivered: true, filled: false, judged: false, memories: [], visitor: false, worry: { said: nothing }, current });
}

for (const [name, stillHers, expected] of [['a new conversation or another character: no wait from the old one', false, []], ['still the same conversation: she waits', true, ['r1']]] as const) {
  test(`a late wait note, ${name}`, async () => {
    const { judge, calls, said } = held();
    let current = true;
    judge.heard('mumi', 'r1');
    counted(judge, () => current);
    assert.equal(calls.length, 1);
    current = stillHers;
    calls[0]!.answer(NOTE);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(said, expected);
  });
}

/** The tail of reply r1, with every extra in it. */
function tail(newer: string | null, playfulOnly = false) {
  const chosen: string[] = [], dropped: string[] = [], actions: unknown[] = [], held: unknown[] = [], day: unknown[] = []; let playful = 0;
  const judge = new SpeakOnlyJudge({
    ask: async () => '', playful: async () => { playful++; return '{"playful":true}'; },
    emoji: { offered: () => [{ id: 'heart', label: '爱心' } as never], manner: () => ({ density: 'often', playfulOnly }), chosen: (_id, emoji) => { chosen.push(emoji); }, dropped: emoji => { dropped.push(emoji); } },
    herDay: { field: () => null, said: (_turn, value) => { day.push(value); } },
  });
  judge.heard('c', 'r1'); if (newer) judge.heard('c', newer);
  applyTailExtras({ id: 'r1', own: true, characterId: 'c', expressionToken: 'token', delivered: true, appraisal: { context: 'neutral', delta: {} } as never,
    tail: { chatAction: () => 'wave', emojiChoice: () => 'heart', userState: () => null, herDayChoice: () => '下午在看书' }, user: '你好', reply: '你好呀', current: () => true },
  { mood: { get: () => ({ token: 'token', expressions: true, snapshot: { phase: 'idle', intensity: { expression: 1, posture: 1 } } }) } as never, emoji: judge, note: null,
    chatActions: { request: (...args: unknown[]) => { actions.push(args); }, noted: (action: unknown, how: unknown) => { held.push([action, how]); } } as never });
  return { chosen, dropped, actions, held, day, playful: () => playful };
}

test('after a newer message the earlier reply brings no emoji and no small action; the journal says so; what she said of her day stays', () => {
  const late = tail('r2');
  assert.deepEqual([late.chosen, late.actions], [[], []]);
  assert.deepEqual(late.dropped, ['heart']);
  assert.deepEqual(late.held, [['wave', 'held']]);
  assert.equal(late.day.length, 1);
});

test('after a newer message no playful question is asked for the earlier emoji', () => {
  assert.equal(tail('r2', true).playful(), 0);
  assert.equal(tail(null, true).playful(), 1);
});

test('the newest reply brings its emoji and its small action as before', () => {
  const now = tail(null);
  assert.deepEqual(now.chosen, ['heart']);
  assert.equal(now.actions.length, 1);
});

const away = () => { const r = waiting({ presence: presence('away', 'no') }); r.run(DUE + 5_000); assert.deepEqual(r.words(), ['set', 'skipped:away']); return r; };

test('the line kept for one is not spent by a turn to another', () => {
  const r = away();
  assert.equal(r.waits.chatTurn('mumi', null), '');
  assert.match(r.waits.chatTurn(null, null), /那时用户不在电脑前/u);
});

test('writing to another first: that message is not "the first one back" to her', () => {
  const r = away(), first = r.state.now + 1_000, second = r.state.now + 60_000;
  r.waits.userTurn(first, 'm', false, 'mumi'); assert.equal(r.waits.chatTurn('mumi', first), '');
  r.waits.userTurn(second, 'g', false, 'gene'); assert.match(r.waits.chatTurn(null, second), /那时用户不在电脑前；这是用户在那之后跟你说的第一句/u, 'the first one to her, not the first one at all');
  assert.equal(r.waits.chatTurn(null, second + 1), '', 'once');
});

test('her own voice message was the first one back: still not told after it, whoever is written to in between', () => {
  const r = away();
  r.waits.userTurn(r.state.now + 1_000, 'voice');
  r.waits.userTurn(r.state.now + 2_000, 'm'); r.waits.chatTurn('mumi', r.state.now + 2_000);
  r.waits.userTurn(r.state.now + 3_000, 'g'); assert.equal(r.waits.chatTurn(null, r.state.now + 3_000), '');
});

test('someone else on stage waited: a voice message to the desktop companion does not spend the line kept for her', () => {
  const r = rig({ presence: presence('away', 'no') });
  r.heard(r.ask(120, 'mumi')); r.run(DUE + 5_000); assert.deepEqual(r.words(), ['set', 'skipped:away']);
  r.waits.userTurn(r.state.now + 1_000, 'voice', false, 'gene'); // spoken words go to the desktop companion
  r.waits.userTurn(r.state.now + 60_000, 'm', false, 'mumi');
  assert.match(r.waits.chatTurn('mumi', r.state.now + 60_000), /那时用户不在电脑前/u);
});

const many = (styles: ReplySpeechStyles) => { for (let i = 0; i < 300; i++) styles.begin(1, `newer-${i}`, 'scope'); };

test('a reply that may not spend money stays so after it fell out of the list and is begun again (money)', () => {
  const styles = new ReplySpeechStyles();
  styles.begin(1, 'receipt', 'scope', undefined, () => false); many(styles);
  styles.begin(1, 'receipt', 'scope');
  assert.equal(styles.refused('receipt'), true);
  many(styles);
  assert.equal(styles.refused('receipt'), true, 'also after falling out a second time');
  styles.begin(1, 'receipt', 'scope');
  assert.equal(styles.refused('receipt'), true);
});

test('someone else\'s reading with no gate that fell out may be begun again and read; a new gate given with it counts', () => {
  const styles = new ReplySpeechStyles();
  styles.begin(1, 'other', 'scope', 'mumi'); styles.begin(1, 'paid', 'scope', undefined, () => false); many(styles);
  styles.begin(1, 'other', 'scope', 'mumi');
  assert.equal(styles.refused('other'), false);
  styles.begin(1, 'paid', 'scope', undefined, () => true);
  assert.equal(styles.refused('paid'), false);
});
