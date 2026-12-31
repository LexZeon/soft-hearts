/**
 * T-790 分级倾听 (on by default since 2026-12-14, the user's choice): the window stage's members for it, between what the stage reads of itself (window-stage-env.ts)
 * and the stage (window-stage.ts), so the stage file only calls two methods in its frame. The judgement and how it reaches her body are in
 * window-listening.ts; the cues come from src/wiring/listening-wiring.ts through the optional `listenCue` (the window stage only, read the
 * way the wiring reads `beginCursorPoll`), and from the stage's own reply-thinking call.
 */
import { WindowStageEnv } from './window-stage-env';
import { WindowListening, listenAnswering, listenBlocked } from './window-listening';
import type { WindowMotionEnv } from './window-motions';
import type { MusicClock } from './window-music';
import type { WindowLifeOverlay } from './window-arbiter';
import type { ListenFrame } from '../../../shared/behaviors/graded-listening/interface';
import { blinkCueOfListen } from '../../../shared/stage';
import { isEarCue } from '../../../shared/voice';
import { EarTilt } from './window-ear-tilt'; // I-250

export abstract class WindowStageListening extends WindowStageEnv {
  /** On unless GRADED_LISTENING_KNOBS.enabled is false (the capture switch below turns it off and on in memory). */
  protected readonly listening = new WindowListening();

  /** I-250 「打电话时更会听」: she fell silent for you, her head tilts a little. Nothing without its cue. */
  protected readonly ear = new EarTilt();
  private earRoll: ReturnType<EarTilt['frame']> = null;
  private lifeRoll = 0;

  /** In a call she holds still for you, goes on, or was stopped and you are still speaking (src/voice/voice-call/call-yield.ts). */
  listenHold(state: unknown): void { if (isEarCue(state)) this.ear.cue(state); }

  /** A cue from the wiring (unknown values are ignored). I-301: your speech in a call paused: her blink rhythm may take the moment. */
  listenCue(cue: unknown): void {
    // I-250: you stopped her answer and are still speaking: that reply ending does not send her back to her own things.
    this.listening.cue(cue === 'cancel' && this.ear.on ? 'reply-done' : cue);
    if (cue === 'voice-turn' || cue === 'voice-held' || cue === 'reply-start' || cue === 'reset') this.ear.heard();
    const blink = blinkCueOfListen(cue); if (blink) this.body?.life.rhythm.cue(blink); }
  /** The prototype's switch, in memory only (the comparison capture turns it on and off; src/wiring/listening-wiring.ts). */
  setListening(on: boolean): void { this.listening.setEnabled(on); }
  /** What listening shows now (the capture's readout and tests; numbers and closed words only). */
  listenReadout(): ListenFrame { return this.listening.frameNow; }

  /** A reply accepted for you waits for its first word: her answer has begun (and what you typed was sent). */
  setReplyThinking(key: string | null): void { super.setReplyThinking(key); if (key) this.listening.cue('reply-start'); }

  /**
   * This frame's listening. Returns her current action's clock rate (exactly 1 when she is not listening): the stage multiplies her own
   * life's delta by it; her figure's mixer gets it here, her idle through the overlay (listenOver).
   */
  protected listenFrame(delta: number, env: WindowMotionEnv): number {
    const body = this.body, music = this.ownLife.music, blocked = listenBlocked(env);
    this.earRoll = this.ear.frame(delta, this.moodView, blocked, this.lifeRoll);
    const dancing = music.moving;
    const frame = this.listening.frame(delta, {
      activity: { dancing, nodding: !dancing && music.beat !== null, showing: this.reactions.showing, herLife: this.moodView?.herLife?.activity ?? null,
        acting: this.motions.clips?.action.active === true },
      // Her voice as the motion gates hold it (env.speaking: a gap under 0.4 s is one utterance), so streamed reading's short gaps never
      // read as her answer ending (her hands would go back and stop again: choose.ts 'after'); her voice still loading is her answer too.
      // env.thinking is the face's thinkingActive, env.preparing its preparing (window-stage-env.ts).
      // I-250: silent for you in the middle of her answer: she stays with you (her eyes, her lean), whether she goes on or was stopped.
      answering: listenAnswering(env) || this.ear.on, nowMs: performance.now(), owner: body?.figure.mesh ?? null,
      character: this.moodView?.characterId ?? null, blocked, clocks: [body?.figure, this.motions.clips] });
    return frame.rate;
  }
  /** This frame's own time for the song in her body, and how far her eyes are with you (music-body: her face is yours from your first key). After listenFrame. */
  protected listenClock(delta: number): MusicClock { const { rate, eyes } = this.listening.frameNow; return { delta, rate, eyes }; }
  /** Her own small things' overlay with the listening laid over it (the same object when she is not listening). */
  protected listenOver(life: WindowLifeOverlay): WindowLifeOverlay {
    const over = this.listening.over(life), ear = this.earRoll;
    this.lifeRoll = over.headRoll;
    return ear ? { ...over, heard: true, headRoll: over.headRoll + ear.head, neckRoll: over.neckRoll + ear.neck } : over;
  }
}
