/**
 * What the call tells her window of her ear (I-250 step 1): she holds still; she goes on; she was stopped and you are still speaking.
 * Alone in its file with no imports: shared/voice names it, and shared/voice must not pull her mood in (that closed a cycle of requires).
 */
export type EarCue = 'hold' | 'go-on' | 'stopped';
export const isEarCue = (value: unknown): value is EarCue => value === 'hold' || value === 'go-on' || value === 'stopped';
