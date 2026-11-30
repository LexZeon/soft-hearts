// I-217 (2026-11-24 night: the release should mark where the name Claude is written, and the user's own agent can replace it):
// the name of the user's own assistant / agent, shown in the interface, gathered in ONE place. On this build it is Claude, and every
// string below comes out byte for byte the same as before. The two names come from the edition file (shared/foundation/edition.json,
// I-246): the agent plugged into the chat slot. An edition on another agent changes that file, not this one, and does not claim to be Claude.
// Until the copy is split per slot (I-246 steps 2-3), one name pair is swapped into every sentence that names the agent.
//
// Two ways the name reaches the screen:
//   1. Text that goes through t() (src/ windows, the ui-copy dictionaries, zh and en): the dictionaries keep the word "Claude" as written,
//      and t() swaps it at the last step with applyAssistantNames(). That is why the dictionaries are not full of ${...} pieces.
//   2. Host-side messages that never go through t() (errors, notices, dialogs in electron/): they build the text from the constants
//      below. Which files still hold a literal name on purpose is listed in scripts/dev/claude-names-allowlist.json.

import { SLOT_AGENTS } from './edition.mjs';
import { swapAgentNames, WRITTEN_AGENT } from './edition-features.mjs';

const chatAgent = SLOT_AGENTS.chat;
/** The agent's name in plain sentences: 「Claude 助手」, 「由 Claude 操作」, "your Claude". */
export const ASSISTANT_NAME: string = chatAgent.name;
/** What the program that runs the agent is called on screen: 「你的 Claude Code」. The command itself is plugged in with CLAUDE_PATH (docs/PORTING.md). */
export const ASSISTANT_CLI_NAME: string = chatAgent.program;
/** I-246 shared pieces (item 3): the command the user types to start or sign in to that program (`claude`). */
export const ASSISTANT_COMMAND: string = chatAgent.command;
/**
 * I-246 shared pieces (item 3): the chat agent is the one text is written for (Claude, Claude Code, `claude`): sentences that only hold
 * for it (the desktop app's own copy, `claude auth`) are shown as written; another edition gets its own sentence instead.
 */
export const CHAT_AGENT_IS_WRITTEN: boolean = writtenAgent(chatAgent);
/** Whether an edition-file agent is the written one (names and command). */
export function writtenAgent(agent: { readonly name: string; readonly program: string; readonly command: string }): boolean {
  return agent.name === WRITTEN_AGENT.name && agent.program === WRITTEN_AGENT.program && agent.command === 'claude';
}

// What t() puts in. Same as the two constants; only a test changes it (to show that the swap reaches the screen text).
let shownName = ASSISTANT_NAME, shownCli = ASSISTANT_CLI_NAME;
export function setShownAssistantNamesForTest(name: string = ASSISTANT_NAME, cli: string = ASSISTANT_CLI_NAME): void { shownName = name; shownCli = cli; }

/**
 * Swap the built-in name for the configured one in a piece of interface text. The command name goes first so "Claude Code" does not become
 * "<name> Code". Identity on this build. The names are passed in so the test can show that changing them changes every string.
 */
export function applyAssistantNames(text: string, name: string = shownName, cli: string = shownCli): string {
  // The one swap (shared/foundation/edition-features.mjs), shared with the channel catalog's loaders.
  return swapAgentNames(text, { name, program: cli });
}

/**
 * I-246 shared pieces (item 3, found by gem): the written form of a text that already carries this edition's names (the host builds
 * some keys with them, then looks them up), so a dictionary keyed with the written names still finds it. The program first, so
 * "<program>" does not lose its name to "<name>". Identity when the shown names are the written ones (the Claude edition).
 */
export function writtenAssistantNames(text: string, name: string = shownName, cli: string = shownCli): string {
  if (name === WRITTEN_AGENT.name && cli === WRITTEN_AGENT.program) return text;
  return text.split(cli).join(WRITTEN_AGENT.program).split(name).join(WRITTEN_AGENT.name);
}

/** At most this many places of a name in one key are read back each way (3^4 = 81 forms); a longer key gets the single form above. */
const MAX_NAME_PLACES = 4;
/**
 * I-246 fourth shared batch (open's skip list): every written form a text built with this edition's names may have come from. The single
 * form above guesses one written name per place, and that guess is wrong when the edition's agent and program share a name (open: Codex
 * and Codex), where a shown "Codex" was "Claude" in one sentence and "Claude Code" in the next; so an English screen fell back to Chinese.
 * Here each place may have been the program, the name, or the word itself (a sentence that names that word on its own); the single form
 * comes first. Every form, put through applyAssistantNames, gives the text back, so a dictionary entry found by one is the same sentence
 * with the names as parameters. Only the text itself: nothing on the Claude edition (empty there).
 */
export function writtenAssistantNameForms(text: string, name: string = shownName, cli: string = shownCli): string[] {
  if ((name === WRITTEN_AGENT.name && cli === WRITTEN_AGENT.program) || !name || !cli) return [];
  const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${[...new Set([cli, name])].sort((a, b) => b.length - a.length).map(escape).join('|')})`));
  const places = (parts.length - 1) / 2;
  const single = writtenAssistantNames(text, name, cli);
  if (places === 0) return [];
  if (places > MAX_NAME_PLACES) return single === text ? [] : [single];
  let forms = [''];
  parts.forEach((part, index) => {
    if (index % 2 === 0) { forms = forms.map(form => form + part); return; }
    const choices = new Set<string>([...(part === cli ? [WRITTEN_AGENT.program] : []), ...(part === name ? [WRITTEN_AGENT.name] : []), part]);
    forms = forms.flatMap(form => [...choices].map(choice => form + choice));
  });
  // Only forms that give the text back (a written name the swap would not turn into this one is not where it came from).
  const back = forms.filter(form => form !== text && applyAssistantNames(form, name, cli) === text);
  return [...new Set([...(back.includes(single) ? [single] : []), ...back])];
}
