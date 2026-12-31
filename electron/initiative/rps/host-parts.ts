// The shapes of what RpsHost (host.ts) has under way between a chat turn, a match and her lines.
import type { RpsFirstThrow, RpsHand } from '../../../shared/initiative/rps';
import type { RpsAnswer } from '../../../shared/initiative/rps-personality';
import type { RpsMoment } from '../../../shared/initiative/rps-voice';
import type { RpsLine } from './voice';

export interface Invite { id: string; characterId: string; at: number }
/** `first`: her round-one throw, decided when she agreed (before the user's input) and told to her; the match seals it as its first hand. */
export interface Pending { requestId: string; characterId: string; answer: RpsAnswer; first?: RpsFirstThrow }
/**
 * I-023: a message the local words did not recognise, waiting for its reply to finish, then for haiku's verdict. `invited`:
 * her invitation was open when it came (she asked first, so a yes from haiku is an accept).
 */
export interface Routed { requestId: string; invited: boolean; characterId: string | null }
/** The accepted request's start, owned by its timer: any newer message, a cancel or disposal revokes it. */
export interface Starting { characterId: string; until: number; talkUntil: number; handle: unknown; first?: RpsFirstThrow }
/** Her line for the round in play, asked as soon as both hands were in (host only until the reveal). */
export interface Prepared { matchId: string; round: number; moment: RpsMoment; line: RpsLine | null }
/** The moment on show waits for its line (until `until`, then it is dropped). */
export interface Waiting { line: RpsLine; key: string; until: number }
/** Her line on show: the window reads it, then answers `said` (or `skipped` when it could not show it). */
export interface Saying { id: string; text: string; key: string; tease: RpsHand | null; teaseUntil: number }
/** A line handed to the window and not answered yet: counted as said only when the window says it showed it. */
export interface Sent { line: RpsLine; matchId: string | null; round: number }
