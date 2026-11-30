// I-246 step 2: the Claude Code block's fixed values on the chat socket (brain interface 1-1 to 1-6, 6-1, 6-3). Plain values, no
// process code, so claude.ts, claude-process.ts and the "needs attention" panel (chat-availability-host.ts) can read them without an
// import cycle. The edition file holds only names (shared/foundation/edition.json): a number or an address like these lives with the
// block that needs it, not there.

/** The edition file's agent id this block serves (shared/foundation/edition.json `agents`). */
export const CLAUDE_CODE_AGENT = 'claude-code';

/**
 * X2: a turn that gets no answer at all within this window ends as offline (claude.ts CLAUDE_FIRST_RESPONSE_TIMEOUT_MS reads it; the
 * board's own deadline is this plus BOARD_DEADLINE_GRACE_MS, so Claude Code's check always fires first).
 */
export const CLAUDE_CODE_FIRST_RESPONSE_MS = 30_000;

/** The two pages of Claude Code's own documentation the panel may open (install and sign-in; proxies and certificates). */
export const CLAUDE_CODE_HELP = Object.freeze({
  setup: 'https://code.claude.com/docs/en/setup',
  networkConfig: 'https://code.claude.com/docs/en/network-config',
});
