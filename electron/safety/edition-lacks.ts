// I-246 step 3: what the host answers on an edition that lacks task execution or the in-app assistant (shared/foundation/edition.json
// `lacks`, shared/foundation/edition-features.mjs LACKABLE). The windows have no entrance to them (src/settings/control-navigation-state.ts),
// but every handler is still registered under its own name by its own module, so a call that arrives anyway is answered: reading says
// "nothing, off", anything else is refused with the sentence. The module's own operations are never run: nothing is started, nothing
// is written. No Electron import: tests drive it with a plain registrar.
import type { CodexTaskCapabilities } from '../../shared/safety/codex-tasks';

export type LackingRegistrar = (method: string, operation: (...args: any[]) => unknown, controlOnly?: boolean) => void;

/** What an edition without task execution says when asked whether tasks can run: never, and why. */
export function lackingTaskCapabilities(said: string): CodexTaskCapabilities {
  return { authenticated: false, login: 'none', computerControl: false, reason: said, enabled: false };
}

/** The task handlers' answers on an edition without task execution: the list is empty, the switch is off; every other one refuses. */
export function lackingTaskAnswers(said: string): Readonly<Record<string, () => unknown>> {
  return Object.freeze({ listCodexTasks: () => [], codexTaskCapabilities: () => lackingTaskCapabilities(said), claudeTasksEnabled: () => false });
}

/**
 * A registrar that registers every handler under the name its module gives, but with the edition's answer instead of the module's own
 * operation: `answers[method]`, or a refusal with the sentence. The module's operation is dropped unrun.
 */
export function answeredWithout(forward: LackingRegistrar, said: string, answers: Readonly<Record<string, () => unknown>> = {}): LackingRegistrar {
  return (method, _operation, controlOnly) => forward(method, Object.hasOwn(answers, method) ? answers[method] : () => { throw new Error(said); }, controlOnly);
}
