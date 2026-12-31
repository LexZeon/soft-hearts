// Renderer wiring: the rows of local controls (stop reading and the like) and their clearing, moved out of ./chat-wiring.ts
// unchanged (2026-12-27, size limit). Nothing here runs on import.
import type { ChatMessage } from '../../shared/contracts';
import { type CompanionCommandChoices } from '../settings/CompanionCommandChoices';
import { isPet } from './shell-wiring'; // no-pet-ok: the existing companion-window flag
import { sendGuard } from './chat-wiring';

export const commandMessageRows = new Map<string, { root: HTMLElement; choices: CompanionCommandChoices | null }>();
export const readoutControlTurns = new Map<string, { user: ChatMessage; text: string; output: HTMLElement; finished: boolean }>();
export function clearCommandMessageRows(cancel = true): void {
  for (const [id, row] of commandMessageRows) {
    row.choices?.dispose();
    if (isPet) row.root.remove(); // no-pet-ok: the existing companion-window flag
    if (cancel) void window.desktop.cancel(id).catch(() => {});
  }
  commandMessageRows.clear();
  readoutControlTurns.clear(); sendGuard.release();
}
