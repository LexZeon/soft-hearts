/**
 * A fact she has to know on every turn of her chat, however it reaches her: typed, in a call, in full screen, someone else on stage. Today there is one, the
 * numbers on the help card (electron/wiring/help-here-wiring.ts); docs/claude/2026-12-28-right-number.md.
 *
 * Told once to each process of hers and again when it changed, like the date (claude-session-early.ts composeTurn): the fixed system prompt cannot take it (it
 * is the same text for every process so that it stays cached, it stands on a command line, and a process already open would keep the old one), and on every
 * message it would be read again each time for nothing (R28). A message that carries its whole window by itself (no process kept, the short retry of a refused
 * reply, another block on the chat socket) has it in front each time.
 */
import type { CardLanguage } from '../../shared/foundation/character-card';
import type { ChatEngine, ChatEngineTask } from './chat-slot/engine';

/** `again`: said on this turn whatever this process heard before. */
export interface StandingLine { readonly text: string; readonly again?: boolean }

const KEY = 'standing';

/** What this turn says of it, and what the process will then have heard. */
export function planStanding(told: ReadonlyMap<string, string> | undefined, read: (() => StandingLine | null) | undefined, opening: boolean): { say: string | null; tell: [string, string][] } {
  const line = safely(read);
  if (!line || (!opening && !line.again && told?.get(KEY) === line.text)) return { say: null, tell: [] };
  return { say: line.text, tell: [[KEY, line.text]] };
}

/** `engine` with that line in every turn of her chat. `read` is asked where a message is written, never kept. */
export function withStanding<E extends ChatEngine>(engine: E, read: (language: CardLanguage | undefined) => StandingLine | null): E {
  const { stream, thinkAhead } = engine;
  engine.stream = (task, ...rest) => stream.call(engine, knowing(task, read), ...rest);
  if (thinkAhead) engine.thinkAhead = (task, unsaid) => thinkAhead.call(engine, knowing(task, read), unsaid);
  return engine;
}

function knowing(task: ChatEngineTask, read: (language: CardLanguage | undefined) => StandingLine | null): ChatEngineTask {
  const { session, refusalFallback } = task, standing = () => read(session?.cardLanguage);
  const whole = (prompt: string) => { const line = safely(standing); return line ? `${line.text}\n\n${prompt}` : prompt; };
  // Object.create: what else the task holds is read where it was always read (a getter stays one).
  return Object.create(task, {
    prompt: { get: () => whole(task.prompt), enumerable: true },
    ...(session ? { session: { value: Object.create(session, { standing: { value: standing, enumerable: true } }), enumerable: true } } : {}),
    ...(refusalFallback ? { refusalFallback: { value: { ...refusalFallback, prompt: () => whole(refusalFallback.prompt()) }, enumerable: true } } : {}),
  }) as ChatEngineTask;
}

function safely(read: (() => StandingLine | null) | undefined): StandingLine | null {
  try { const line = read?.() ?? null; return line?.text ? line : null; } catch { return null; } // a turn never waits on it
}
