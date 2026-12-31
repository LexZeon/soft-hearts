/**
 * What a call itself does to her mood (docs/claude/2026-12-22-i257-early-think.md, the read/write table). What the user says in a call already
 * counts like typed words (the turn's own chat event, its appraisal, her reactions, the mood judge), and a silence already lets her boredom
 * and longing grow by themselves, so neither is here. These are the four things nothing counted: the call began, they talked for a
 * good while, the user cut her off (or, I-250, hummed along), the user hung up while she could be heard (her short sound too, a silent reply not). Each is one of her small moments
 * (shared/foundation/mood-moments.ts: amounts, cooldown and day count there); a thought she never said is not among them.
 */
import { VOICE_CALL_KNOBS } from '../../../shared/behaviors/voice-call/knobs';

export type CallMoodMoment = 'call-started' | 'call-long' | 'call-cut' | 'call-dropped' | 'call-nod';
/** The call's own record rows this reads (VoiceCallJournalInput). */
type CallRow = { event: string; kind?: string; overHer?: boolean; call?: boolean; reason?: string; seconds?: number; turns?: number };

export function callMoodMoments(row: CallRow, wasSpeaking: boolean, listens = false, knobs = VOICE_CALL_KNOBS.mood): CallMoodMoment[] {
  if (row.event === 'start') return ['call-started'];
  if (row.event === 'interrupt') return row.call === true && row.overHer === true ? ['call-cut'] : [];
  // I-250: a "嗯" over her words is the user with her (with 「打电话时更会听」 on; off, nothing changes).
  if (row.event === 'held') return listens && row.kind === 'filler' && row.call === true && row.overHer === true ? ['call-nod'] : [];
  if (row.event !== 'end') return [];
  return [...((row.seconds ?? 0) >= knobs.longMinutes * 60 && (row.turns ?? 0) >= knobs.longTurns ? ['call-long' as const] : []),
    ...(row.reason === 'user' && wasSpeaking ? ['call-dropped' as const] : [])];
}
