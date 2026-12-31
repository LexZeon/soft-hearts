/** What the two voice pages say about the bound voice (T-1836 group 7 step 5, T-1839): `id` is the bound voice; `pending` is present while a voice write is owed
 *  and the bound voice only takes over once it lands, with `nowId` what plays until then (her card's own Drama 3 id, or null when no Drama 3 voice plays).
 *  Made by shared/voice/bound-voice-in-use.ts `boundVoiceReading`.
 *  `budget`: the bound voice is the one wanted, but this month's Drama 3 limit is used up, so her instrument voice reads (c609 3.1).
 *  Both can hold (T-1911): the limit is used up and a write is owed; the note then says the card's own voice plays first once the limit is back.
 *  `nextDiffers` (Codex T-1938/T-1940): a reading is under way and the next reading will use the other side of the limit than this one (the limit was raised or used
 *  up in the middle of it). `budget` then describes THIS reading; the next one is the opposite. Absent when both agree, which is the usual case.
 *  `thisOther` (DeepSeek c612 3): the reading under way is on another voice than Drama 3 that the limit did NOT choose (her card's system voice, the instrument voice her card names, Bailian), so the note names it and never blames the limit;
 *  the next reading then uses the bound voice (or `nextBudget`: her instrument voice, when the limit is used up by then). `budget` is absent in that case.
 *  `thisId` (DeepSeek c611 3): the reading under way started in this other Drama 3 voice (the binding changed in the middle of it); `nextBudget`: the next reading then uses her instrument voice. */
export interface BoundVoiceReading { id: string; pending?: { nowId: string | null }; budget?: true; nextDiffers?: true; thisId?: string; thisOther?: 'system' | 'instrument' | 'bailian'; nextBudget?: true }
