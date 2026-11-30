// I-246 step 7 (soft hearts open): the Codex block's fixed values on the chat socket (brain interface 1-1 to 1-6, 6-1, 6-3). Plain
// values, no process code. The edition file holds only names (shared/foundation/edition.json: agent `codex`, its model table); a
// number or an address lives here with the block.
import type { ChatSlotHelp, ChatSlotWords } from '../contract';

/** The edition file's agent id this block serves. */
export const CODEX_AGENT = 'codex';

/**
 * A turn that gets no answer at all within this window ends as offline (the board adds BOARD_DEADLINE_GRACE_MS). Longer than Claude
 * Code's 30 s: the first turn of a run may start the app-server (a 300 MB program) and run the zero-tool check for its model first.
 */
export const CODEX_FIRST_RESPONSE_MS = 45_000;

/**
 * Codex's own pages the "needs attention" panel may open (sign-in with a ChatGPT plan; the configuration file, proxies included). The
 * same two the old open clone used (soft-hearts-open 3eb32d4, chat-availability-host.ts); not opened again for this rebuild.
 */
export const CODEX_HELP: ChatSlotHelp = Object.freeze({
  setup: 'https://help.openai.com/en/articles/11369540-using-codex-with-your-chatgpt-plan',
  networkConfig: 'https://learn.chatgpt.com/docs/config-file/config-basic',
});

/** The board's sentences when it stops a Codex turn (developer mode only; she says her own line). */
export const CODEX_BOARD_WORDS: ChatSlotWords = Object.freeze({
  toolsAtStart: 'Codex 没能关闭全部工具，已停止。请更新官方 Codex 后重试。',
  noStartReport: 'Codex 没能确认聊天不带工具（零工具检查没有结果），已停止。',
  toolWanted: 'Codex 聊天意外要用工具，已停止。',
  noAnswer: '连不上 Codex，网络可能断开了，已停止。',
  empty: 'Codex 没有返回文字。请检查 Codex 的登录状态和型号。',
});

/**
 * Words for the developer-mode line of each failure kind this block classifies itself (failure.ts). She says her own line; the
 * "needs attention" panel uses the kind.
 */
export const CODEX_FAILURE_WORDS = Object.freeze({
  'login-expired': 'Codex 的登录不可用，请在官方 Codex 里重新登录。',
  quota: 'Codex 的用量到了上限。',
  'rate-limited': 'Codex 说请求太频繁，稍后再试。',
  'not-found': '这个型号用不了，或者没找到 Codex。免费版只有 Luna 能用；没选型号时会自动换到能用的。',
  network: '连不上 Codex，网络可能断开了。',
  certificate: '和 Codex 的安全连接没建立起来（证书）。',
  other: 'Codex 没能回答。',
});
