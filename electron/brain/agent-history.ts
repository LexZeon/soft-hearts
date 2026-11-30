// I-246 (11-28, found on gem): the one outlet for "her chat may still be in the user's own agent's history". An edition's block whose
// agent saves every session in the user's own history (agy does: chat-slot/antigravity/history.ts) deletes what it made; when it cannot
// (a deletion kept failing: 'left'), or cannot tell whether something of hers is there (an id it could not learn, a preview that named
// something else: 'unsure'), it reports here. The host listens (electron/wiring/brain-wiring.ts: one closed-word row in the experience
// journal). Never a title, an id or a word of the chat.
import type { AgentHistoryOutcome, BrainJournalInput } from '../../shared/brain/journal-entries';

export type { AgentHistoryOutcome };

export interface AgentHistoryReport {
  /** The agent id of the block (an edition file's agent id, identifier-shaped). */
  readonly agent: string;
  readonly outcome: AgentHistoryOutcome;
}

type Listener = (report: AgentHistoryReport) => void;
const listeners = new Set<Listener>();

/** A block reports. A listener never affects the chat (its failure is swallowed). */
export function reportAgentHistory(report: AgentHistoryReport): void {
  const frozen = Object.freeze({ agent: report.agent, outcome: report.outcome });
  for (const listener of [...listeners]) { try { listener(frozen); } catch { /* Reporting never affects the chat. */ } }
}

/** A report as the experience journal's row. */
export function agentHistoryRow(report: AgentHistoryReport, characterId: string | null): BrainJournalInput {
  return { type: 'agent-history', characterId, agent: report.agent, outcome: report.outcome };
}

/** Listens from now on; returns the way to stop listening. */
export function observeAgentHistory(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
