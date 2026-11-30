// soft hearts gem (I-246 step 5): the Antigravity block's fixed values on the chat socket. Plain values, no process code.
// Antigravity specific (handbook/brain-interface.md): agy's names, pages and sentences live in this folder only.
import type { ChatSlotHelp, ChatSlotWords } from '../contract';
import { AGY_CHAT_KNOBS } from './knobs';

/** The edition file's agent id this block serves (shared/foundation/edition.json `agents`). */
export const AGY_AGENT = 'antigravity';

/** Wait at most this long for the first answer of a turn (the board adds its grace second). */
export const AGY_FIRST_RESPONSE_MS = AGY_CHAT_KNOBS.firstResponseMs;

/** Google's own Antigravity pages the "needs attention" panel may open (install and sign-in; the network). https only. */
export const AGY_HELP: ChatSlotHelp = Object.freeze({
  setup: 'https://antigravity.google/docs',
  networkConfig: 'https://antigravity.google/docs',
});

/** The board's sentences when it stops a turn of this block (developer mode only; she says her own line). */
export const AGY_BOARD_WORDS: ChatSlotWords = Object.freeze({
  toolsAtStart: 'Antigravity 命令行（agy）这次启动的不是只说话的聊天角色（可能没认出自定义 agent，或权限模式会自动放行工具），为了安全没有用它。',
  noStartReport: 'Antigravity 命令行（agy）没有报告就绪状态，为了安全没有放出它的字。',
  toolWanted: 'Antigravity 命令行（agy）想用工具，聊天停下了这一轮。',
  noAnswer: 'Antigravity 命令行（agy）一直没有回应，可能是网络断了，已停止。',
  empty: 'Antigravity 命令行（agy）这一轮没有回复文字。',
});
