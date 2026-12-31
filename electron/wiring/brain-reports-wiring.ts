// The brain's own reports about one turn or one chat, written into the experience journal: closed words only, never one of the talk's.
// Moved out of brain-wiring.ts (size, 2026-12-23); called once from wireBrain.
import { observeRefusedTurns } from '../brain';
import { agentHistoryRow, observeAgentHistory } from '../brain/agent-history';
import { modelSwitchRow, observeChatModelSwitch } from '../brain/model-switch';
import type { JournalInput } from '../../shared/memory';

/** `record` is asked for at each row: when wireBrain runs, the journal does not exist yet. */
export function journalBrainReports(record: (input: JournalInput) => void, characterId: () => string | null): void {
  observeAgentHistory(report => record(agentHistoryRow(report, characterId()))); // I-246 11-28: her chat may be left in the user's agent's history
  observeChatModelSwitch(report => record(modelSwitchRow(report, characterId()))); // I-246 third batch: an edition's block changed her chat model by itself (never on the Claude edition)
  observeRefusedTurns(turn => record({ type: 'reply-refused', characterId: characterId(), ...turn })); // 2026-12-23: Claude stopped a reply itself (docs/claude/2026-12-23-refusal.md)
}
