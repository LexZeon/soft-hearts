// soft hearts gem (owner): the Gemini API block's fixed values on the chat socket. Plain
// values, no network code, so the chooser (connection.ts), the settings wiring and the block can read them without loading each other.
// Gemini specific (handbook/brain-interface.md): the address, the pages, the model mapping's words and the sentences live in this folder.
// The edition file holds only names (shared/foundation/edition.json `agents.gemini`).

/** The edition file's agent id this block serves (shared/foundation/edition.json `agents`; its key file is gemini-key.json). */
export const GEMINI_AGENT = 'gemini';

/**
 * A turn that gets no answer at all within this window ends as offline (the board adds its grace second). Gemini 4 always thinks (it
 * cannot be turned off, only lowered); the first chunk of the stream, even a role-only one, counts as an answer, so this is the wait for
 * the connection and the first chunk, not for the whole thought.
 */
export const GEMINI_FIRST_RESPONSE_MS = 30_000;

/** The two https pages the "needs attention" panel may open: Google AI Studio's API key page, and its OpenAI-compatible API page. */
export const GEMINI_HELP = Object.freeze({
  setup: 'https://aistudio.google.com/apikey',
  networkConfig: 'https://aistudio.google.com/docs/openai',
});

/** The board's own sentences when it stops a turn of this block (developer mode only; she says her own line). */
export const GEMINI_BOARD_WORDS = Object.freeze({
  toolsAtStart: 'Gemini API 说它带了工具，已经停下来了。',
  noStartReport: 'Gemini API 没有说它能用什么，已经停下来了。',
  toolWanted: 'Gemini API 想用工具，已经停下来了。',
  noAnswer: 'Gemini API 一直没有回应，已经停下来了。',
  empty: 'Gemini API 没有回出文字。',
});

/**
 * Google's OpenAI-compatible Chat Completions endpoint (aistudio.google.com/docs/openai: base `…/v1beta/openai/`, key as a Bearer
 * token). A seam may replace it (the tests' local server).
 */
export const GEMINI_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';

/**
 * The one line next to the key field (settings, the key section): where the key comes from and what Google does with the chats on each
 * tier (aistudio.google.com/terms, read 2026-11-29: free-tier content is used to improve Google's products and Google asks for no
 * personal information there; with billing on it is not), and which model this route uses when none was chosen (the chat model setting
 * lists both routes' defaults in one line). Plain words in both interface languages; never the key.
 */
export const GEMINI_KEY_NOTE = Object.freeze({
  zh: 'Key 在 Google AI Studio 申请。用免费额度的 Key 时，Google 可能会用聊天内容改进它的产品，并请你不要发个人信息；开通了结算（付费）的 Key 不会这样用。存了 Key 以后默认用轻量的 Gemini 3.5 Flash-Lite；想用 Gemini 4 Hydrogen，在「聊天模型」里选（免费额度的 Key 上它常常太忙）。',
  en: 'Get the key in Google AI Studio. With a free-tier key, Google may use the chats to improve its products and asks you not to send personal information; a key with billing turned on is not used that way. With a key saved, the default is the light Gemini 3.5 Flash-Lite; to use Gemini 4 Hydrogen, choose it under “Chat model” (with a free-tier key it is often too busy).',
});
