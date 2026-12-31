/**
 * 2026-12-24 (docs/claude/2026-12-24-speaker-permission.md): where a line of hers plays while the first output of the user's list is still opening. Everything
 * ../audio-output.ts has to know of ./stand-in.ts, in one place: when the stand-in is opened, when a line goes to it, when it is let go of. Without a stand-in
 * (`stand` missing) every answer is "wait for the first one", as before.
 */
import type { AudioOutputLease, AudioOutputTimers } from '../output-parts';
import { WAKE_COLD_AFTER_MS } from '../output-wake/knobs';
import { STAND_IN_GRACE_MS } from './knobs';
import type { StandIn } from './stand-in';

/** The other window reads her and its line plays on its stand-in: it says so over the windows' channel (src/wiring/voice-wiring.ts). */
let otherStandsIn = false;
export function heardStandIn(on: unknown): void { otherStandsIn = on === true; }
/**
 * In a call, asked when a sound over her reading would count as the user talking over her: no, while her line plays on the stand-in. The browser takes the sound of
 * the first output out of the microphone, not this one's, so what it hears is her. The stop key and the buttons work as ever. `turned`: the other reason (I-189 #2).
 */
export const hearsHerself = (audio: { readonly standsIn: boolean } | undefined, turned: () => boolean): boolean => audio?.standsIn === true || otherStandsIn || turned();

export interface PlacePorts {
  readonly stand?: StandIn;
  /** The output ('' = the system default) is known to be slow to open. */
  slow?(id: string): boolean;
  now(): number;
  timers: AudioOutputTimers;
  /** Nothing has sounded on the first output for so long that the browser has closed its stream. */
  resting(): boolean;
  /** The first output runs now, and nothing about it is being waited for. */
  up(): boolean;
  /** Gets the first output running (never builds a second start of it). */
  start(): Promise<unknown>;
  /** A start of the first output goes on. */
  starting(): boolean;
}

export class HerPlace {
  /** The opening asked for this wait; one for each wait. */
  private standing: Promise<unknown> | null = null;
  private askedAt = -Infinity;
  /** When the first output was last proven awake. */
  private awakeAt = -Infinity;
  constructor(private readonly ports: PlacePorts) {}

  /** There is somebody to stand in at all, and nobody was asked in this wait. */
  get free(): boolean { return !!this.ports.stand && !this.standing; }
  /** A line of hers plays on the stand-in now. */
  get away(): boolean { return this.ports.stand?.speaking === true; }
  /** The clock under that line; null when there is none. */
  get clock(): number | null { return this.ports.stand?.clock ?? null; }

  /** The stand-in is opened BEFORE a slow output is asked for: afterwards the browser opens nothing until that one is up. Ends when that is settled. */
  before(output: Promise<string>): Promise<unknown> {
    const stand = this.ports.stand;
    if (!this.standing) this.askedAt = this.ports.now();
    return this.standing ??= stand ? output.then(id => stand.open(id)) : Promise.resolve();
  }
  /** The first output answered: it is awake now. */
  answered(): void { this.awakeAt = this.ports.now(); }
  /** The wait it was opened for is over, unless a start still goes on: a context that is built on a woken output runs at once, and no start of it ever ends. */
  over(): void { if (this.ports.starting()) return; this.standing = null; this.ports.stand?.retire(); }

  /** The output `id` is known to be slow, and quiet for so long that the browser has closed it although the context says 'running': the next sound waits for it. */
  dozes(id: string): boolean { return !!this.ports.stand && this.ports.resting() && this.ports.now() - this.awakeAt > WAKE_COLD_AFTER_MS && this.ports.slow?.(id) === true; }
  slow(id: string): boolean { return this.ports.slow?.(id) === true; }

  /** For a line of hers while the first output is still coming up: a place on the stand-in, when there is one. The start of the first one goes on beside it. */
  async take(): Promise<AudioOutputLease | null> {
    const { stand, up, now, timers } = this.ports, from = now();
    if (!stand || up()) return null;
    const start = this.ports.start().then(() => {}, () => {}); // a wait that may be stood in for asks before() at once, inside this call
    const standing = this.standing;
    if (!standing) return null; // nobody is asked for: the caller waits with this same start (waited for here too, a failing one was waited for twice)
    await Promise.race([start, standing]);
    const grace = this.askedAt + STAND_IN_GRACE_MS - now(); // awake after all (another program holds it): she starts where she belongs
    if (grace > 0) await Promise.race([start, new Promise<void>(resolve => { timers.set(resolve, grace); })]);
    return up() ? null : stand.take(now() - from);
  }
  duck(level: number): void { this.ports.stand?.duck(level); }
  dispose(): void { this.ports.stand?.dispose(); }
}
