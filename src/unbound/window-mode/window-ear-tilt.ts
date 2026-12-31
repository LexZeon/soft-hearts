/**
 * What is seen of her while she holds still for you in a call (I-250 step 1, 「在听的样子」; docs/claude/2026-12-23-call-overhaul.md). While she
 * speaks to you she already looks at you and leans in (graded listening's 'answering'), so falling silent alone changed nothing on her: now
 * her head tilts a little to one side, "嗯?". Only "嗯": it goes back as she goes on. You really stopped her: it stays while you say the rest,
 * and goes back when your words have reached her.
 *
 * A roll laid over the head and neck by the listening overlay (src/unbound/window-mode/window-stage-listening.ts), so it is the same on
 * every model and her hair follows by its own springs. One minimum-jerk curve (Ease) from wherever it is: never a jump, whatever comes when.
 * Another owner of her body lets it go. No cue ever comes with 「打电话时更会听」 off, and then it adds nothing.
 *
 * Mood (read once as it begins, so a drifting mood never moves her head): O above her baseline more, C above it less, sleepy slower; her
 * nature (the card's own O) more or less at the same mood; hurt and showing it: hardly at all; 自动表现 off: not at all. Writes nothing: what you
 * did is written by 'call-nod' and 'call-cut'.
 */
import { Ease } from '../../../shared/unbound';
import { gain, herMoodNow, hurtShowing, liftOf, sleepyOf, type HerMoodSource } from '../../../shared/mood';
import { CALL_LISTEN_KNOBS, type CallListenKnobs, type EarCue } from '../../../shared/voice';


/** How far her head tilts (rad) and how long that takes (s), by her mood and nature. */
export function earTilt(view: HerMoodSource | null | undefined, knobs: CallListenKnobs['ear'] = CALL_LISTEN_KNOBS.ear): { rad: number; inS: number } {
  if (view?.expressions === false) return { rad: 0, inS: knobs.inS };
  const mood = herMoodNow(view), base = view?.parameters?.baseline?.O, nature = typeof base === 'number' && Number.isFinite(base) ? (base - 50) / 50 : 0;
  const close = gain(liftOf(mood, 'O'), knobs.close, 1 - knobs.close, 1 + knobs.close), tense = gain(-Math.max(0, liftOf(mood, 'C')), knobs.tense, 0, 1);
  return { rad: knobs.headRad * close * tense * gain(nature, knobs.nature, 0.5, 1.5) * (hurtShowing(view as Parameters<typeof hurtShowing>[0]) ? knobs.hurt : 1), inS: knobs.inS * (1 + knobs.sleepy * sleepyOf(mood)) };
}

export class EarTilt {
  private readonly level = new Ease(0);
  private t = 0;
  private state: EarCue = 'go-on';
  private began = false;
  private since = 0;
  private rad = 0;
  private side = 1;
  constructor(private readonly knobs: CallListenKnobs['ear'] = CALL_LISTEN_KNOBS.ear) {}

  /** She is listening to you say it: held, or stopped and you go on. */
  get on(): boolean { return this.state !== 'go-on'; }

  cue(cue: EarCue): void {
    if (cue === 'hold' && this.state !== 'hold') { this.began = true; this.since = this.t; }
    if (cue === 'stopped' && !this.on) return; // nothing was held: she was stopped some other way
    this.state = cue;
  }
  /** Your words reached her, or there were none: after a stop her listening is over. */
  heard(): void { if (this.state === 'stopped') this.state = 'go-on'; }

  /** One frame. `blocked`: another owner has her body. `roll`: her head's own small roll now (she tilts the way she already leans). */
  frame(dt: number, view: HerMoodSource | null | undefined, blocked: boolean, roll = 0): { head: number; neck: number } | null {
    this.t += Number.isFinite(dt) && dt > 0 ? Math.min(dt, 1) : 0;
    const { knobs, level, t } = this;
    if (blocked || (this.on && t - this.since > knobs.capS)) { this.state = 'go-on'; this.began = false; }
    if (this.began) {
      this.began = false;
      if (level.value(t) < 0.02) { this.side = roll < 0 ? -1 : 1; this.rad = earTilt(view, knobs).rad; }
      level.goal(1, earTilt(view, knobs).inS, t);
    }
    if (blocked) level.within(0, knobs.quickS, t); else if (!this.on) level.goal(0, knobs.outS, t);
    const now = level.value(t) * this.rad * this.side;
    return now === 0 ? null : { head: now, neck: now * knobs.neck };
  }
}
