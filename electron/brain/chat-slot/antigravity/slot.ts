// soft hearts gem (I-246 step 5): the Antigravity block on the chat socket (contract.ts ChatSlot). Two uses of the same block:
//   - her chat brings its own engine (engine.ts, ChatSlot.engine, 11-28): one agy kept running across turns, started early, the board
//     around the conversation; a turn it cannot run that way goes back to the host's one-agy-per-turn path (../engine.ts slotChatEngine);
//   - the small-call socket uses the block without an engine (../../small-call/antigravity.ts): every call one fresh agy, one turn.
//
// open() never throws: when agy cannot be started (not installed, refused in a test, the workspace not usable) the conversation it gives
// ends its first turn with that failure, in the contract's kinds, so the "needs attention" panel can say what is wrong.
import type { ChatEngine, ChatEngineOptions } from '../engine';
import type { ChatFailure, ChatLine, ChatOpenOptions, ChatSlot, ChatTurnInput, ChatTurnSink } from '../contract';
import { agentDefinition } from './agent-file';
import { AGY_AGENT, AGY_BOARD_WORDS, AGY_FIRST_RESPONSE_MS, AGY_HELP } from './descriptor';
import type { AgyEngineSeams } from './engine';
import { lazyAgyChatEngine } from './lazy-engine';
import { currentIdentity, AgyStartError, realAgyStarter, type AgyStarter, type AgyStartSpec } from './process';
import type { AgyIdentity } from './failure';
import { AgyLine } from './line';
import { agyModel } from './models';
import { AgySession } from './session';

/** A conversation that could not start: its first turn ends with the reason; nothing else happens. */
class UnstartedLine implements ChatLine {
  private used = false;
  constructor(private readonly failure: ChatFailure) {}
  get alive(): boolean { return !this.used; }
  send(_input: ChatTurnInput, sink: ChatTurnSink): void { this.used = true; sink.end({ ok: false, failure: this.failure }); }
  stopTurn(): boolean { return false; }
  close(): void { this.used = true; }
}

export interface AgySlotOptions {
  /** How agy starts (tests give a stand-in through the real starter's seam, or a starter of their own). */
  starter?: AgyStarter;
  identity?: AgyIdentity;
  /** Her chat: the block brings its own engine (one agy kept running, engine.ts). Small calls: none (every call its own agy). */
  engine?: boolean;
  /** The engine's limits and timers (tests). */
  engineSeams?: AgyEngineSeams;
}

export interface AgySlot extends ChatSlot {
  /** The agy processes started so far by this block (tests and diagnostics). */
  readonly started: number;
}

export function createAgySlot(options: AgySlotOptions = {}): AgySlot {
  let starter: AgyStarter | null = options.starter ?? null;
  let started = 0;
  const identity = () => options.identity ?? currentIdentity();
  const start = async (spec: AgyStartSpec) => { const process = await (starter ??= realAgyStarter())(spec); started++; return new AgySession(process); };

  const slot: AgySlot = {
    agent: AGY_AGENT,
    firstResponseMs: AGY_FIRST_RESPONSE_MS,
    help: AGY_HELP,
    words: AGY_BOARD_WORDS,
    get started() { return started; },
    async open(open: ChatOpenOptions): Promise<ChatLine> {
      const spec: AgyStartSpec = { model: agyModel(open.model), ...(open.effort ? { effort: open.effort } : {}), agentDefinition: agentDefinition(open.systemPrompt) };
      try { return new AgyLine(await start(spec), identity()); }
      catch (error) {
        const failure: ChatFailure = error instanceof AgyStartError
          ? { kind: error.kind, message: error.message, detail: error.detail, unsafe: false }
          : { kind: 'other', message: `无法启动 Antigravity 命令行（agy）：${error instanceof Error ? error.message : String(error)}`, detail: '', unsafe: false };
        return new UnstartedLine(failure);
      }
    },
    ...(options.engine ? { engine: (engineOptions: ChatEngineOptions): ChatEngine => lazyAgyChatEngine(slot, engineOptions, options.engineSeams) } : {}),
  };
  return Object.freeze(slot);
}

/** Her chat: the block with its own engine (one agy kept running; knobs.ts `resident` off puts every turn back on one agy per turn). */
export const agyChatSlot: AgySlot = createAgySlot({ engine: true });
/** The small calls: every call starts its own agy (their system prompts differ from call to call, and none may see her chat). */
export const agySmallCallSlot: AgySlot = createAgySlot({ engine: false });
