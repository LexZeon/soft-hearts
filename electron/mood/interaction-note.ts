/**
 * I-010 互动余额: one real interaction the mood model just accepted (told once per accepted event). `contact`: the pat, pinch or
 * snack session it belongs to (a pat sends many events; the budget counts the contact once). `answered`: a message that came
 * while her own line was still unanswered (she spoke, nobody had replied yet). `topic`: a chat event's topic ('rps' = a match ended).
 */
export interface MoodInteractionNote { type: 'chat' | 'rua' | 'food'; id: string; at: number; contact: string | null; topic: string | null; answered: boolean }
