// I-246 step 5: the DeepSeek block's fixed values on the chat socket (brain interface 1-1 to 1-6, 6-1, 6-3). Plain values, no network
// code, so the "needs attention" panel and the block can read them without loading each other. The edition file holds only names
// (shared/foundation/edition.json): the address, the first-answer limit and the help pages live here.

/** The edition file's agent id this block serves (shared/foundation/edition.json `agents`). */
export const DEEPSEEK_AGENT = 'deepseek';

/**
 * A turn that gets no answer at all within this window ends as offline. The board's own deadline is this plus
 * BOARD_DEADLINE_GRACE_MS (board.ts), so a block that checks it first stops first; this block leaves the check to the board and only
 * states the window. DeepSeek may think for a while before the first token; the first chunk of the stream (even a role-only chunk)
 * counts as an answer, so this is the wait for the connection, not for the whole thought.
 */
export const DEEPSEEK_FIRST_RESPONSE_MS = 30_000;

/** The two https pages the panel may open: the API keys page, and the API documentation's FAQ (network, proxy and error questions). */
export const DEEPSEEK_HELP = Object.freeze({
  setup: 'https://platform.deepseek.com/api_keys',
  networkConfig: 'https://api-docs.deepseek.com/faq/',
});

/** The board's own sentences when it stops a turn, in DeepSeek's words (ChatSlotWords). */
export const DEEPSEEK_BOARD_WORDS = Object.freeze({
  toolsAtStart: 'DeepSeek 说它带了工具，已经停下来了。',
  noStartReport: 'DeepSeek 没有说它能用什么，已经停下来了。',
  toolWanted: 'DeepSeek 想用工具，已经停下来了。',
  noAnswer: 'DeepSeek 一直没有回应，已经停下来了。',
  empty: 'DeepSeek 没有回出文字。',
});

/** The official OpenAI-compatible endpoint. A seam may replace it (a proxy, or the tests' local server). */
export const DEEPSEEK_ENDPOINT = 'https://api.deepseek.com/chat/completions';
