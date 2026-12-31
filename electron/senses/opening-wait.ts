/**
 * How long "being opened" may last before it is taken back (docs/claude/2026-12-30-slow-speaker.md). Two waits look the same from here, and only
 * the window can tell them apart (src/senses/speaker-wait.ts):
 *   - nobody answers (a page that cannot, a microphone that does not): OPENING_WAIT_MS, as since 2026-12-26 (docs/claude/2026-12-26-night-mic.md);
 *   - the window said the speaker is not awake yet: the browser opens no microphone before it is, so it is waited for, at most SPEAKER_WAIT_MS.
 * Once the speaker is awake the microphone has what is left of the first, or MIC_AFTER_SPEAKER_MS when that is over. Whatever is said, it ends:
 * a page that says so and dies, or says so again and again, moves nothing past SPEAKER_WAIT_MS.
 */

/** A fallback only (the dead page is refused up front): how long "正在打开" may last before it is said not to have opened. */
export const OPENING_WAIT_MS = 45_000;
/** The same limit her own voice has for a sleeping speaker (src/voice/media-wake.ts MEDIA_WAKE_READY_LIMIT_MS): 58 s was measured. */
export const SPEAKER_WAIT_MS = 120_000;
/** What waited behind the speaker opens within a second or two of it. */
export const MIC_AFTER_SPEAKER_MS = 15_000;

/** 'timeout': no answer. 'speaker-asleep': the speaker never woke, so the microphone could not open. */
export type NeverOpened = 'timeout' | 'speaker-asleep';
export const neverOpened = (how: unknown): how is NeverOpened => how === 'timeout' || how === 'speaker-asleep';

export interface OpeningWaitPorts<S> {
  now(): number;
  later(run: () => void, ms: number): () => void;
  /** Its time is up. */
  over(source: S, why: NeverOpened): void;
}
interface Wait { key: string; since: number; asleep: boolean; cancel(): void }

export class OpeningWaits<S extends string> {
  private readonly waits = new Map<S, Wait>();
  constructor(private readonly ports: OpeningWaitPorts<S>) {}
  /** What this source waits for now (null: nothing). Another key is another opening, with its whole time. */
  follow(source: S, key: string | null): void {
    const wait = this.waits.get(source);
    if ((wait?.key ?? null) === key) return;
    wait?.cancel(); this.waits.delete(source);
    if (key === null) return;
    const wanted: Wait = { key, since: this.ports.now(), asleep: false, cancel: () => {} };
    this.waits.set(source, wanted); this.time(source, wanted, OPENING_WAIT_MS);
  }
  /** The window's word about the speaker, for the opening that goes on (none: nothing). */
  speaker(source: S, asleep: boolean): void {
    const wait = this.waits.get(source);
    if (!wait || wait.asleep === asleep) return;
    wait.asleep = asleep;
    const gone = this.ports.now() - wait.since, most = SPEAKER_WAIT_MS - gone;
    wait.cancel(); this.time(source, wait, asleep ? most : Math.min(most, Math.max(OPENING_WAIT_MS - gone, MIC_AFTER_SPEAKER_MS)));
  }
  private time(source: S, wait: Wait, left: number): void {
    wait.cancel = this.ports.later(() => { this.waits.delete(source); this.ports.over(source, wait.asleep ? 'speaker-asleep' : 'timeout'); }, Math.max(0, left));
  }
}
