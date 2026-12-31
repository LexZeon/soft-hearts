// no-pet-ok-file: the companion window's existing name in the wiring's needs
/**
 * She reads a long reply and her window is minimized: she reads it to its end; put away in the tray, she stops (handbook/ideas.md I-174 item 9;
 * docs/claude/2026-12-24-read-on-minimized.md). Measured in the real app before the fix: 16 sentences, minimized at the 3rd, and the host gave
 * out one more and then nothing. The real handler (electron/wiring/voice-wiring.ts) and the real question (herHereNow) on real plan and rules.
 * Reads as text: 'electron/wiring/voice-wiring.ts', 'electron/wiring/stage-window-wiring.ts'.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { CompletedReplySpeech } from '../electron/voice/completed-reply-speech';
import { ReplySpeechStyles } from '../electron/mood/speech-emotion';
import { SpeechPlaybackActivity } from '../electron/voice/speech-playback-activity';
import { herHere, minimizedAway, toTray, windowPresenceFacts } from '../shared/foundation/step-away';
import { BUBBLE_FOLLOW_KNOBS } from '../shared/voice/bubble-follow/knobs';
import { WIRING_PRELUDE, wiringFunction, wiringHandler } from './helpers/wiring-source';

const BODY = '第一句。第二句。第三句。第四句。', COMPANION = 7, CONTROLS = 8;
const compiled = ts.transpileModule(WIRING_PRELUDE + '\n'
  + ['withCompletedPrefixProof', 'canBeginSpeechPlaybackActivity', 'replySurface', 'herHereNow', 'herOnScreen', 'heldLineSpeakable'].map(name => wiringFunction(name)).join('\n')
  + '\nreturn { next: (' + wiringHandler('nextReplySpeechSegment') + '), begin: (' + wiringHandler('beginSpeechPlaybackActivity') + ') };',
{ compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;

/** A window as Windows has it (measured, Electron 45): minimized is not visible; hide() leaves it minimized; a show restores it. */
class Win {
  visible = true; minimized = false; destroyed = false; private readonly back: Array<() => void> = [];
  constructor(id: number) { this.webContents = { id, send: () => {} }; }
  readonly webContents: { id: number; send(): void };
  isVisible() { return this.visible; } isMinimized() { return this.minimized; } isDestroyed() { return this.destroyed; }
  on(_event: string, run: () => void) { this.back.push(run); }
  hide() { this.visible = false; }
  minimize() { this.visible = false; this.minimized = true; }
  show() { this.visible = true; this.minimized = false; for (const run of this.back) run(); }
}

function world(owner: number, out?: { here: boolean; canShow: boolean }) {
  const companion = new Win(COMPANION), controls = new Win(CONTROLS), activity = new SpeechPlaybackActivity(), cancelled: string[] = [], styles = new ReplySpeechStyles();
  const plans = new CompletedReplySpeech(undefined, { follow: () => true }); activity.setScope('scope');
  if (owner === CONTROLS) controls.hide(); // the chat page put away: her companion window carries the words
  if (out) companion.hide();
  const surface = { waitForCompletedPrefix: async (_full: string, _end: number, _signal: AbortSignal, _left: number, commit: (text: string) => boolean) => commit(''),
    followingText: () => '', isCompletedPrefixCurrent: () => false, isPresentationCurrent: () => false };
  const env = { completedReplySpeech: plans, speechPlaybackActivity: activity, petReply: surface, pet: companion, controls, windows: () => [companion, controls],
    store: { current: { voice: { enabled: true } } }, speechScope: () => 'scope', replyRhythm: { withGap: <T>(piece: T) => piece }, voiceCall: { breath: () => null },
    unbound: out ? { state: 'unbound', readAloud: { ...surface, isHere: () => out.here, canShow: () => out.canShow } } : null, lastVisionSpeech: null, visionPresentation: null, lastAmbientSpeech: null, journalExtras: { reading: { unread() {} } },
    replySpeechStyles: styles, syncFatigueActivity() {}, suspendAmbientSpeech() {}, noteReadCancel() {}, cancelReplyStyle: (id: string, why: string) => { cancelled.push(String(why)); plans.cancelReply(id); },
    broadcast() {}, herHere, minimizedAway, windowPresenceFacts, BUBBLE_FOLLOW_KNOBS };
  const host = new Function(...Object.keys(env), compiled)(...Object.values(env)) as {
    next(owner: number, id: string, prior?: number): Promise<{ index: number; text: string } | null>; begin(owner: number, id: string): Promise<string | null> };
  const fence = plans.beginCommit(owner, 'reply', 'scope');
  styles.begin(owner, 'reply', 'scope'); styles.complete(owner, 'reply', 'scope', { primary: 'calm', context: 'neutral' }, { instruction: 'calm', emotion: 'calm' });
  plans.append(fence, BODY); plans.record(owner, 'reply', 'scope', BODY, { prefix: true, fence });
  let playing = 0;
  /** One sentence: given out and allowed to sound (both must hold, as in src/voice/VoiceOutput.ts). */
  const read = async (prior?: number) => { const piece = await host.next(owner, 'reply', prior); return piece && typeof await host.begin(owner, `p${++playing}`) === 'string' ? piece.index : null; };
  return { companion, controls, read, cancelled, plans, dispose: () => activity.dispose() };
}

for (const [who, owner] of [['her companion window', COMPANION], ['the chat page', CONTROLS]] as const) {
  test(`minimized while ${who} reads: every sentence to the end is given out, and nothing is cancelled`, async t => {
    const w = world(owner); t.after(w.dispose);
    assert.equal(await w.read(), 0); w.companion.minimize();
    assert.deepEqual([await w.read(0), await w.read(1), await w.read(2)], [1, 2, 3]);
    assert.equal(await w.read(3), null, 'read to its end'); assert.deepEqual(w.cancelled, []);
  });

  test(`minimized and back while ${who} reads: it goes on where it was, no sentence twice`, async t => {
    const w = world(owner); t.after(w.dispose); const heard = [await w.read()];
    w.companion.minimize(); heard.push(await w.read(0)); w.companion.show(); heard.push(await w.read(1), await w.read(2));
    assert.deepEqual(heard, [0, 1, 2, 3]);
  });

  test(`put away in the tray while ${who} reads, from shown or from minimized: no further sentence`, async t => {
    for (const first of ['shown', 'minimized'] as const) {
      const w = world(owner); t.after(w.dispose);
      assert.equal(await w.read(), 0); if (first === 'minimized') { w.companion.minimize(); assert.equal(await w.read(0), 1); }
      toTray(w.companion);
      assert.equal(await w.read(first === 'minimized' ? 1 : 0), null, first); assert.deepEqual(w.cancelled, ['hidden'], first); assert.equal(w.plans.busy, false, first);
    }
  });
}

test('out in full-screen Unbound: her window only covered reads on; gone, it does not', async t => {
  const covered = world(COMPANION, { here: true, canShow: false }); t.after(covered.dispose);
  assert.deepEqual([await covered.read(), await covered.read(0), await covered.read(1)], [0, 1, 2]);
  const gone = world(COMPANION, { here: false, canShow: false }); t.after(gone.dispose);
  assert.equal(await gone.read(), null); assert.deepEqual(gone.cancelled, ['hidden']);
});
