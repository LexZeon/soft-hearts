// I-246 shared tests: the edition's own blocks for booting electron/main.ts under node. On the Claude edition both lists are empty (her chat
// and the small calls run on the Claude stand-in, claude.ts). On an edition that plugs its own agent, this stands in for its block: a
// conversation that says 「好哒」 at once with a clean start report and records the call like the Claude stand-in does, so no agent process
// ever starts and the same checks read the same report.
import { EDITION } from '../../../shared/foundation/edition.mjs';
import type { ChatLine, ChatSlot } from '../../../electron/brain/chat-slot/contract';
import type { SmallCallBlock } from '../../../electron/brain/small-call/contract';
import type { AgentProgramEntry } from '../../../electron/brain/agent-program';
import { standInClaudeCalls } from './claude';

function standInBlock(agent: string): ChatSlot {
  return Object.freeze({
    agent, firstResponseMs: 30_000,
    help: Object.freeze({ setup: 'https://example.invalid/setup', networkConfig: 'https://example.invalid/network' }),
    words: Object.freeze({ toolsAtStart: 'tools', noStartReport: 'no report', toolWanted: 'tool', noAnswer: 'no answer', empty: 'empty' }),
    open: async (): Promise<ChatLine> => {
      let alive = true;
      return {
        get alive() { return alive; },
        send(input, sink) {
          standInClaudeCalls.push({ kind: 'chat', writable: false, prompt: input.text });
          sink.report({ tools: [], model: 'stand-in' });
          sink.answered();
          sink.delta('好哒。');
          sink.end({ ok: true, output: '好哒。', stopped: false });
        },
        stopTurn: () => false,
        close: () => { alive = false; },
      };
    },
  });
}

const chatAgent = EDITION.slots.chat, smallAgent = EDITION.slots.smallCalls;
export const EDITION_CHAT_BLOCKS: readonly ChatSlot[] = Object.freeze(chatAgent === 'claude-code' ? [] : [standInBlock(chatAgent)]);
export const EDITION_SMALL_CALL_BLOCKS: readonly SmallCallBlock[] = Object.freeze(smallAgent === 'claude-code' ? []
  : [{ agent: smallAgent, pictures: false, keepsWarm: false, slot: standInBlock(smallAgent) }]);
// The program-finding table: empty here, as on the Claude edition (no agent program is looked for under the stand-ins).
export const EDITION_AGENT_PROGRAMS: readonly AgentProgramEntry[] = Object.freeze([]);
