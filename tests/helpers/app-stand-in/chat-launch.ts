// The chat slot's launcher under the stand-ins (boot.ts maps electron/brain/chat-slot/launch.ts here): whatever an implementation
// registers, it answers the stand-in's name. electron/brain/claude.ts registers with its OWN findClaude, which the stand-in's exports
// cannot reach, so the warm reaction line started the computer's real Claude Code (docs/claude/2026-12-25-trial-repairs-standin.md).
import { provideChatLaunch as provide } from '../../../electron/brain/chat-slot/launch';
export * from '../../../electron/brain/chat-slot/launch';

export function provideChatLaunch(agent: string, _launcher: unknown): void {
  provide(agent, async () => ({ program: 'stand-in-claude.exe', leadingArgs: [] }));
}
