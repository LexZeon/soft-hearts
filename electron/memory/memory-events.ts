// What memories.jsonl holds, line by line (moved out of memory.ts unchanged, 2026-12-11): the record as the archive keeps it and the journal's
// events. The format is the user's real chat archive: a field may be added as optional, never renamed or removed.
import type { MemoryConfig, MemoryEdit, MemoryMention, MemoryMessage, MemoryMessageStatus, MemorySummary } from '../../shared/memory/memory';
import type { ProactiveOrigin } from '../../shared/foundation/chat';

export interface StoredRecord {
  id: string;
  scopeKey: string;
  conversationId: string;
  title: string;
  tags: string[];
  category: MemorySummary["category"];
  manual: { title: boolean; tags: boolean; category: boolean };
  createdAt: number;
  updatedAt: number;
  lastFinishedAt: number;
  weight: number;
  weightAt: number;
  mentions: MemoryMention[];
  messages: MemoryMessage[];
  sealed: boolean;
  continuationOf?: string;
  origin?: ProactiveOrigin;
  /** I-209 step 4: a stage line (electron/memory/stage-lines.ts). */
  stage?: true;
}
export interface RecallEpisode {
  id: string;
  targets: string[];
  topicTags: string[];
  lastAt: number;
}
export type JournalEvent =
  | { type: "header"; version: 1; config: MemoryConfig; tombstones: string[]; recalls?: [string, RecallEpisode][]; noteIds?: [string, string[]][] }
  | { type: "record"; record: StoredRecord }
  | { type: "begin"; recordId: string; record?: StoredRecord; previousId?: string; user: MemoryMessage; assistant: MemoryMessage; metadata: Required<MemoryEdit> }
  | { type: "delta"; scopeKey: string; turnId: string; delta: string; at: number }
  /** `recordId` (since 2026-12-12): the chat this turn is in, so its lines can still be told apart when the line that began it is lost. */
  | { type: "finish"; scopeKey: string; turnId: string; recordId?: string; status: MemoryMessageStatus; at: number }
  | { type: "seal"; scopeKey: string }
  | { type: "edit"; scopeKey: string; recordId: string; edit: MemoryEdit }
  | { type: "mention"; scopeKey: string; recordId: string; mention: MemoryMention; weight: number }
  | { type: "recall"; scopeKey: string; eventId: string; episode: RecallEpisode; mentions: { recordId: string; mention: MemoryMention; weight: number }[] }
  | { type: "configure"; config: MemoryConfig };
