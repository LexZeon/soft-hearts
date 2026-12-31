/** I-091: what a call hears of the user's talking, chunk by chunk: voiced → 'voiced'; the first quiet chunk after enough speech → 'pause'; the cut → 'endpoint'. */
import type { TurnEndBy } from '../voice';
import type { CallInputEvent } from './media-input-types';

export class CallPauses {
  private voicedAt = 0;
  private paused = true;
  constructor(private readonly emit: (event: CallInputEvent) => void) {}
  /** Nothing is being said (a call began, or ended). */
  reset(): void { this.paused = true; }
  /** `spokenMs`: of the sentence being collected (null: none), `leastMs`: from then on a pause in it counts. */
  heard(voiced: boolean, spokenMs: number | null, leastMs: number, cut: boolean, at: number, vad: boolean, by?: TurnEndBy, smartTurnOff?: 'guard'): void {
    const emit = (event: CallInputEvent) => { try { this.emit(event); } catch { /* timing and sound only */ } };
    if (voiced) { this.voicedAt = at; this.paused = false; emit({ type: 'voiced', at, vad }); }
    else if (!this.paused && spokenMs !== null && spokenMs >= leastMs) { this.paused = true; emit({ type: 'pause', quietMs: Math.max(0, performance.now() - this.voicedAt) }); }
    if (cut) { this.paused = true; emit({ type: 'endpoint', ...(by ? { by } : {}), ...(smartTurnOff ? { smartTurnOff } : {}) }); }
  }
}
