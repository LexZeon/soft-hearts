// The conversation-scoped chat's internal state (electron/brain/claude-session.ts PersistentClaudeChat): one conversation process and
// its record, and a prepared replacement. Moved out of that file on 2026-11-27 (I-246 step 4) so it stays under its size pin; the
// declarations are unchanged. Not part of the brain's public page.
import type { ChatMessage } from '../../shared/foundation/chat';
import type { CardLanguage } from '../../shared/foundation/character-card';
import type { FirstCharReuse } from '../../shared/brain/journal-entries';
import type { ClaudeChatProcess } from './claude-process';
import type { SessionRestartEntry } from './long-chat/prewarm';
import type { OpeningMemory, RelaxedChat } from './i139-chat';
import type { HeldGlances } from './call-glances';
import type { SessionLogTurn } from './claude-session-log';
export interface Session {
  key: string;
  process: ClaudeChatProcess;
  /** What Claude has been told or produced, in the renderer's terms (a reply as the app showed it, once the host said so). */
  known: ChatMessage[];
  /**
   * Each turn's place in `known`: its user message at `at`, then its reply when `output` (what Claude wrote) is not empty.
   * `shown` is the host's CompanionSessionInput.shown until it has answered; `text` is its answer, the reply in `known`.
   */
  log: SessionLogTurn[];
  turns: number;
  chars: number;
  /** Its last turn ended without a word: a second one in a row and the process is not trusted again. */
  silent?: boolean;
  /** The card's language as the newest turn said it (claude-session-log.ts SessionLog). */
  language?: CardLanguage;
  /** Prewarm: the fixed parts of the latest turn's input, for a replacement's opening (I-139: and its layers, while the switch is on). */
  opening?: { basePersona: string; openingContext: string | null; openingKey?: string; openingNote: string | null; relaxed?: RelaxedChat | null; openingMemory?: OpeningMemory };
  /** I-139: what this process has been told of the once-lines (key → its stable part), and the date line it heard last; a new Session starts empty. */
  told?: Map<string, string>;
  /** Prewarm: a replacement for this session was prepared (or tried): at most once, so at most one hidden request per restart. */
  prepareTried?: boolean;
  /** Prewarm: an installed replacement that has not been written to yet; its prepared opening goes in front of the first turn. */
  preface?: string;
  /** Prewarm: an installed replacement's first turn reports this process kind and reuse reason (ClaudeTimingInfo). */
  fresh?: FirstCharReuse;
  /** I-161 A: the small 「发图片」 frames of a call this process holds (a count and checks, no picture). */
  glances?: HeldGlances;
  /** The relationship tag (CompanionSessionInput.openingKey) whose lines this process heard last; a follow-up under another tag carries them once. */
  relationTag?: string;
  /** I-257: the line the next message carries because this process thought a half sentence that was dropped (claude-session-early.ts). */
  unsaid?: string;
}

/**
 * Prewarm: a replacement for `replaces`, prepared while she was idle: a blank process (`ready`), the opening built from her archive at
 * that moment (`opening`, holding `known`), and the hidden request that cached it (`warm`). Installed by switchTo (idle, after a
 * reply, once warmed) or takePrepared (the next turn, after the old session retired anyway); dropped by close() and anything stale.
 */
export interface Prepared {
  generation: number;
  key: string;
  model: string;
  replaces: Session;
  known: ChatMessage[];
  opening: string;
  ready: Promise<ClaudeChatProcess | null>;
  process: ClaudeChatProcess | null;
  warmer: ClaudeChatProcess | null;
  warm: SessionRestartEntry['warm'];
  dropped: boolean;
  relationTag?: string;
}
