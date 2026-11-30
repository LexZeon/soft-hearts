// I-246 third batch (2026-11-28; open asked for it): the one outlet for "her chat model changed by itself". An edition's chat block that
// goes on with another model when the one it had is not available to the account, reached its usage limit or was asked too often (open:
// Astra, then Sol, then Luna), or goes back to it later, reports it here; the host listens (electron/wiring/brain-wiring.ts: one row
// 'chat-model-switched' in the experience journal, shared/brain/model-switch-journal.ts). The Claude Code block never reports here: its
// own "Opus refused, follow the default" saves the setting and says one line (chat-model-fallback.ts), unchanged.
import { MODEL_SWITCH_WHYS, modelSwitchFrom, type ModelSwitchRow, type ModelSwitchWhy } from '../../shared/brain/model-switch-journal';
import type { BrainJournalInput } from '../../shared/brain/journal-entries';

export { MODEL_SWITCH_WHYS, type ModelSwitchWhy };
export type ModelSwitchReport = Readonly<ModelSwitchRow>;

type Listener = (report: ModelSwitchReport) => void;
const listeners = new Set<Listener>();

/**
 * Her chat model changed by itself: `agent` (the edition file's agent id), `from` and `to` (model names), `why` (a closed word). A
 * report that does not fit (not identifier-shaped, the same model twice, another word) is dropped. A listener never affects the turn.
 */
export function reportChatModelSwitch(agent: string, from: string, to: string, why: ModelSwitchWhy): void {
  const row = modelSwitchFrom({ agent, from, to, why });
  if (!row) return;
  const report: ModelSwitchReport = Object.freeze(row);
  for (const listener of [...listeners]) { try { listener(report); } catch { /* Reporting never affects a turn. */ } }
}

/** A report as the experience journal's row. */
export function modelSwitchRow(report: ModelSwitchReport, characterId: string | null): BrainJournalInput {
  return { type: 'chat-model-switched', characterId, agent: report.agent, from: report.from, to: report.to, why: report.why };
}

/** Listens from now on; returns the way to stop listening. */
export function observeChatModelSwitch(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
