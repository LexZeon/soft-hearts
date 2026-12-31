/**
 * No Claude Code on this computer is known without asking Claude anything: finding the program fails. Then the control window's panel is up
 * from the start, not only after the first thing said (docs/claude/2026-12-30-first-day.md). Every other failure waits for the chat path.
 */
import { classifyClaudeFailure } from '../../shared/brain/claude-failure';
import type { ChatAvailability } from './chat-availability';

/** `launch`: where chat starts from (chat-slot/launch.ts chatLaunch). True: the program was not there and the panel now says so. */
export async function noteMissingProgram(launch: () => Promise<unknown>, availability: Pick<ChatAvailability, 'failure'>): Promise<boolean> {
  try { await launch(); return false; }
  catch (error) {
    if (classifyClaudeFailure(error instanceof Error ? error.message : String(error), Date.now()).kind !== 'not-found') return false;
    availability.failure(error);
    return true;
  }
}
