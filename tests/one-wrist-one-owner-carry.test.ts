/**
 * One wrist, one owner: the reply's id reaches the stage on both paths (Codex T-1738). Before, main knew one request id for the beats in her
 * text and for the action her tail or the judgment picked, but the beats reached the stage with only their words and the action with only its
 * name: the stage could not tell they were one reply. Now the beats carry the reply id to `speechBeat`, the action's cue carries it as `turn`,
 * and an ask without it (the try button, the internal channel, a malformed id) stays an independent one as before.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { HerActionHost } from '../electron/actions/her-action-host';
import { ChatActionHost } from '../electron/brain/chat-actions-host';
import { applyTailExtras } from '../electron/brain/speak-only/tail-extras';
import { speakOnlyJudgment } from '../electron/brain/speak-only/judgment';
import { HER_ACTION_CUE_MS, isHerActionCue, type HerActionCue, type HerActionId } from '../shared/actions/her-actions';
import { SpeechBeatsView } from '../src/brain/speech-beats-view';
import { fakeTimers } from './helpers/test-command-fixtures';

test('the cue carries the reply that picked it; a malformed one is left off; none: as before', async () => {
  const time = fakeTimers(), sent: HerActionCue[] = [];
  // no-pet-ok: petVisible is HerActionHost's existing option name
  const host = new HerActionHost({ send: cue => { sent.push(cue); }, petVisible: () => true,
    library: { resolvePreview: async () => { throw Error('unused'); } }, register: async () => { throw Error('unused'); },
    now: () => 1_000 + time.clock(), createId: (() => { let n = 0; return () => `cue${++n}`; })(), timers: time.timers });
  void host.play('hello-wave', 'reply-7');
  void host.play('hello-wave');
  void host.play('hello-wave', 'not a reply id!');
  void host.play('hello-wave', 'x'.repeat(161));
  assert.deepEqual(sent.map(c => c.turn), ['reply-7', undefined, undefined, undefined]);
  assert.deepEqual(sent.map(c => 'turn' in c), [true, false, false, false], 'no empty key on an independent cue (its shape is as before)');
  for (const cue of sent) assert.equal(isHerActionCue(cue), true);
  assert.equal(isHerActionCue({ id: 'c', action: 'hello-wave', at: 0, expiresAt: HER_ACTION_CUE_MS, turn: 'a b' }), false, 'the window refuses a malformed one');
  assert.equal(isHerActionCue({ id: 'c', action: 'hello-wave', at: 0, expiresAt: HER_ACTION_CUE_MS, turn: 7 }), false);
  assert.equal(isHerActionCue({ id: 'c', action: 'hello-wave', at: 0, expiresAt: HER_ACTION_CUE_MS, reply: 'r' }), false, 'still a closed shape');
  time.advance(HER_ACTION_CUE_MS);
});

test('her pick passes its reply to the cue; the internal channel\'s request passes none', async () => {
  const played: [HerActionId, string | undefined][] = [];
  const host = new ChatActionHost({ modelPath: () => 'C:/models/gene.pmx',
    read: async () => null,
    play: async (action, turn) => { played.push([action, turn]); return { status: 'played', missing: [], detail: '' }; },
    speaking: () => false, developerMode: () => false, log: () => {}, now: () => 0, timers: { set: () => 0, clear: () => {} } });
  host.request('wave', true, 'reply-7');
  host.request('wave');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(played, [['hello-wave', 'reply-7'], ['hello-wave', undefined]]);
});

test('the tail\'s pick names its reply', () => {
  const asked: unknown[][] = [];
  const view = { token: 'token', expressions: true, snapshot: { phase: 'idle', intensity: { expression: 1, posture: 1 } } };
  applyTailExtras({ id: 'reply-9', own: true, characterId: 'c', expressionToken: 'token', delivered: true, appraisal: { context: 'neutral', delta: {} } as never,
    tail: { chatAction: () => 'wave', emojiChoice: () => null, userState: () => null }, user: 'u', reply: 'r', current: () => true },
  { mood: { get: () => view } as never, chatActions: { request: (...args: unknown[]) => { asked.push(args); }, noted: () => {} } as never, emoji: null, note: null });
  assert.deepEqual(asked, [['wave', true, 'reply-9']]);
});

test('the beats in her text reach the stage with their reply', () => {
  let now = 0;
  const performed: [string, unknown, string | undefined][] = [];
  const v = new SpeechBeatsView({ now: () => now, setTimer: () => 0, clearTimer: () => {}, perform: (word, span, replyId) => { performed.push([word, span, replyId]); },
    release: () => {}, pacing: () => 'shown' });
  v.begin('reply-3');
  v.receive({ id: 'reply-3', kind: 'chat', type: 'beats', text: '', speechBeats: { beats: [{ word: 'hand-cheek', at: 0 }] } });
  v.shown('reply-3', '嗯', '嗯。');
  now += 10;
  assert.deepEqual(performed.map(x => [x[0], x[2]]), [['hand-cheek', 'reply-3']]);
});

test('the judgment\'s pick names its reply', async () => {
  const asked: unknown[][] = [];
  const view = { token: 'token', expressions: true, snapshot: { phase: 'idle', intensity: { expression: 1, posture: 1 } } };
  const outcome = { kind: 'judged', ms: 5, judgment: { appraisal: { context: 'neutral', delta: {} }, userState: null, chatAction: 'wave', emoji: null } };
  const judge = { judge: async () => outcome, isLatest: () => true, emojiOffered: () => [], emojiLine: () => {}, sendEmoji: () => {}, herDaySaid: () => {} };
  const nothing = () => {};
  await speakOnlyJudgment({ mood: { event: nothing, requestChatGesture: nothing, cancelChatGesture: nothing, get: () => view, moments: { tailless: nothing } } as never,
    judgeNow: () => judge as never, moodNow: () => '', note: nothing, chatActions: { request: (...args: unknown[]) => { asked.push(args); }, noted: nothing } as never,
    userState: { note: nothing } as never, dayRead: { noteSaid: nothing } as never, relationship: { noteQuality: async () => {} } as never },
  judge as never, { id: 'reply-11', characterId: 'c', conversationId: 'v', userText: 'u', reply: 'r', persona: '', actions: ['wave'], expressionToken: 'token', visitor: false, current: () => true });
  assert.deepEqual(asked, [['wave', true, 'reply-11']]);
});
