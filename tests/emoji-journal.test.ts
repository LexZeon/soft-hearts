// 体验记录's row about every standalone emoji (shared/stage/emoji-journal.ts; docs/claude/2026-12-01-emoji-not-shown.md): one row each, the reason
// in closed words, what the preview says about it. The surface itself: tests/single-emoji-window.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_EMOJI_SETTINGS, EMOJI_MISSES, type EmojiMiss } from '../shared/stage/single-emoji';
import { emojiRowFrom, type EmojiRow } from '../shared/stage/emoji-journal';
import { buildJournalEntry, describeJournalEntry } from '../shared/memory/journal';
import { setUiLanguage, uiText } from '../src/foundation/ui-language';
import { SingleEmojiCues, EMOJI_SHOW_MS, EMOJI_WAIT_MS, type SingleEmojiCue } from '../electron/stage/single-emoji-cues';
import { SingleEmojiOut } from '../electron/stage/single-emoji-out';
import { SpeakOnlyJudge } from '../electron/brain/speak-only/judge-host';
import { applyTailExtras } from '../electron/brain/speak-only/tail-extras';

function cuesWith(options: { show?: (cue: SingleEmojiCue) => boolean | EmojiMiss; available?: () => boolean; enabled?: boolean; why?: () => EmojiMiss; where?: () => EmojiRow['where'] } = {}) {
  const rows: EmojiRow[] = [], sent: SingleEmojiCue[] = [], clock = { now: 100_000 }, scope = { now: 'scope' };
  const cues = new SingleEmojiCues({ context: () => scope.now, settings: () => ({ ...structuredClone(DEFAULT_EMOJI_SETTINGS), enabled: options.enabled ?? true, playfulOnly: false }), available: options.available ?? (() => true),
    show: cue => { sent.push(cue); return options.show?.(cue) ?? true; }, hide: () => {}, why: options.why, where: options.where, report: row => { rows.push(row); } }, () => clock.now);
  return { cues, rows, sent, clock, scope };
}
const last = (rows: EmojiRow[]) => { const row = rows.at(-1); return row ? [row.by, row.outcome, row.why, row.way, row.ms] : null; };

test('every one she wants has exactly one row: shown with how and how long, or not shown and why', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { cues, rows, sent, clock, scope } = cuesWith({ why: () => 'paint', where: () => 'small' });
  assert.equal(cues.offer('reply-1', 'heart', 'scope'), true); assert.equal(rows.length, 0, 'nothing is known yet');
  clock.now += 180; cues.answered(sent[0].id, true, { way: 'opened' });
  assert.deepEqual(rows, [{ emoji: 'heart', by: 'reply', where: 'small', outcome: 'shown', why: null, way: 'opened', ms: 180 }]);
  cues.answered(sent[0].id, true); cues.clear(); assert.equal(rows.length, 1, 'taken away later: nothing more to say');
  cues.offer('reply-2', 'heart', 'scope'); assert.deepEqual(last(rows), ['reply', 'missed', 'quiet', null, null]);
  cues.offer('reply-2', 'heart', 'scope'); assert.equal(rows.length, 2, 'the same event again');
  clock.now += 60_000;
  cues.offer('reply-3', 'heart', 'scope'); clock.now += EMOJI_WAIT_MS; t.mock.timers.tick(EMOJI_WAIT_MS);
  assert.deepEqual(last(rows), ['reply', 'missed', 'paint', null, EMOJI_WAIT_MS], 'given up: how far it came');
  assert.equal(cues.offer('reply-4', 'heart', 'scope'), true, 'one that never came holds nothing back');
  cues.invalidate(); assert.deepEqual(last(rows), ['reply', 'missed', 'taken-back', null, 0]);
  cues.offer('reply-5', 'heart', 'scope'); cues.invalidate('hidden'); assert.equal(rows.at(-1)!.why, 'hidden');
  cues.offer('reply-6', 'heart', 'scope'); cues.answered('single-emoji-99', false, { why: 'page' }); cues.answered(sent.at(-1)!.id, false, { why: 'page' }); assert.equal(rows.at(-1)!.why, 'page');
  scope.now = 'other'; cues.offer('reply-7', 'heart', 'scope'); assert.equal(rows.at(-1)!.why, 'context');
  cues.dropped('laugh'); assert.deepEqual([rows.at(-1)!.emoji, rows.at(-1)!.why], ['laugh', 'late']);
  assert.equal(rows.length, 8);
  cues.dispose();
  for (const [options, why] of [[{ enabled: false }, 'off'], [{ available: () => false }, 'hidden'], [{ show: () => 'no-place' as const }, 'no-place'], [{ show: () => false }, 'missed'], [{ show: () => { throw new Error('native'); } }, 'window']] as const) {
    const one = cuesWith(options); assert.equal(one.cues.offer('reply-1', 'heart', 'scope'), false); assert.deepEqual(one.rows.map(row => row.why), [why]); one.cues.dispose();
  }
});

test('its time starts when it is on screen, not when it was wanted; the quiet time too', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { cues, rows, sent, clock } = cuesWith();
  let hidden = 0; (cues as unknown as { ports: { hide(): void } }).ports.hide = () => { hidden++; };
  cues.offer('reply-1', 'heart', 'scope'); clock.now += 2_000; t.mock.timers.tick(2_000);
  cues.answered(sent[0].id, true); const before = hidden;
  t.mock.timers.tick(EMOJI_SHOW_MS - 1); assert.equal(hidden, before, 'all of it'); t.mock.timers.tick(1); assert.equal(hidden, before + 1);
  assert.deepEqual(rows.map(row => [row.outcome, row.ms]), [['shown', 2_000]]);
  cues.dispose();
});

test('the preview answers with the reason', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { cues, rows, sent } = cuesWith({ why: () => 'page' });
  const late = cues.preview('heart', 'scope'); t.mock.timers.tick(EMOJI_WAIT_MS); assert.equal(await late, 'page');
  const told = cues.preview('heart', 'scope'); cues.answered(sent.at(-1)!.id, false, { why: 'no-place' }); assert.equal(await told, 'no-place');
  const good = cues.preview('heart', 'scope'); cues.answered(sent.at(-1)!.id, true, { way: 'ready' }); assert.equal(await good, 'shown');
  assert.deepEqual(rows.map(row => [row.by, row.why]), [['preview', 'page'], ['preview', 'no-place'], ['preview', null]]);
  const at = cuesWith({ show: cue => { at.cues.answered(cue.id, true); return true; } });
  assert.equal(await at.cues.preview('heart', 'scope'), 'shown', 'a surface that answers at once');
  const none = cuesWith({ show: cue => { none.cues.answered(cue.id, false, { why: 'no-place' }); return true; } });
  assert.notEqual(await none.cues.preview('heart', 'scope'), 'shown'); assert.deepEqual(none.rows.map(row => row.why), ['no-place'], 'one row');
  cues.dispose(); at.cues.dispose(); none.cues.dispose();
});

test('full screen: a picture that is slow is not waited for; she went home meanwhile, or her page took nothing: said so', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let out = true, takes = true; const sent: { png: string | null; ms: number }[] = [], lost: [string, string][] = [];
  const surface = new SingleEmojiOut({ out: () => out, show: value => { sent.push(value); return takes; }, clear: () => {} }, () => new Promise(() => {}), () => 1_000, (id, why) => { lost.push([id, why]); });
  const cue = (id: string): SingleEmojiCue => ({ id, catalogId: 'heart', context: 'scope', expiresAt: 1_900, replyId: null });
  const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  surface.show(cue('a')); t.mock.timers.tick(400); await settle();
  assert.deepEqual(sent.map(value => [value.png, value.ms]), [[null, EMOJI_SHOW_MS]], 'the glyph, for all of its time');
  takes = false; surface.show(cue('b')); t.mock.timers.tick(400); await settle(); assert.deepEqual(lost, [['b', 'hidden']]);
  takes = true; surface.show(cue('c')); out = false; t.mock.timers.tick(400); await settle(); assert.deepEqual(lost.at(-1), ['c', 'hidden']);
});

test('she picked one and its moment was over before it was sent: said so, once', async () => {
  const run = async (turn: { delivered?: boolean; current?: boolean; token?: string; playful?: string | null }) => {
    const chosen: string[] = [], dropped: string[] = [];
    const judge = new SpeakOnlyJudge({ ask: async () => '', playful: turn.playful === undefined ? null : (async () => turn.playful!),
      emoji: { offered: () => [{ id: 'heart', label: '爱心' }], manner: () => ({ density: 'often', playfulOnly: turn.playful !== undefined }), chosen: (_id, emoji) => { chosen.push(emoji); }, dropped: emoji => { dropped.push(emoji); } } });
    applyTailExtras({ id: 'r1', own: true, characterId: 'c', expressionToken: 'token', delivered: turn.delivered ?? true, appraisal: { context: 'neutral', delta: {} } as never,
      tail: { chatAction: () => null, emojiChoice: () => 'heart', userState: () => null }, user: 'u', reply: 'r', current: () => turn.current ?? true },
    { mood: { get: () => ({ token: turn.token ?? 'token' }) } as never, chatActions: null, emoji: judge, note: null });
    await new Promise(resolve => setTimeout(resolve, 5));
    judge.dispose();
    return [chosen, dropped];
  };
  assert.deepEqual(await run({}), [['heart'], []]);
  assert.deepEqual(await run({ delivered: false }), [[], ['heart']]);
  assert.deepEqual(await run({ token: 'another' }), [[], ['heart']]);
  assert.deepEqual(await run({ playful: 'yes' }), [['heart'], []]);
  assert.deepEqual(await run({ playful: 'yes', current: false }), [[], ['heart']], 'haiku said yes, but a newer message is there');
  assert.deepEqual(await run({ playful: 'no', current: false }), [[], []], 'not wanted: the mood book says no');
});

test('the row is closed: catalogue ids, closed words, a number; the panel has plain words in both languages for every reason', () => {
  const good = { emoji: 'heart', by: 'reply', where: 'small', outcome: 'missed', why: 'paint', way: null, ms: 2_600 };
  assert.deepEqual(emojiRowFrom({ ...good, text: 'what she said' }), good);
  assert.deepEqual(emojiRowFrom({ ...good, outcome: 'shown', why: 'paint', way: 'rebuilt', ms: 12.4 }), { ...good, outcome: 'shown', why: null, way: 'rebuilt', ms: 12 });
  for (const bad of [{ emoji: 'file:///x' }, { by: 'x' }, { where: 'x' }, { outcome: 'x' }, { why: 'what she said' }, { why: null }]) assert.equal(emojiRowFrom({ ...good, ...bad }), null, JSON.stringify(bad));
  assert.equal(emojiRowFrom({ ...good, ms: -1 })!.ms, null);
  const say = (row: object) => describeJournalEntry(buildJournalEntry({ type: 'emoji', characterId: 'gene', ...row } as never, 1_700_000_000_000)!, uiText);
  assert.match(say(good), /她想发的表情没有显示：爱心（小窗，表情没有及时画出来，2600 毫秒）/);
  assert.match(say({ ...good, by: 'preview', outcome: 'shown', why: null, way: 'opened', ms: 293 }), /你预览的表情显示了：爱心（小窗，先打开小窗才画出来，293 毫秒）/);
  assert.match(say({ ...good, where: 'full', outcome: 'shown', why: null, ms: null }), /她发的表情显示了：爱心（全屏）/);
  setUiLanguage('en');
  try { for (const why of EMOJI_MISSES) for (const by of ['reply', 'preview']) assert.ok(!/[一-鿿]/u.test(say({ ...good, why, by })), say({ ...good, why, by })); }
  finally { setUiLanguage('zh-CN'); }
});
