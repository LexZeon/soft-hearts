/**
 * 2026-11-26 (docs/claude/2026-11-26-preview-does-not-act.md): there is one her for the user. The control window's preview is a look: what the
 * host asks her to do (her action cue, her chat gesture) plays only where she is, and the picture equals her answer. Also the journal's closed
 * word for why the stage said busy.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { HER_ACTION_CUE_MS, HER_ACTION_DETAILS, type HerActionCue, type HerActionOutcome } from '../shared/actions/her-actions';
import { WindowMotions, type WindowMotionEnv } from '../src/unbound/window-mode/window-motions';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import type { WindowStageHost } from '../src/unbound/window-mode/host-ports';
import { faceView } from './helpers/window-face-fixture';
import { GESTURE_BUSY_WHYS, GESTURE_BUSY_WHY_WORDS, gestureBusyWhyOf } from '../shared/brain/gesture-busy';
import { buildJournalEntry, describeJournalEntry, type JournalEntry } from '../shared/memory/journal';
import { herGestureInput } from '../electron/memory/journal/extras';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { windowPreviewStageHost } from '../src/unbound/window-mode/preview-port';

const env = (): WindowMotionEnv => ({ shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
  hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false, thinking: false,
  view: faceView(), blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false });
interface Window { motions: WindowMotions; reports: HerActionOutcome[]; resolved: string[] }
function windowOf(hostCues: boolean): Window {
  const reports: HerActionOutcome[] = [], resolved: string[] = [];
  const host: WindowStageHost = { isBehaviorModelSupported: async () => true, resolveChatGesture: async id => { resolved.push(id); throw Error('none'); },
    resolveHerAction: async id => { resolved.push(id); throw Error('none'); }, reportHerAction: async outcome => { reports.push(outcome); },
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null }) as never, resolveBehaviorBody: async () => { throw Error('none'); },
    resolveBehaviorMotion: async () => { throw Error('none'); }, resolveHerLifeMotion: async () => { throw Error('none'); } };
  const motions = new WindowMotions(host, env);
  motions.hostCues = hostCues;
  return { motions, reports, resolved };
}
const cueOf = (id: string): HerActionCue => { const at = Date.now(); return { id, action: 'two-hand-heart' as never, at, expiresAt: at + HER_ACTION_CUE_MS }; };

test('the preview ignores her action cue (no report, nothing asked of the host); the window where she is answers', async () => {
  const her = windowOf(true), preview = windowOf(false);
  await Promise.all([her.motions.playHostAction(cueOf('c1')), preview.motions.playHostAction(cueOf('c1'))]);
  assert.equal(her.reports.length, 1, 'where she is: answers');
  assert.deepEqual([preview.reports, preview.resolved], [[], []], 'the preview: silent');
});

test('the picture equals the answer: the desktop says busy, so no window plays; the preview never plays on its own', async () => {
  const desk = windowOf(true), preview = windowOf(false);
  desk.motions.attach(null);
  const busy = { ...env(), showing: true };
  assert.equal(desk.motions.actionBusy('arms', busy), HER_ACTION_DETAILS.preview, 'the desktop is in its shy show');
  await preview.motions.playHostAction(cueOf('c2'));
  assert.deepEqual(preview.resolved, [], 'the preview asked for no motion while the desktop said busy');
});

test('the preview does not play her chat gesture; where she is, setMood still hands it to the player', () => {
  const calls: string[] = [];
  const view = { ...faceView(), gesture: { id: 'g1', at: Date.now(), expiresAt: Date.now() + 5000, strength: 1 } } as never;
  for (const [cues, expected] of [[true, ['g1']], [false, []]] as const) {
    calls.length = 0;
    const w = windowOf(cues);
    w.motions.playChatGesture = async cue => { calls.push(cue.id); };
    w.motions.setMood(view);
    assert.deepEqual(calls, expected, `hostCues ${cues}`);
  }
});

test('the user\'s own try in the preview is not a host cue: the engine\'s own entry still answers with the preview\'s port', async () => {
  const preview = windowOf(false);
  await preview.motions.playHerAction(cueOf('own1')); // her own life's yawn and the preview's tries call this directly
  assert.equal(preview.reports.length, 1);
});

test('the preview\'s narrow port still never reports for the companion', async () => {
  const sent: unknown[] = [];
  const port = windowPreviewStageHost({ isBehaviorModelSupported: async () => true, resolveChatGesture: async () => { throw Error(); }, resolveHerAction: async () => { throw Error(); },
    resolveBehaviorMotion: async () => { throw Error(); }, resolveHerLifeMotion: async () => { throw Error(); }, getRestStand: async () => null });
  await port.reportHerAction({ cueId: 'x', status: 'played', missing: [], detail: '' } as never);
  assert.deepEqual(sent, []);
});

test('busy words: every busy note of the stage has a closed word; a free sentence is "other"; the journal keeps it only for busy', () => {
  for (const key of ['hidden', 'contact', 'adjusting', 'game', 'music', 'manual', 'preview', 'previous', 'speaking', 'eyesClosed', 'blinking', 'reaction', 'manualFace', 'previousFace'] as const)
    assert.notEqual(gestureBusyWhyOf(HER_ACTION_DETAILS[key]), 'other', key);
  assert.equal(gestureBusyWhyOf('something about 聊天 content'), 'other');
  assert.equal(gestureBusyWhyOf(''), 'other');
  assert.equal(gestureBusyWhyOf(HER_ACTION_DETAILS.preview), 'show');
  const busy = buildJournalEntry(herGestureInput('gene', 'wave', 'busy', false, 'show'), 1) as Extract<JournalEntry, { type: 'her-gesture' }>;
  assert.equal(busy.why, 'show');
  const played = buildJournalEntry(herGestureInput('gene', 'wave', 'played', false, 'show'), 1) as Extract<JournalEntry, { type: 'her-gesture' }>;
  assert.equal(played.why, undefined, 'only with busy');
  const bad = buildJournalEntry({ type: 'her-gesture', characterId: 'gene', gesture: 'wave', answer: 'busy', waited: false, why: '正在聊天内容' }, 1) as Extract<JournalEntry, { type: 'her-gesture' }>;
  assert.equal(bad.why, undefined, 'a word outside the list is dropped');
  assert.match(describeJournalEntry(busy, (s: string, ...v: readonly unknown[]) => s.replace(/\{(\d)\}/g, (_, i) => String(v[Number(i)] ?? ''))), /舞台正忙（她正在做一段演出/);
  for (const why of GESTURE_BUSY_WHYS) assert.ok(GESTURE_BUSY_WHY_WORDS[why] && ENGLISH_UI_COPY[GESTURE_BUSY_WHY_WORDS[why]], `${why} has an English line`);
});

test('the caption beside the preview is interface text with an English line', () => {
  assert.ok(ENGLISH_UI_COPY['这里是试看，她本人在桌面上']);
});
