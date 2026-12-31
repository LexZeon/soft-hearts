// T-790 分级倾听 on the shared scenario (./scenario.ts): the per-frame curves of the real implementation (the window stage's
// WindowListening, src/unbound/window-mode/window-listening.ts, which runs the judgement in shared/behaviors/graded-listening/), for
// other versions to replay in the same scene. Nothing here is hand-written: each frame's signal becomes the cue the app's wiring would
// send (src/wiring/listening-wiring.ts), the stage's frame is run, and its rate, eyes and body are read.
//   advance: seconds her hand activity advances this frame (dt × the clock rate the stage hands her action this frame);
//   look: her eyes (the overlay's look); turn: her upper body (her own sway fades by it); lean: the lean (× leanRad radians).
import { GRADED_LISTENING_KNOBS } from '../../../shared/behaviors/graded-listening/knobs';
import type { ListenActivity, ListenCue } from '../../../shared/behaviors/graded-listening/interface';
import { WindowListening } from '../../../src/unbound/window-mode/window-listening';
import { branchAt, cueAt, hz, last, type Signal } from './scenario';

/** How absorbed her activity reads (the stage derives it from what she is doing; ./scenario.ts says only "absorbed"). */
export const ABSORPTION: Readonly<Record<string, ListenActivity>> = {
  // The scenario's absorbed:true, read at the strongest value the stage has (a dance's, 1.0).
  absorbed: { dancing: true, nodding: false, showing: false, herLife: null, acting: false },
  // One of her own actions playing (her small hand activity as the stage would read it today: 0.5).
  acting: { dancing: false, nodding: false, showing: false, herLife: null, acting: true },
  // Idle sway: not absorbed.
  calm: { dancing: false, nodding: false, showing: false, herLife: null, acting: false },
};
export interface CurveFrame { i: number; advance: number; look: number; turn: number; lean: number; level: number; phase: string; rate: number; signal: Signal; blocked: boolean }

/** The cue the wiring sends when the signal changes (an edge), or none. */
function edge(from: Signal, to: Signal): ListenCue | null {
  if (from === to) return null;
  if (to === 'onset') return 'voice-possible'; // a short sound, no recognised words yet: the call's voice activity
  if (to === 'addressed') return 'voice-turn'; // a turn the interrupt judge passed (I-204)
  if (to === 'answer') return 'reply-start';
  if (from === 'answer') return 'reply-done';
  return null;
}

export function claudeCurves(options: { branch?: boolean; absorption?: keyof typeof ABSORPTION } = {}): CurveFrame[] {
  const listening = new WindowListening(true), owner = {} as never, dt = 1 / hz, activity = ABSORPTION[options.absorption ?? 'absorbed'];
  const out: CurveFrame[] = [];
  let previous: Signal = 'idle';
  for (let i = -60; i <= last; i++) {
    const { signal } = cueAt(i), blocked = options.branch === true && i >= branchAt;
    const cue = edge(previous, signal); previous = signal;
    if (cue) listening.cue(cue);
    const frame = listening.frame(i === -60 ? 0 : dt, { activity, answering: signal === 'answer', nowMs: (i + 60) * 1000 / hz, owner, character: 'scenario', blocked });
    if (i < 0) continue;
    out.push({ i, advance: dt * frame.rate, look: frame.eyes, turn: frame.body, lean: frame.body, level: frame.level, phase: frame.phase, rate: frame.rate, signal, blocked });
  }
  return out;
}
export const LEAN_RAD = GRADED_LISTENING_KNOBS.attend.leanRad;
