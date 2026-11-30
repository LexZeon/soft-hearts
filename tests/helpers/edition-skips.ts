// I-246 shared tests (second batch): the skip options a test uses when what it checks is not true of every edition. One place, so a
// test file does not write its own edition check. Each returns a value for node:test's `skip` option: false when the test runs
// (this edition has the feature, or Claude Code is plugged into the slot), a sentence saying why not otherwise.
//
//   test('...', { skip: skipUnlessEditionHas('tasks') }, ...)          a feature the edition file may list under `lacks`
//   test('...', { skip: skipUnlessClaudeCode('chat') }, ...)           tests Claude Code's own block (its launch, discovery, models)
//   test('...', { skip: skipUnlessClaudeEdition() }, ...)              pins the Claude edition's own values (identity belongs in the
//                                                                      edition's identity tests; use this only for a pin that has no other home)
//
// What does NOT go here: a name that the edition file holds (read it: `EDITION.product`, `SLOT_AGENTS.chat.name`), and a test that is
// true of every edition (it just runs).
import { EDITION, SLOT_AGENTS, editionHas } from '../../shared/foundation/edition.mjs';

export const CLAUDE_CODE_AGENT_ID = 'claude-code';
type Slot = 'chat' | 'smallCalls' | 'channel' | 'tasks';

/** False when this edition has the feature; otherwise why the test is skipped. */
export function skipUnlessEditionHas(feature: Parameters<typeof editionHas>[0]): false | string {
  return editionHas(feature) ? false : `this edition has no ${feature} (its edition file lists it under lacks)`;
}

/** False when Claude Code is the agent plugged into the slot; otherwise why the test is skipped. */
export function skipUnlessClaudeCode(slot: Slot = 'chat'): false | string {
  return SLOT_AGENTS[slot].id === CLAUDE_CODE_AGENT_ID ? false : `Claude Code is not plugged into this edition's ${slot} slot`;
}

/** False on the Claude edition itself. */
export function skipUnlessClaudeEdition(): false | string {
  return EDITION.id === 'claude' ? false : `pins the Claude edition's own values (this edition is ${EDITION.id})`;
}
