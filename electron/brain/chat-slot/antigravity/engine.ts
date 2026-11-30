// soft hearts gem (I-246, 11-28): her chat on ONE agy kept running (ChatSlot.engine, ../engine.ts ChatEngine). The host gives every
// turn to this engine; the board (../board.ts guardLine) stands around the conversation exactly as around any other, so every check it
// makes holds turn after turn: the start report with a usable tool is refused, a tool wanted mid-turn stops the turn and the conversation,
// a turn ends once, late output is dropped, the first answer has its limit.
//
// Why: before this every turn started a fresh agy and sent the whole window again (a cold start is 4.5 to 10 seconds, measured on the gem
// clone). Now one agy (stream-json in and out, the same process for many turns) is started early and kept:
//   - prewarm: when the app opens, when her window shows, after a context change (new chat, another character), and after a turn was
//     stopped, an agy is started and kept ready, sent nothing (so it has asked nothing of the model);
//   - a turn lines the host's window up with what this agy was already told (the persistent Claude path's planSessionTurn and
//     composeSessionPrompt, unchanged words): the first turn opens with the whole window, a follow-up sends only what is new, and a window
//     that does not line up (cleared chat, an edited message) opens a fresh agy, so agy never knows more, or something else, than the app;
//   - the text reaches the board as agy streams it (step_update text_delta, line.ts);
//   - it is retired after maxTurns turns or maxChars characters (long chat on: no turn cap, its sessionMaxChars), after idleMs without
//     use (hiddenIdleMs while her window is hidden), on a context change or when the app quits; a replacement starts at once when the
//     next turn would otherwise wait for it.
// Stopping a turn: agy's stream-json has no cancel message (sending a control event ends the session with an error), so a stopped turn
// ends the agy with its whole process tree (line.ts, process.ts), and the next one starts at once to be ready for the next turn.
//
// What does not change: a turn with no conversation identity (task.session unset), or one that comes while another runs, takes the old
// path (../engine.ts slotChatEngine: one fresh agy for that turn with the whole window). knobs.ts `resident: false` puts every turn back on
// it. A refusal or an empty answer is a failure as before (no long-chat retry here). Her closer look (continueReply) and the call's small
// frames do not exist on this edition (it cannot see pictures). The small calls never use this agy: each has its own system prompt and must
// not see her chat (../../small-call/antigravity.ts).
import { createHash } from 'node:crypto';
import type { ChatMessage } from '../../../../shared/foundation/chat';
import type { SpareWhy } from '../../../../shared/brain/journal-entries';
import { recordTurn, regroupTurns, settleShownTurns, type SessionLog } from '../../claude-session-log';
import { claudeSessionSystemPrompt, composeSessionPrompt, explainDivergence, planSessionTurn, type SessionTurnPlan } from '../../claude-session-prompt';
import { guardLine } from '../board';
import type { ChatConversation, ChatSlot, ChatTurnEnd, ChatUsage } from '../contract';
import { slotChatEngine, type ChatEngine, type ChatEngineOptions, type ChatEngineOutcome, type ChatEngineTask } from '../engine';
import { ChatSlotFailureError } from '../one-turn';
import { AGY_HISTORY_NOTICE, takeAgyHistoryNotice } from './history';
import { AGY_CHAT_KNOBS } from './knobs';

type Emit = Parameters<ChatEngine['stream']>[2];

/** The engine's limits (knobs.ts AGY_ENGINE_KNOBS; tests pass their own). */
export interface AgyEngineLimits {
  readonly resident: boolean;
  readonly maxTurns: number;
  readonly maxChars: number;
  readonly idleMs: number;
  readonly hiddenIdleMs: number;
  /** The whole turn's cap (the per-message path's own). */
  readonly turnCapMs: number;
}

export interface AgyEngineSeams {
  limits?: Partial<AgyEngineLimits>;
  timers?: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  log?: (line: string) => void;
}

/** One agy kept running: what it was opened with, the conversation the board guards, and what it was told. */
interface Warm {
  readonly model: string;
  readonly systemPrompt: string;
  readonly opened: Promise<ChatConversation>;
  conversation: ChatConversation | null;
  /** The conversation identity it serves once a turn ran on it (null: prewarmed, told nothing yet). */
  key: string | null;
  owner: string | null;
  readonly log: SessionLog;
  turns: number;
  chars: number;
  /** The relationship tag its last turn carried (CompanionSessionInput.openingKey). */
  relationTag?: string;
}

/** The knobs as the engine's limits; the whole turn's cap is the per-message path's own (../engine.ts). */
export const AGY_ENGINE_LIMITS: AgyEngineLimits = Object.freeze({ resident: AGY_CHAT_KNOBS.resident, maxTurns: AGY_CHAT_KNOBS.residentTurns,
  maxChars: AGY_CHAT_KNOBS.residentChars, idleMs: AGY_CHAT_KNOBS.idleMs, hiddenIdleMs: AGY_CHAT_KNOBS.hiddenIdleMs, turnCapMs: 120_000 });

const CLOSED = '这轮聊天所属的角色或对话已改变。';
const TIMED_OUT = '回复超时，已停止。';
/** A turn accepted for an older context, or overtaken by a close: never an outage (chat-availability.ts reads `kind: 'closed'`). */
const closedTurn = () => Object.assign(new Error(CLOSED), { kind: 'closed' as const });

const realTimers = {
  set: (callback: () => void, ms: number) => { const timer = setTimeout(callback, ms); timer.unref?.(); return timer; },
  clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class AgyChatEngine implements ChatEngine {
  private readonly limits: AgyEngineLimits;
  private readonly timers: NonNullable<AgyEngineSeams['timers']>;
  /** The old path: one fresh agy per turn (a turn with no conversation identity, a second turn at once, `resident` off). */
  private readonly oneOff: ChatEngine;
  private warm: Warm | null = null;
  private running = false;
  private disposed = false;
  private generation = 0;
  private visible = true;
  private held = false;
  private idle: unknown = null;

  constructor(private readonly slot: ChatSlot, private readonly options: ChatEngineOptions = {}, private readonly seams: AgyEngineSeams = {}) {
    this.limits = { ...AGY_ENGINE_LIMITS, ...seams.limits };
    this.timers = seams.timers ?? realTimers;
    this.oneOff = slotChatEngine(slot, options);
  }

  get active(): boolean { return this.limits.resident && !this.disposed; }
  /** An agy is kept (tests and diagnostics). */
  get kept(): boolean { return this.warm !== null; }

  async stream(task: ChatEngineTask, signal: AbortSignal, emit: Emit): Promise<ChatEngineOutcome> {
    const outcome = await this.streamTurn(task, signal, emit);
    // Her chat may be left in the user's agy history (history.ts): the chat page says so once per run, after a reply (as the model fallback does).
    if (!signal.aborted && takeAgyHistoryNotice()) { try { emit('status', AGY_HISTORY_NOTICE); } catch { /* The window may be gone. */ } }
    return outcome;
  }

  private async streamTurn(task: ChatEngineTask, signal: AbortSignal, emit: Emit): Promise<ChatEngineOutcome> {
    if (this.disposed) throw closedTurn();
    if (!this.active || !task.session || this.running) return this.oneOff.stream(task, signal, emit);
    if (task.kind !== 'chat' || task.writable) throw new Error('聊天只支持无工具的普通聊天。');
    signal.throwIfAborted();
    const input = task.session;
    // Accepted for an older context (another character, a new conversation): it never reaches agy (as session-pool/pool.ts and slotChatEngine).
    if (this.options.turn) {
      let accepted: string | null = null;
      try { accepted = this.options.turn(input.owner)?.accepted ?? null; } catch { accepted = null; }
      if (accepted !== input.key) throw closedTurn();
    }
    const current = input.messages.at(-1);
    if (!current || current.role !== 'user') throw new Error('最后一条消息必须来自用户。');
    this.running = true;
    this.clearIdle();
    let usage: ChatUsage | null = null;
    const generation = this.generation;
    try {
      const outcome = await this.turn(task, input, current, signal, emit, generation);
      usage = outcome.usage;
      try { this.options.availability?.success(); } catch { /* Reporting never affects the turn. */ }
      return { superseded: false, output: outcome.output };
    } catch (error) {
      if (generation !== this.generation && !signal.aborted) throw closedTurn(); // closed meanwhile: not an outage
      if (!signal.aborted) {
        try {
          const incident = error && typeof error === 'object' ? (error as { incident?: unknown }).incident : undefined;
          if ((incident === 'refusal' || incident === 'empty') && this.options.availability?.quietFailure) this.options.availability.quietFailure(error as object);
          else this.options.availability?.failure(error);
        } catch { /* Same. */ }
      }
      throw error;
    } finally {
      try { this.options.usage?.(usage); } catch { /* Reporting never affects a turn. */ }
      this.running = false;
      // A stopped or failed turn took its agy with it: the next one starts now, so the next turn does not wait (not after a failure:
      // a missing or signed-out agy would only fail again; the next turn tries and says why).
      if (!this.warm && !this.disposed && signal.aborted) this.spare('context', false);
      this.scheduleIdle();
    }
  }

  private async turn(task: ChatEngineTask, input: NonNullable<ChatEngineTask['session']>, current: ChatMessage, signal: AbortSignal, emit: Emit,
    generation: number): Promise<{ output: string; usage: ChatUsage | null }> {
    const history = input.messages.slice(0, -1);
    const model = task.model.trim().slice(0, 160);
    const systemPrompt = this.systemPrompt();
    const key = createHash('sha256').update(JSON.stringify([input.key, input.basePersona, model])).digest('hex');
    let warm = this.warm, plan: SessionTurnPlan | null = null, conversation: ChatConversation | null = null;
    let process: 'cold' | 'prewarmed' | 'warm' = 'warm';
    if (warm && (warm.model !== model || warm.systemPrompt !== systemPrompt || (warm.key !== null && warm.key !== key))) warm = this.drop('context');
    if (warm) {
      conversation = await warm.opened;
      if (this.warm !== warm || !conversation.alive || conversation.busy) warm = this.warm === warm ? this.drop('restart') : null;
    }
    if (warm && warm.key !== null) {
      settleShownTurns(warm.log); // the replies as the app showed them, so a cut draft does not make the window look different
      plan = planSessionTurn(warm.log.known, history);
      if (!plan) { this.log(`window did not line up (${explainDivergence(warm.log.known, history)}); a fresh agy`); warm = this.drop('diverged'); }
    } else if (warm) process = 'prewarmed';
    if (!warm) {
      warm = this.open(model, systemPrompt);
      process = 'cold';
      conversation = await warm.opened;
    }
    signal.throwIfAborted();
    if (generation !== this.generation || this.warm !== warm) throw closedTurn();
    plan ??= planSessionTurn(null, history)!;
    warm.key = key;
    warm.owner = input.owner ?? null;
    // The relationship lines ride once on the follow-up after they changed (as claude-session.ts does), else follow-ups leave them out.
    const openingContext = warm.relationTag !== undefined && warm.relationTag !== (input.openingKey ?? '') ? null : input.openingContext;
    const prompt = composeSessionPrompt({ plan, basePersona: input.basePersona, turnPersona: input.persona, openingContext, current,
      profileContext: input.data?.(), language: input.language, ...(input.openingNote ? { openingNote: input.openingNote } : {}),
      ...(input.relaxed ? { relaxed: input.relaxed, openingMemory: input.openingMemory ?? null } : {}) });
    const images = task.imageDataUrls ?? [];
    const replyId = task.replyId;
    if (replyId) this.options.timing?.dispatched(replyId, { mode: 'persistent', process, sessionTurn: warm.turns + 1, inputChars: prompt.length, sessionChars: warm.chars, image: images.length > 0 });
    let first = true;
    const end = await this.run(conversation!, { text: prompt, ...(images.length ? { images: [...images] } : {}) }, signal, text => {
      if (first && replyId) { first = false; this.options.timing?.firstDelta(replyId, conversation!.report?.model ?? undefined); }
      emit('delta', text);
    });
    if (!end.ok) throw new ChatSlotFailureError(end.failure);
    if (this.warm === warm) {
      warm.relationTag = input.openingKey ?? '';
      recordTurn(warm.log, replyId, plan.history, current, end.output, input.shown);
      warm.turns++;
      warm.chars += prompt.length + end.output.length;
      const { maxTurns, maxChars } = this.budget();
      if (warm.turns >= maxTurns || warm.chars >= maxChars) { this.drop('budget'); this.spare('context', false); }
    }
    return { output: end.output, usage: end.stopped ? null : end.usage ?? null };
  }

  /** One turn on the kept conversation, with the whole turn's cap; the caller's signal stays the caller's. */
  private async run(conversation: ChatConversation, input: { text: string; images?: string[] }, signal: AbortSignal, onDelta: (text: string) => void): Promise<ChatTurnEnd> {
    const own = new AbortController();
    const stop = () => own.abort(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    let timedOut = false;
    const cap = this.timers.set(() => { timedOut = true; own.abort(new ChatSlotFailureError({ kind: 'other', message: TIMED_OUT, detail: '', unsafe: false })); }, this.limits.turnCapMs);
    try { return await conversation.turn(input, own.signal, onDelta); }
    catch (error) {
      if (timedOut && !signal.aborted) throw own.signal.reason;
      throw error;
    } finally {
      this.timers.clear(cap);
      signal.removeEventListener('abort', stop);
      // A turn that did not end cleanly (stopped, failed, a safety stop) leaves an agy that serves nothing more.
      if (this.warm?.conversation === conversation && !conversation.alive) this.drop('ended');
    }
  }

  private budget(): { maxTurns: number; maxChars: number } {
    const longChat = this.options.longChat;
    return longChat?.enabled ? { maxTurns: Number.POSITIVE_INFINITY, maxChars: longChat.sessionMaxChars } : { maxTurns: this.limits.maxTurns, maxChars: this.limits.maxChars };
  }

  private systemPrompt(): string { return this.options.systemPrompt ?? claudeSessionSystemPrompt(); }

  /** Starts one agy (slot.open never throws: one that cannot start ends its first turn with the reason) and keeps it. */
  private open(model: string, systemPrompt: string): Warm {
    const warm: Warm = { model, systemPrompt, conversation: null, key: null, owner: null, log: { known: [], log: [] }, turns: 0, chars: 0,
      opened: this.slot.open({ model, systemPrompt }).then(line => {
        const conversation = guardLine(this.slot, line);
        warm.conversation = conversation;
        if (this.warm !== warm) conversation.close(); // dropped while it was starting
        return conversation;
      }) };
    this.warm = warm;
    try { this.options.onNewProcess?.(); } catch { /* Fire and forget. */ }
    return warm;
  }

  /** Ends the kept agy (with its tree, through the line) and forgets it. Returns null for the caller's `warm`. */
  private drop(why: string): null {
    const warm = this.warm;
    this.warm = null;
    if (warm) { this.log(`agy retired (${why})`); void warm.opened.then(conversation => conversation.close(), () => {}); }
    return null;
  }

  prewarm(why: SpareWhy = 'context'): void { this.spare(why, true); }

  /** Starts the agy kept for the next turn; `note`: a prewarm trigger (the journal's spare row), not a replacement after a turn. */
  private spare(why: SpareWhy, note: boolean): void {
    if (!this.active || this.warm) return;
    let provider: ReturnType<NonNullable<ChatEngineOptions['provider']>>;
    try { provider = this.options.provider?.(); } catch { return; }
    const model = provider?.model?.trim().slice(0, 160);
    if (!model) return;
    this.open(model, this.systemPrompt());
    if (note) { try { this.options.onSpare?.(why); } catch { /* The journal never changes chat. */ } }
    if (!this.running) this.scheduleIdle();
  }

  async continueReply(): Promise<null> { return null; }

  regroup(replyIds: readonly string[], shown: readonly ChatMessage[]): boolean {
    const warm = this.warm;
    return !!warm && warm.key !== null && !this.running && regroupTurns(warm.log, replyIds, shown);
  }

  noteVisible(visible: boolean): void {
    if (this.disposed) return;
    this.visible = visible;
    if (visible) this.prewarm('visible');
    if (!this.running) this.scheduleIdle();
  }

  /** On a context change (new chat, another character, persona, model) a fresh agy is started for the next turn; idle, quit: nothing. */
  close(reason = 'context'): void {
    this.generation++;
    this.drop(reason);
    this.clearIdle();
    if (reason === 'context' && !this.disposed) this.prewarm('context');
  }

  forgetCharacter(characterId: string | null): void {
    if (this.warm && (characterId === null || this.warm.owner === null || this.warm.owner === characterId)) this.close('context');
  }

  forgetFrames(): void { /* No pictures are ever held on this edition. */ }

  holdWarm(on: boolean): void {
    this.held = on;
    if (on) this.clearIdle(); else if (!this.running) this.scheduleIdle();
  }

  reportedModel(): string | null { return this.warm?.conversation?.report?.model ?? this.oneOff.reportedModel(); }

  dispose(): void {
    this.close('quit');
    this.disposed = true;
    this.oneOff.dispose();
  }

  private scheduleIdle(): void {
    this.clearIdle();
    if (!this.warm || this.held || this.disposed) return;
    let seen = this.visible;
    try { seen ||= this.options.seenElsewhere?.() === true; } catch { /* Not known: the window's own state. */ }
    this.idle = this.timers.set(() => { this.idle = null; if (!this.running && !this.held) this.close('idle'); }, seen ? this.limits.idleMs : this.limits.hiddenIdleMs);
  }

  private clearIdle(): void {
    if (this.idle !== null) this.timers.clear(this.idle);
    this.idle = null;
  }

  private log(line: string): void { try { this.seams.log?.(line); } catch { /* Best effort. */ } }
}

/** The engine for an Antigravity chat block (slot.ts gives it to the host as ChatSlot.engine). */
export function createAgyChatEngine(slot: ChatSlot, options: ChatEngineOptions = {}, seams: AgyEngineSeams = {}): AgyChatEngine {
  return new AgyChatEngine(slot, options, seams);
}
