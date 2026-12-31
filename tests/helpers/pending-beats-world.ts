/**
 * A full-screen reply's beats on the real path, frame by frame with a clock the test owns (docs/claude/2026-12-15-codex-t1066-pending-beats.md):
 * the voice host's event → the bubble mapping (electron/unbound/voice-bubble.ts) → the host's bubble hold (electron/unbound/bubble-hold.ts) →
 * the page's bubbleLink and SpeechBubbleGate → the full-screen beat player (src/unbound/speech-beat-player.ts) → the showcase performer →
 * the ProceduralGenerator's pose targets. Only the host's window send and the director / her are stand-ins.
 *
 * Every case sends one reply ('a') with a tilt at its first character, at 200 ms. What happens next is the case. Times are in ms and become
 * frames at the frame rate asked for, so 60 and 30 fps run the same story.
 */
import { voiceReplyBubbleEvent } from '../../electron/unbound/voice-bubble';
import { UnboundBubbleHold, type BubbleHoldPlan } from '../../electron/unbound/bubble-hold';
import { bubbleLink } from '../../src/unbound/bubble-link';
import { SpeechBeat, SpeechBubbleGate } from '../../src/unbound/director/speech-beat';
import { unboundSpeechBeats } from '../../src/unbound/speech-beat-player';
import { ProceduralGenerator } from '../../src/unbound/motion/procedural';
import type { PoseTargets } from '../../src/unbound/motion/generator';
import type { UnboundBubble } from '../../shared/unbound/scene';
import type { Director } from '../../src/unbound/director/director';

export const PENDING_BEAT_CASES = [
  'none', // the reply plays out: the reference
  'cancel', // her voice is stopped 83 ms after the tilt was handed over (voice host 'cancelled' → error)
  'error', // the reply's own error at the same moment
  'next', // a new reply's first words at the same moment
  'nextBeat', // a new reply with its own tilt at the same moment
  'late', // stopped long after the tilt started
  'done', // the reply ends normally right after the tilt was handed over
  'interrupt', // the user's send stops it (bubble hold interrupt), its stop event follows: the bubble keeps its text ('done')
  'interruptHeld', // the same while the bubble follows her voice: the hold ends the bubble itself ('done' at once)
  'interruptNext', // the user's send, then the new reply's first words 50 ms later
  'oldError', // a stop of some other, older reply
  'overlap', // a second tilt of the same reply handed over after the first started, then a stop before the second starts
  'boundary', // stopped on the last frame before the tilt starts
  'started', // stopped on the first frame after the tilt started
  'merged', // a call: the user goes on speaking, the reply is superseded for the merged one, which arrives 300 ms later with its own tilt
  'mergedHeld', // the same while the bubble follows her voice
] as const;
export type PendingBeatCase = typeof PENDING_BEAT_CASES[number];

export interface PendingBeatFrame { f: number; ms: number; roll: number | null; targets: string | null; performed: number; active: boolean }

const LENS = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } };
const HOME = { x: 0, z: -0.85 };
/** How long each case runs, in 60 fps frames (~3.4 s; fewer frames at 30 fps, the same time). */
export const FRAMES = 205;

/** The tilt's first frame: the head and neck roll together past 8° (the beat's target is ~10°; nothing else here rolls that far). */
export const tiltStart = (frames: readonly PendingBeatFrame[]): number | null => frames.find(r => Math.abs(r.roll ?? 0) > 8)?.f ?? null;

/** `startFrame`: the tilt's start in 'none' at this frame rate ('boundary' stops just before it, 'started' just after). */
export function runPendingBeats(mode: PendingBeatCase, fps = 60, startFrame: number | null = null): PendingBeatFrame[] {
  const frameOf = (ms: number) => Math.round((ms / 1000) * fps);
  const player = unboundSpeechBeats(new ProceduralGenerator(), { dropWaitingMouth() {} }, null);
  const gate = new SpeechBubbleGate(new SpeechBeat(), b => player.receive(b));
  const director = { currentCue: {}, setCue() {} } as unknown as Director;
  const link = bubbleLink({ director, gate, beats: player, her: { replyMoved() {}, play() { return false; } } as never });
  const follows = mode === 'interruptHeld' || mode === 'mergedHeld';
  const plan: BubbleHoldPlan = { follows: () => follows, segmentEnd: () => null };
  const hold = new UnboundBubbleHold({ emit: b => link({ ...b, type: b.type === 'hold' ? 'delta' : b.type } as UnboundBubble), setTimer: () => null, clearTimer() {}, now: () => 0 });
  hold.connect(plan);
  const voice = (type: string, replyId = 'a', words: string[] = ['tilt'], superseded = false) => {
    const event = voiceReplyBubbleEvent('desk:voice-conversation', { type, replyId, text: '字', complete: type === 'terminal' && !superseded, superseded, speechBeats: { beats: words.map(word => ({ word, at: 0, how: 'once' })) } });
    if (!event) return;
    const { kind: _kind, ...bubble } = event;
    if (event.type === 'beats' || !hold.take(event)) link(bubble as UnboundBubble);
  };
  const at = (ms: number) => frameOf(ms);
  const start = startFrame ?? frameOf(400);
  return Array.from({ length: Math.round(FRAMES * fps / 60) }, (_, f) => {
    if (f === at(200)) {
      voice('beats'); voice('delta');
      if (follows) hold.release('a', 'over'); // her voice reached it: the one character shows (the hold still owns the bubble)
    }
    if (f === at(283)) {
      if (mode === 'cancel') voice('cancelled');
      if (mode === 'error') link({ id: 'a', type: 'error', text: '' });
      if (mode === 'oldError') voice('cancelled', 'old');
      if (mode === 'next') voice('delta', 'b');
      if (mode === 'nextBeat') { voice('beats', 'b'); voice('delta', 'b'); }
      if (mode === 'done') voice('terminal');
      if (mode === 'interrupt' || mode === 'interruptNext' || mode === 'interruptHeld') { hold.interrupt(); voice('cancelled'); }
    }
    if (mode === 'interruptNext' && f === at(333)) voice('delta', 'b');
    if ((mode === 'merged' || mode === 'mergedHeld') && f === at(283)) voice('terminal', 'a', [], true);
    if ((mode === 'merged' || mode === 'mergedHeld') && f === at(583)) { voice('beats', 'b'); voice('delta', 'b'); if (follows) hold.release('b', 'over'); }
    if (mode === 'late' && f === at(917)) voice('cancelled');
    if (mode === 'boundary' && f === start) voice('cancelled');
    if (mode === 'started' && f === start + 1) voice('cancelled');
    if (mode === 'overlap' && f === at(750)) link({ id: 'a', type: 'beats', text: '', speechBeats: { beats: [{ word: 'tilt', at: 1, how: 'once' }] } } as UnboundBubble);
    if (mode === 'overlap' && f === at(767)) voice('delta');
    if (mode === 'overlap' && f === at(833)) voice('cancelled');
    let targets: PoseTargets | null = null;
    gate.poll();
    player.frame(1 / fps, LENS, HOME, { sense: { root: { ...HOME, heading: 0 } } as never, setPoseTargets(t: PoseTargets) { targets = t; } }, true);
    const t = targets as PoseTargets | null;
    return { f, ms: (f * 1000) / fps, roll: t ? ((t.head.roll + t.neck.roll) * 180) / Math.PI : null, targets: t ? JSON.stringify(t) : null, performed: player.played.length, active: player.active };
  });
}
