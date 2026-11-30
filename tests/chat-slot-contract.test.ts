// I-246 step 2: the chat socket's contract (tests/helpers/chat-slot-contract.ts) for the two implementations this edition has: the
// scripted fake (no process) and the Claude Code block (electron/brain/chat-slot/claude-code/slot.ts) on scripts/lib/fake-claude.mjs.
// An edition's own block is not added here: it declares its worlds in tests/helpers/<edition id>-chat-worlds.ts (end of this file).
import { ClaudeStartGate } from '../electron/brain/claude-start-gate';
import { createClaudeChatSlot } from '../electron/brain/chat-slot/claude-code/slot';
import { chatSlotContract } from './helpers/chat-slot-contract';
import { fakeClaudeChildren, fakeClaudeText } from './helpers/fake-claude-child';
import { scriptedChatWorld } from './helpers/scripted-chat-slot';
import { directChatWorld } from './helpers/direct-chat-block';
import { editionChatWorlds } from './helpers/edition-chat-worlds';

/** Timers that never fire (the process's own turn limit, grace and stall): the contract tests the board's clock, not these. */
const never = { set: () => ({}), clear: () => {} };

chatSlotContract('照剧本的假实现', async () => scriptedChatWorld());

chatSlotContract('Claude 版实现', async () => {
  const children = fakeClaudeChildren();
  const slot = createClaudeChatSlot({ spawn: children.spawn, timers: never, gate: new ClaudeStartGate({ timers: never }), binary: async () => 'claude' });
  return { slot, input: scene => ({ text: fakeClaudeText(scene) }), release: () => children.release(), dispose: async () => {} };
});

// I-246 step 4: an in-process direct block (tests/helpers/direct-chat-block.ts: no child process, a stand-in HTTP endpoint), the
// shape deep's and open's blocks take.
chatSlotContract('进程内的直连假块', async () => directChatWorld());

// I-246 fifth batch: this edition's own block (gem's agy, open's Codex, deep's Harness and direct fallback), from
// tests/helpers/<edition id>-chat-worlds.ts CHAT_SLOT_WORLDS (tests/helpers/edition-chat-worlds.ts). None on the Claude edition.
for (const [name, make] of Object.entries((await editionChatWorlds()).slots)) chatSlotContract(name, make);
