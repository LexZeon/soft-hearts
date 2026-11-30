// soft hearts gem: the default and the key route on one socket (owner), by the rule the
// owner approved for the deep edition (docs/claude/2026-11-29-gem-api-key.md). The edition file names one agent per slot, so
// this block serves `antigravity` and chooses per conversation:
//   - a Gemini API key is stored (the shared key entry, electron/brain/agent-key: the settings page's 「改用 API 密钥直连」 section):
//     the direct Gemini block (slot.ts);
//   - otherwise, or when the key cannot be read: the Antigravity block (agy), exactly as before.
// Switching is saving or clearing that key: nothing else is stored and no new window call exists. Both blocks keep every rule of the
// board on their own; this only picks one.
//
// Her chat also brings an engine (the agy route keeps one agy running across turns, ../antigravity/engine.ts). The routed engine below
// asks the key entry before anything that could start agy, so with a key stored agy is never started, not even kept warm; with no key
// every call reaches the agy engine in the order it was made. Pure (the tests pass their own parts).
import type { ChatMessage } from '../../../../shared/foundation/chat';
import type { SpareWhy } from '../../../../shared/brain/journal-entries';
import type { ChatEngine, ChatEngineControl, ChatEngineOptions, ChatEngineOutcome, ChatEngineTask } from '../engine';
import type { ChatLine, ChatOpenOptions, ChatSlot } from '../contract';

export type GemRoute = 'agy' | 'api-key';

export interface GemConnectionParts {
  readonly agy: ChatSlot;
  readonly direct: ChatSlot;
  /** A Gemini API key is stored (main process only; never the key itself here). */
  useDirect(): Promise<boolean>;
}

/** Which one a conversation would use now. A key that cannot be read counts as none: the default route. */
export async function gemConnection(parts: Pick<GemConnectionParts, 'useDirect'>): Promise<GemRoute> {
  try { return (await parts.useDirect()) ? 'api-key' : 'agy'; } catch { return 'agy'; }
}

/**
 * The chooser block on the socket. Its agent id is the default's (`antigravity`, the slot the edition file names); its first-answer
 * window, help pages and the board's words follow the route its last conversation took, so a bad key points at Google AI Studio's key
 * page and a stopped direct turn speaks of the Gemini API.
 */
export function createGemConnectionSlot(parts: GemConnectionParts, engine?: (slot: ChatSlot, options: ChatEngineOptions) => ChatEngine): ChatSlot {
  let last: ChatSlot = parts.agy;
  const slot: ChatSlot = {
    agent: parts.agy.agent,
    get firstResponseMs() { return last.firstResponseMs; },
    get help() { return last.help; },
    get words() { return last.words; },
    async open(options: ChatOpenOptions): Promise<ChatLine> {
      last = (await gemConnection(parts)) === 'api-key' ? parts.direct : parts.agy;
      return last.open(options);
    },
    ...(engine ? { engine: (options: ChatEngineOptions) => engine(slot, options) } : {}),
  };
  return Object.freeze(slot);
}

export interface RoutedEngineParts {
  /** The agy route's engine (made once). */
  readonly agy: ChatEngine;
  /** The direct route's engine, made the first time a turn goes direct. */
  direct(): ChatEngine | Promise<ChatEngine>;
  useDirect(): Promise<boolean>;
}

type Emit = Parameters<ChatEngine['stream']>[2];

/**
 * Her chat's engine on gem: every call first learns the route (in call order, one after another), then goes to that route's engine.
 *   - Anything that could start agy (prewarm, her window showing, a context change, forgetting a character) reaches the agy engine only
 *     on the agy route; on the key route the agy engine is told to drop what it keeps instead (`close('route')`, which starts nothing).
 *   - The first time the route is the key route, a kept agy is dropped at once.
 *   - A turn goes to the direct engine (the host's one-request-per-turn engine around the Gemini block) or to the agy engine.
 */
export function createRoutedEngine(parts: RoutedEngineParts): ChatEngine {
  let route: GemRoute | null = null;
  let direct: ChatEngine | null = null;
  let disposed = false;
  let queue: Promise<unknown> = Promise.resolve();
  const decide = async (): Promise<GemRoute> => {
    const now = await gemConnection(parts);
    if (now === 'api-key' && route !== 'api-key' && !disposed) parts.agy.close('route');
    route = now;
    return now;
  };
  /** Runs `then` with the route, after every earlier call's own step (so a context change is never overtaken by a later turn). */
  const step = <T>(then: (now: GemRoute) => T | Promise<T>): Promise<T> => {
    const next = queue.then(decide).then(then);
    queue = next.catch(() => {});
    return next;
  };
  const directEngine = async (): Promise<ChatEngine> => direct ??= await parts.direct();
  const onAgy = (call: () => void, otherwise?: () => void) => { void step(now => { if (disposed) return; if (now === 'agy') call(); else otherwise?.(); }).catch(() => {}); };

  return {
    get active() { return route === 'api-key' ? false : parts.agy.active; },
    async stream(task: ChatEngineTask, signal: AbortSignal, emit: Emit, control?: ChatEngineControl): Promise<ChatEngineOutcome> {
      const now = await step(value => value);
      return now === 'api-key' ? (await directEngine()).stream(task, signal, emit, control) : parts.agy.stream(task, signal, emit, control);
    },
    async continueReply(task: ChatEngineTask, signal: AbortSignal, emit: Emit): Promise<ChatEngineOutcome | null> {
      const now = await step(value => value);
      return now === 'api-key' ? (await directEngine()).continueReply(task, signal, emit) : parts.agy.continueReply(task, signal, emit);
    },
    // Synchronous: what the last decided route kept. On the key route the agy engine keeps nothing (dropped when the route was decided).
    regroup(replyIds: readonly string[], shown: readonly ChatMessage[]): boolean {
      return route === 'api-key' ? direct?.regroup(replyIds, shown) ?? false : parts.agy.regroup(replyIds, shown);
    },
    prewarm(why?: SpareWhy): void { onAgy(() => parts.agy.prewarm(why)); },
    // Hidden starts nothing, so the agy engine always hears it; shown may start an agy, so only on the agy route.
    noteVisible(visible: boolean): void { if (visible) onAgy(() => parts.agy.noteVisible(true)); else void step(() => { if (!disposed) parts.agy.noteVisible(false); }).catch(() => {}); },
    close(reason?: string): void {
      // A context change ends what either route keeps; only the agy route starts a fresh agy for the next turn.
      onAgy(() => parts.agy.close(reason), () => { parts.agy.close('route'); direct?.close(reason); });
    },
    forgetCharacter(characterId: string | null): void { onAgy(() => parts.agy.forgetCharacter(characterId), () => direct?.forgetCharacter(characterId)); },
    forgetFrames(): void { parts.agy.forgetFrames(); direct?.forgetFrames(); },
    // Holding starts nothing either (it only pauses or resumes the idle timer): both hear it, in order.
    holdWarm(on: boolean): void { void step(() => { if (disposed) return; parts.agy.holdWarm(on); direct?.holdWarm(on); }).catch(() => {}); },
    reportedModel(): string | null { return route === 'api-key' ? direct?.reportedModel() ?? null : parts.agy.reportedModel(); },
    dispose(): void { disposed = true; parts.agy.dispose(); direct?.dispose(); },
  };
}
