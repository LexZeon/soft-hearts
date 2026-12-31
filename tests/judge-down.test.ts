/**
 * The small model's second look at a line that hurt her (electron/brain/speak-only/second-read.ts, docs/claude/2026-12-23-judge-down.md): it adds a hurt
 * her own note missed, once, and never against her own reading. The real mood host, judge host and settlement; the model is a fake. Made-up lines only.
 */
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood';
import { replyCounted } from '../electron/brain/reply-counted';
import { SpeakOnlyJudge } from '../electron/brain/speak-only/judge-host';
import { missedHurt } from '../electron/brain/speak-only/second-read';
import { setHurtFeelings } from '../shared/foundation/mood-hurt';
import type { MoodContext } from '../shared/foundation/mood';
import { DEV_HARD_LINES, DEV_LINES, TEST_EN_LINES, TEST_HARD_LINES, TEST_LINES } from '../scripts/i263/judge-down-lines';

const MIN = 60_000, NOTE = (context: string, delta: object) => JSON.stringify({ context, delta, reason: '用户凶她', confidence: 0.9, gesture: 'none', wait: null });
const SNAPPED = NOTE('offense', { D: -2, O: -3, E: -3, C: 4, N: 2 });
/** Anything asked of it is a function that does nothing. */
const inert = (own: Record<string, unknown> = {}): never => new Proxy(own, { get: (target, key) => key in target ? target[key as string] : () => undefined }) as never;

type Meanwhile = (mood: MoodHost, clock: { now: number }) => void;
/** A real pat, as the window reports it. */
const pat: Meanwhile = (mood, clock) => {
  const input = (value: Record<string, unknown>) => mood.interaction({ token: mood.get().token, sessionId: 'pat', ...value });
  input({ type: 'phase', phase: 'rua' });
  for (let i = 0; i < 4; i++) { clock.now += 500; input({ type: 'rua', id: `pat-${i}`, activeMs: 500 }); }
  input({ type: 'phase', phase: 'idle' });
};

beforeEach(() => setHurtFeelings(true));
const homes: string[] = [];
after(async () => { setHurtFeelings(false); for (const home of homes) await rm(home, { recursive: true, force: true }); });

/** One typed reply that counts: her own note says `own`, the small model says `second`. Returns the mood before and after, and a clock to move on. */
async function turn(own: MoodContext, second: string, over: { newer?: boolean; current?: boolean; visitor?: boolean; wait?: boolean; earlier?: Meanwhile; during?: Meanwhile; since?: Meanwhile } = {}) {
  const home = await mkdtemp(path.join(os.tmpdir(), 'judge-down-')); homes.push(home);
  const clock = { now: 1_800_000_000_000 }, mood = new MoodHost(home, () => {}, () => clock.now);
  await mood.load(); mood.activate('c1');
  const judge = new SpeakOnlyJudge({ ask: async () => second, clock: () => clock.now, wait: { field: () => over.wait === false ? null : { key: 'wait', sentence: '盼不盼回应。' }, said: () => {} } });
  over.earlier?.(mood, clock); judge.heard('c1', 'm1');
  mood.event({ type: 'chat', id: 'm1' }, 'c1', { expressions: true }); const heardAt = mood.get().snapshot.lastInteractionAt; clock.now += 2_000; over.during?.(mood, clock);
  replyCounted(inert({ mood, judge, relationship: inert(), careAsked: inert(), userState: inert(), dayRead: inert() }),
    { id: 'm1', characterId: 'c1', conversationId: 'c', own: true, protocol: inert(), worry: inert(), appraisal: { context: own, delta: {}, reason: '收到一句话', gesture: 'none' }, expressionToken: mood.get().token, user: '烦不烦', reply: '好嘛', heardAt, persona: '【角色】',
      delivered: true, filled: false, judged: false, memories: [], visitor: over.visitor ?? false, current: () => over.current ?? true } as never);
  const before = mood.get().snapshot;
  if (over.newer) judge.heard('c1', 'm2');
  over.since?.(mood, clock);
  for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve));
  return { mood, clock, before, now: mood.get().snapshot, dispose: () => mood.flush().catch(() => {}) };
}

test('told off, and her own note says nothing happened: the second look makes it a hurt, with its reason, and it passes by itself', async t => {
  const r = await turn('neutral', SNAPPED); t.after(r.dispose);
  assert.equal(r.before.hurt, undefined);
  assert.equal(r.now.hurt?.kind, 'cross'); assert.equal(r.now.hurt?.cause, '用户凶她'); assert.equal(r.now.primary, 'upset');
  r.clock.now += 5 * MIN; assert.equal(r.mood.get().snapshot.primary, 'upset', 'still, five minutes later');
  r.clock.now += 35 * MIN; assert.equal(r.mood.get().snapshot.hurt, undefined, 'and within the hour it no longer shows');
});

test('and it is coaxed away as any other: pats, and a snack', async t => {
  const r = await turn('neutral', SNAPPED); t.after(r.dispose);
  for (let i = 0; i < 3; i++) { r.clock.now += 6_000; r.mood.event({ type: 'rua', id: `p${i}`, effectiveMs: 5_000 }, 'c1', { expressions: true }); }
  assert.equal(r.mood.get().snapshot.hurt, undefined);
});

test('her own reading stands: a joke to her, the user hurting, a hurt she noted herself; and nothing is added to an ordinary line', async t => {
  for (const own of ['positive', 'support', 'concern'] as const) { const r = await turn(own, SNAPPED); t.after(r.dispose); assert.equal(r.now.hurt, undefined, own); assert.deepEqual(r.now.values, r.before.values, own); }
  const once = await turn('disappointment', SNAPPED); t.after(once.dispose);
  assert.equal(once.now.hurt?.kind, 'sad', 'hers'); assert.equal(once.now.hurt?.depth, once.before.hurt?.depth, 'not twice');
  for (const second of [NOTE('neutral', {}), NOTE('concern', { C: 2, O: 2 }), NOTE('neutral', { D: -3 }), 'no note']) { const r = await turn('neutral', second); t.after(r.dispose); assert.deepEqual(r.now, r.before, second); }
});

test('too late, stopped, somebody else in the room, or the small model not asked: nothing', async t => {
  for (const over of [{ newer: true }, { current: false }, { visitor: true }, { wait: false }]) { const r = await turn('neutral', SNAPPED, over); t.after(r.dispose); assert.deepEqual(r.now, r.before, JSON.stringify(over)); }
});

test('it comes seconds late: whatever the user did to make up in between has the last word, and she does not turn upset after it', async t => {
  const spoken: Meanwhile = (mood, clock) => { clock.now += 1_000; mood.event({ type: 'chat', id: 'spoken', reason: '收到用户语音' }, 'c1'); };
  const snack: Meanwhile = (mood, clock) => { clock.now += 1_000; mood.event({ type: 'food', id: 'snack' }, 'c1'); };
  for (const [name, over] of Object.entries({ 'a pat while she still answers': { during: pat }, 'a pat after her reply': { since: pat }, 'a snack': { since: snack }, 'a spoken line, which the judge is not told of': { since: spoken } })) {
    const r = await turn('neutral', SNAPPED, over); t.after(r.dispose); assert.equal(r.now.hurt, undefined, name); assert.notEqual(r.now.primary, 'upset', name);
  }
  const r = await turn('neutral', SNAPPED, { earlier: pat }); t.after(r.dispose); assert.equal(r.now.hurt?.kind, 'cross', 'a pat before the harsh words made nothing up');
});

test('switched off, not a number moves', async t => {
  setHurtFeelings(false);
  const r = await turn('neutral', SNAPPED); t.after(r.dispose); assert.deepEqual(r.now, r.before);
});

test('a letdown that lets nothing down is not one: a curt "wrong file, again" once came back as this', () => {
  assert.equal(missedHurt({ context: 'neutral' }, { context: 'disappointment', delta: { C: 3, E: -2, O: -1 } }), null);
  assert.equal(missedHurt({ context: 'neutral' }, { context: 'disappointment', delta: { D: -1, O: -1 } }), null);
  assert.equal(missedHurt({ context: 'neutral' }, { context: 'disappointment', delta: { D: -2 } })?.context, 'disappointment');
  assert.equal(missedHurt({ context: 'neutral' }, { context: 'disappointment', delta: { C: 2, O: -2, E: -2 } })?.context, 'disappointment', 'pushed away ("shut up"): it is closeness that falls');
  assert.equal(missedHurt({ context: 'neutral' }, { context: 'offense', delta: { C: 3, N: 2 } })?.context, 'offense', 'snapped at, she need not have looked forward to anything');
});

test('it only takes the share a note of hers has, and only what makes it worse', () => {
  const added = missedHurt({ context: 'neutral', delta: { D: 1 } }, { context: 'disappointment', delta: { D: -4, O: 2, C: 2, N: -1 }, reason: '爽约' });
  assert.deepEqual(Object.keys(added!.delta).sort(), ['C', 'D']); assert.ok(Math.abs(added!.delta.D! + 1.2) < 1e-9); assert.ok(Math.abs(added!.delta.C! - 0.6) < 1e-9);
  assert.equal(missedHurt(null, { context: 'offense', delta: { C: 3 } }), null, 'no note of hers to go by');
});

test('the measuring lines: 60 with a fixed answer, no line twice', () => {
  assert.equal(TEST_LINES.length, 60); assert.equal(TEST_LINES.filter(l => l.answer === 'hurt').length, 24);
  const all = [...TEST_LINES, ...DEV_LINES, ...TEST_HARD_LINES, ...DEV_HARD_LINES, ...TEST_EN_LINES];
  assert.equal(new Set(all.map(l => l.user)).size, all.length); assert.equal(new Set(all.map(l => l.id)).size, all.length);
});
