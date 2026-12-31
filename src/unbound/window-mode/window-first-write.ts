/**
 * T-971 (Codex): "played" means her motion layer wrote at least one frame of the action. The cue's receipt used to go back the moment the
 * player accepted the clip; a higher owner that already held her (hand-holding) made the player stop on its first frame, so the receipt
 * said "done" for a motion nobody could have seen. Now the receipt waits for the first frame that really wrote, and an action that ends
 * or is replaced before that goes back once as busy (or failed), the way every other yielded action does. One answer per cue; a cue that
 * is cancelled, late or from another model never answers a second time (the host settles only the first answer, too).
 *
 * c595: the receipt and what she does stay one story. (1) Whatever the action's side effects are (the companion yawn), they start from
 * `onWritten`, at the first written frame: an action that never wrote leaves nothing behind. (2) Every answer other than "played" first
 * stops the action if it is still pending (the 2 s backstop on a clock that is held, a hidden window): busy means she does not do it, now
 * or later, and the reason is read after that, so the pending action is never named as "the previous action".
 */
import { HER_ACTION_DETAILS, type HerActionStatus } from '../../../shared/actions';

const replaced = HER_ACTION_DETAILS.previous;

/** What the player tells: which action it is playing, and the id of the last one that wrote a frame. */
export interface FirstWritePlayer { readonly wroteId: string | null; getState(): { active: boolean; id: string | null }; cancel(options?: { immediate?: boolean }): void }
type Report = (status: HerActionStatus, missing?: string[], detail?: string) => void;
interface Waiting { id: string; player: FirstWritePlayer; report: Report; until: number; why: () => string; onWritten?: () => void }

/** Backstop only: a frame loop that never ticks (a throttled window) must not leave the host waiting for its whole answer time. */
export const FIRST_WRITE_BACKSTOP_MS = 2_000;

export class FirstWriteReceipt {
  private waiting: Waiting | null = null;

  get pending(): boolean { return this.waiting !== null; }
  /** The cue whose first written frame is awaited (null: none). */
  get pendingId(): string | null { return this.waiting?.id ?? null; }

  /** The player took the clip: the receipt now waits for its first written frame (`why`: who holds her, if it ends without one). An older one still waiting is answered as replaced. */
  begin(id: string, player: FirstWritePlayer, report: Report, now: number, why: () => string, onWritten?: () => void): void {
    this.settle(replaced);
    this.waiting = { id, player, report, until: now + FIRST_WRITE_BACKSTOP_MS, why, onWritten };
  }

  /** After the body's frame: played if it wrote; busy (with `why`) if it ended or was replaced without writing. */
  check(now: number): void {
    const waiting = this.waiting;
    if (!waiting) return;
    if (waiting.player.wroteId === waiting.id) { this.played(waiting); return; }
    const state = waiting.player.getState();
    if (state.active && state.id === waiting.id && now <= waiting.until) return;
    this.settle(waiting.why);
  }

  /** The model went away or the window hid before a frame: the one answer goes back now. */
  settle(why: string | (() => string)): void {
    const waiting = this.waiting;
    if (!waiting) return;
    if (waiting.player.wroteId === waiting.id) { this.played(waiting); return; }
    this.waiting = null;
    const state = waiting.player.getState();
    if (state.active && state.id === waiting.id) waiting.player.cancel({ immediate: true }); // answered busy: it must not play later, nor count as "the previous action"
    waiting.report('busy', [], typeof why === 'function' ? why() : why);
  }

  private played(waiting: Waiting): void {
    this.waiting = null;
    waiting.onWritten?.();
    waiting.report('played');
  }
}
