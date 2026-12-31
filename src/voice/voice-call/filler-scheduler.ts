/**
 * I-091 step 2: during a call, once the user has paused after saying something, she makes one very short sound in her own
 * voice ("嗯……", "诶？") while her real reply is on its way. Pure scheduling (no DOM); the player and the host's pick are ports.
 *
 * Rules:
 *  - at most one sound per user turn (a turn ends when her real reply sounds);
 *  - never while her reply is loading or sounding, and the reply's first sound stops a sound still playing (it never talks over
 *    the real reply);
 *  - never the same sound twice in a row (the pick is told the last one);
 *  - the user talking again takes back a sound that is not heard yet, whatever it waits for (its delay, the device), and one that has only just begun
 *    fades out; one half over is left to end, which is less than cutting it. What was taken back was not this turn's sound: the pause that follows
 *    still gets one (docs/claude/2026-12-27-voice-walk.md, 3). Somebody beginning to talk as it is due holds it until that is certain; nothing else delays it.
 */
import type { CallFillerId, CallFillerPick } from '../../../shared/voice/voice-call';

/** A sound this young is taken back. Measured: her "嗯" is silent for 50 ms, full from 75 and falls from 250 to 325; from here on it is as good as said. */
export const TAKE_BACK_MS = 150;
/** Its fade: with it, one taken back late is a short soft "嗯", not a cut. */
export const TAKE_BACK_FADE_MS = 80;
/** How often, and for how long at most, "somebody may be beginning to talk" is asked again (the voice detector is certain after 128 ms). */
const BEGINNING_MS = 40, BEGINNING_MAX_MS = 400;

export interface CallFillerPlayer {
  /** Starts the sound now; null when it could not start (no clip, no device). */
  /** `began`: when the sound really starts (the system voice's own start); absent: at once. */
  play(id: CallFillerId): Promise<{ ended: Promise<void>; began?: Promise<void> } | null>;
  /** `fadeMs`: over how long it goes quiet (absent: at once, without a click). One the system voice has not begun is taken out of its queue. */
  stop(fadeMs?: number): void;
}
export interface CallFillerSchedulerOptions {
  choose(last: CallFillerId | null): Promise<CallFillerPick | null>;
  player: CallFillerPlayer;
  /** Her real reply is loading or sounding now. */
  replyBusy(): boolean;
  /** Somebody may be beginning to talk: heard, and not certain yet (MediaInput). */
  beginning?(): boolean;
  now?(): number;
  timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** A sound started (for the per-turn timing line). */
  started?(id: CallFillerId): void;
}

interface Playing { id: CallFillerId; token: number; /** Since when it is heard (null: not yet). */ at: number | null; fades: boolean; /** The sound before it. */ before: CallFillerId | null }

export class CallFillerScheduler {
  private armed = true;
  private replied = false;
  private token = 0;
  private timer: unknown = null;
  private playing: Playing | null = null;
  private lastId: CallFillerId | null = null;
  constructor(private readonly options: CallFillerSchedulerOptions) {}

  get last(): CallFillerId | null { return this.lastId; }
  get busy(): boolean { return this.playing !== null; }

  /** The user has been quiet for `quietMs` after saying enough (MediaInput, call mode). */
  paused(quietMs: number): void {
    if (!this.armed || this.timer !== null || this.playing || this.replied) return;
    const token = ++this.token;
    this.timer = 'choosing';
    void Promise.resolve().then(() => this.options.choose(this.lastId)).then(pick => {
      if (token !== this.token) return;
      this.timer = null;
      if (!pick) { this.armed = false; return; } // her pick was "no sound" for this turn
      this.timer = this.options.timers.set(() => { this.timer = null; void this.fire(pick.id, token); }, Math.max(0, pick.delayMs - quietMs));
    }, () => { if (token === this.token) this.timer = null; });
  }

  /** The user is talking (again): a sound not heard yet, or only just, is taken back; after her reply this starts a new turn. */
  spoke(): void {
    this.cancelPending();
    const { playing } = this;
    if (playing && (playing.at === null || playing.fades && this.now() - playing.at < TAKE_BACK_MS)) {
      this.playing = null; this.options.player.stop(TAKE_BACK_FADE_MS);
      if (playing.at === null) this.lastId = playing.before;
      this.armed = !this.replied;
    }
    if (this.replied) { this.replied = false; this.armed = true; }
  }

  /** Her reply's first characters arrived: a sound not yet started is dropped; one playing finishes; the turn is answered. */
  answered(): void {
    this.cancelPending();
    this.replied = true; this.armed = false;
  }

  /** Her real reply is about to sound or sounds now: stop the sound, and none until the user's next turn. */
  replySounding(): void {
    this.cancelPending();
    if (this.playing) { this.playing = null; this.options.player.stop(); }
    this.replied = true; this.armed = false;
  }

  /** Another character (or another voice) is there: what was chosen or sounds in the old voice goes; the turn's one sound stays spent if it was. */
  voiceChanged(): void {
    this.cancelPending();
    if (this.playing) { this.playing = null; this.options.player.stop(); }
  }

  /** Hang-up, barge-in or mode change: nothing pending, nothing playing; the next turn starts fresh. */
  reset(): void {
    this.cancelPending();
    if (this.playing) { this.playing = null; this.options.player.stop(); }
    this.replied = false; this.armed = true;
  }

  private cancelPending(): void {
    this.token++;
    if (this.timer !== null && this.timer !== 'choosing') this.options.timers.clear(this.timer);
    this.timer = null;
  }

  private now(): number { return (this.options.now ?? (() => performance.now()))(); }

  private async fire(id: CallFillerId, token: number, waited = 0): Promise<void> {
    if (token !== this.token || !this.armed || this.playing || this.options.replyBusy()) return;
    if (waited < BEGINNING_MAX_MS && this.options.beginning?.()) {
      this.timer = this.options.timers.set(() => { this.timer = null; void this.fire(id, token, waited + BEGINNING_MS); }, BEGINNING_MS);
      return;
    }
    const playing: Playing = this.playing = { id, token, at: null, fades: true, before: this.lastId };
    this.armed = false; this.lastId = id;
    let started: { ended: Promise<void>; began?: Promise<void> } | null = null;
    try { started = await this.options.player.play(id); } catch { started = null; }
    if (this.playing !== playing) { if (started) this.options.player.stop(); return; } // stopped meanwhile
    if (!started || this.options.replyBusy()) { this.playing = null; if (started) this.options.player.stop(); return; }
    if (started.began) { playing.fades = false; void started.began.then(() => { playing.at = this.now(); }, () => {}); } else playing.at = this.now(); // the system voice cannot fade: once begun it ends by itself
    try { this.options.started?.(id); } catch { /* timing only */ }
    void started.ended.finally(() => { if (this.playing === playing) this.playing = null; });
  }
}
