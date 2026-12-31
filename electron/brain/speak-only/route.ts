// I-098 on (docs/claude/2026-11-12-i098-on.md): which haiku keeps a message's mood book after her reply.
//
// With the reaction judge on, its warm haiku (electron/mood/reactions/wiring.ts, one long-lived `claude -p` process) already answered
// this message's reactions while she was talking. The book is then a second, short step on that same process: no process start
// (the experiment's one-off call took a median 4.2 s, mostly the start), and no second process beside her reply. Order:
//  1. wait until this message's reaction call is over (asked and answered, failed, timed out or never asked) and the warm process
//     is free: the reactions are never delayed or displaced by the book;
//  2. the warm process still alive and free: the book is asked there (speakOnlyWarmStepPrompt); a failure there is the book's
//     failure (the tailless lift stands in), never a second call;
//  3. no reaction judge, or its warm process is not alive (switched off, hidden, Claude down, still starting), or it is another
//     character's (it remembers what it was asked; the reason written here goes into this one's prompt): the one-off call, as before.
// Brain interface (docs/claude/brain-interface.md): the calls themselves stay in electron/initiative/inner-loop/ (model.ts, warm-line.ts).
import { aborted } from './abort';
import { speakOnlyWarmStepPrompt } from './judge';
import type { SpeakOnlyAnswer } from './judge-host';

/** The reactions' warm haiku as the book uses it (electron/mood/reactions/wiring.ts createReactions().speakOnlyWarm). */
export interface SpeakOnlyWarmPort {
  /** The reaction judge is on and its warm process is alive and may be asked about this character. */
  alive(whose: string | undefined): boolean;
  /** A call is running on the warm process right now. */
  calling(): boolean;
  /** Resolves when this message's reaction call is over and no call runs on the warm process (at once when there is none). */
  idle(): Promise<void>;
  ask(prompt: string, signal: AbortSignal, whose?: string): Promise<string>;
}

export interface SpeakOnlyRouteOptions {
  /** The one-off haiku call (electron/initiative/inner-loop/model.ts quickLineWithClaude in the app). */
  oneShot(prompt: string, systemPrompt: string, signal: AbortSignal): Promise<string>;
  /** The reactions' warm haiku; null when the reaction judge does not exist. */
  warm(): SpeakOnlyWarmPort | null;
}

/** The book's ask: a second step on the reactions' warm haiku when it is there, else the one-off call. One call either way. */
export function speakOnlyRoute(options: SpeakOnlyRouteOptions, warmStep: (prompt: string, systemPrompt: string) => string = speakOnlyWarmStepPrompt): (prompt: string, systemPrompt: string, signal: AbortSignal, whose?: string) => Promise<SpeakOnlyAnswer> {
  const port = (): SpeakOnlyWarmPort | null => { try { return options.warm(); } catch { return null; } };
  const usable = (warm: SpeakOnlyWarmPort | null, whose: string | undefined) => { try { return !!warm && warm.alive(whose); } catch { return false; } };
  return async (prompt, systemPrompt, signal, whose): Promise<SpeakOnlyAnswer> => {
    signal.throwIfAborted();
    const warm = port();
    if (warm && usable(warm, whose)) {
      // The reaction call first (it started early, beside her reply); a newer message aborts this wait through `signal`.
      await Promise.race([Promise.resolve().then(() => warm.idle()).catch(() => {}), aborted(signal)]);
      let free = false;
      try { free = warm.alive(whose) && !warm.calling(); } catch { free = false; }
      if (free) return { text: await warm.ask(warmStep(prompt, systemPrompt), signal, whose), via: 'warm' };
    }
    signal.throwIfAborted();
    return { text: await options.oneShot(prompt, systemPrompt, signal), via: 'one-shot' };
  };
}
