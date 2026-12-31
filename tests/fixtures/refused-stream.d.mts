export interface RefusedMessage { text?: string; refused?: boolean; category?: string | null }
export const STOPPED_NOTICE: string;
export const STOPPED_USER_LINE: string;
export const REFUSED_NOTICE: string;
export function refusedTurnEvents(messages: readonly RefusedMessage[], turn?: number): Record<string, unknown>[];
export const REFUSED_TURNS: Record<'ok' | 'half-then-whole' | 'nothing-then-whole' | 'scrap-then-whole' | 'tail-then-whole' | 'half-then-nothing' | 'nothing', RefusedMessage[]>;
