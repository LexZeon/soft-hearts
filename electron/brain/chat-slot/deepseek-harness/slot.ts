// deep edition: the DeepSeek Harness block on the chat socket (../contract.ts). A conversation is one ACP session in the resident
// Harness process (resident.ts); the host's engine opens one per turn with the whole window in the prompt (../engine.ts
// slotChatEngine), so a turn takes the warm spare session and costs no process start.
//
// The line only reports (the board decides, board.ts):
//   - the start report: the tools the shipped patch leaves on (none: tests/deep-harness-patch.test.ts reads it) and the model the
//     session's options chose; a tool list the plugin reports later is reported too (the board then stops);
//   - text: live from the plugin's `text-delta`, and from ACP's whole message when the plugin gave none (or for what it missed); the
//     end carries exactly what was shown (the board keeps only that);
//   - a tool: any `tool_call` update, or any request the agent sends the app (a permission, a file, a terminal; acp.ts refuses it):
//     reported as wanted, the turn is cancelled;
//   - her persona: written for the plugin to put in the system prompt; a session that does not confirm it before its first word is
//     cancelled before anything is shown, and the turn runs again in a fresh session with the persona at the head of the message
//     (and so does every later session of this process). Nothing she said without her persona ever reaches the app.
import { SLOT_AGENTS } from '../../../../shared/foundation/edition.mjs';
import type { ChatFailure, ChatLine, ChatOpenOptions, ChatSlot, ChatTurnInput, ChatTurnSink, ChatUsage } from '../contract';
import { AcpClosedError, AcpRequestError, type AcpUpdate } from './acp';
import { harnessFailure, unavailableFailure } from './failures';
import { HARNESS_WORDS, type HarnessResident, type HarnessSession, type PluginEvent } from './resident';

/** The edition file's agent id this block serves. */
export const HARNESS_AGENT = 'deepseek-harness';
/** No answer at all within this (plus the board's grace) ends the turn as offline; the whole-message fallback can take a while. */
export const HARNESS_FIRST_RESPONSE_MS = 45_000;
export const HARNESS_HELP = Object.freeze({ setup: 'https://www.deepseek.com/', networkConfig: 'https://api-docs.deepseek.com/faq/' });
export const HARNESS_BOARD_WORDS = Object.freeze({
  toolsAtStart: 'DeepSeek Harness 说它带了工具，已经停下来了。',
  noStartReport: 'DeepSeek Harness 没有说它能用什么，已经停下来了。',
  toolWanted: 'DeepSeek Harness 想用工具，已经停下来了。',
  noAnswer: 'DeepSeek Harness 一直没有回应，已经停下来了。',
  empty: 'DeepSeek Harness 没有回出文字。',
});

const PERSONA_NOT_USED = 'DeepSeek Harness 没有用上她的设定，这一轮停下了。';
const NO_PICTURES = '这台电脑上的 DeepSeek Harness 这次收不了图片。';
const BUSY_TURN = '上一轮还没结束。';
const CLOSED = '这段聊天已经结束了。';
const DATA_URL = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/u;

/** Her persona at the head of the message (the fallback when the plugin's per-session persona is not there). */
export function inlinePersona(systemPrompt: string): string {
  return `<她的设定>\n${systemPrompt}\n</她的设定>`;
}

/** One turn's ACP prompt blocks: persona (inline mode only), the prepared opening, the words, pictures. */
export function promptBlocks(input: ChatTurnInput, systemPrompt: string, inline: boolean): Record<string, unknown>[] {
  const blocks: Record<string, unknown>[] = [];
  if (inline) blocks.push({ type: 'text', text: inlinePersona(systemPrompt) });
  if (input.preface) blocks.push({ type: 'text', text: input.preface });
  blocks.push({ type: 'text', text: input.text });
  for (const url of input.images ?? []) {
    const match = DATA_URL.exec(url);
    if (match) blocks.push({ type: 'image', mimeType: match[1], data: match[2] });
  }
  return blocks;
}

/** ACP's usage, when a prompt answer carries it (numbers only; anything else is "not known"). */
export function usageOf(result: Record<string, unknown> | null): ChatUsage | null {
  const raw = result && typeof result.usage === 'object' && result.usage ? result.usage as Record<string, unknown> : null;
  if (!raw) return null;
  const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const usage: ChatUsage = { inputTokens: count(raw.inputTokens), outputTokens: count(raw.outputTokens), cacheWriteTokens: count(raw.cachedWriteTokens),
    cacheReadTokens: count(raw.cachedReadTokens), costUsd: null };
  return Object.values(usage).some(value => value !== null) ? usage : null;
}

/**
 * ACP's `usage_update` notification as usage (numbers only). Harness sends this, not a usage in the prompt answer (measured 2026-11-28:
 * `{ used, size }` once per turn): `used` is what the session's context holds after the turn, the window and her reply together. Every
 * turn is a fresh session, so that is this turn's tokens; Harness does not split them, so they are recorded as the input and the output
 * is "not known". A `cost` in US dollars, when one comes, is the cost.
 */
export function usageOfUpdate(update: AcpUpdate): ChatUsage | null {
  const count = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const cost = update.cost && typeof update.cost === 'object' ? update.cost as Record<string, unknown> : null;
  const usd = cost && typeof cost.currency === 'string' && cost.currency.toUpperCase() === 'USD' ? count(cost.amount) : null;
  const usage: ChatUsage = { inputTokens: count(update.used), outputTokens: null, cacheWriteTokens: null, cacheReadTokens: null, costUsd: usd };
  return usage.inputTokens !== null || usage.costUsd !== null ? usage : null;
}

interface Turn {
  readonly sink: ChatTurnSink;
  readonly input: ChatTurnInput;
  readonly detachSignal: () => void;
  generation: number;
  shown: string;
  whole: string;
  live: boolean;
  personaAck: boolean | null;
  ended: boolean;
  settled: boolean;
  retried: boolean;
  /** The latest usage_update of this turn's session (usageOfUpdate), used when the prompt answer carries none. */
  usage: ChatUsage | null;
}

const failure = (message: string, kind: ChatFailure['kind'] = 'other', unsafe = false, extra: Partial<ChatFailure> = {}): ChatFailure =>
  ({ kind, message, detail: '', unsafe, ...extra });

class HarnessLine implements ChatLine {
  private live = true;
  private turn: Turn | null = null;
  private detachListener: () => void = () => {};
  private generation = 0;

  constructor(private readonly resident: HarnessResident, private session: HarnessSession, private readonly options: ChatOpenOptions,
    private inline: boolean) {}

  get alive(): boolean { return this.live; }

  send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal): void {
    if (!this.live) { sink.end({ ok: false, failure: failure(CLOSED) }); return; }
    if (this.turn) { sink.end({ ok: false, failure: failure(BUSY_TURN) }); return; }
    // What this process can use: the shipped patch turns every tool entry off (tested); a tool list the plugin sees later is reported too.
    sink.report({ tools: [], model: this.session.model });
    if ((input.images ?? []).length && !this.resident.images) { sink.end({ ok: false, failure: failure(NO_PICTURES) }); return; }
    const onAbort = () => this.abandon();
    const turn: Turn = { sink, input, detachSignal: () => signal.removeEventListener('abort', onAbort), generation: 0, shown: '', whole: '', live: false,
      personaAck: null, ended: false, settled: false, retried: false, usage: null };
    this.turn = turn;
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) { onAbort(); return; }
    this.dispatch(turn);
  }

  private dispatch(turn: Turn): void {
    const generation = turn.generation = ++this.generation;
    turn.settled = false;
    const mine = () => this.turn === turn && turn.generation === generation && !turn.ended;
    this.detachListener();
    this.detachListener = this.resident.listen(this.session.id, {
      update: update => { if (mine()) this.onUpdate(turn, update); },
      plugin: event => { if (mine()) this.onPlugin(turn, event); },
      refused: (_method, what) => { if (mine()) this.wantTool(turn, what); },
    });
    this.resident.prompt(this.session.id, promptBlocks(turn.input, this.options.systemPrompt, this.inline)).then(
      result => { if (turn.generation === generation) turn.settled = true; if (mine()) this.onResult(turn, result); },
      error => { if (turn.generation === generation) turn.settled = true; if (mine()) this.onError(turn, error); },
    );
  }

  /** In plugin mode a session must confirm her persona before any of its words count. */
  private confirmed(turn: Turn): boolean { return this.inline || turn.personaAck === true; }

  private emit(turn: Turn, text: string): void {
    if (!text || turn.ended) return;
    turn.shown += text;
    turn.sink.delta(text);
  }

  private onUpdate(turn: Turn, update: AcpUpdate): void {
    const kind = update.sessionUpdate;
    if (kind === 'tool_call' || kind === 'tool_call_update') {
      const title = typeof update.title === 'string' && update.title.trim() ? update.title : typeof update.kind === 'string' ? update.kind : 'tool';
      this.wantTool(turn, title.slice(0, 100));
      return;
    }
    if (kind === 'usage_update') { turn.usage = usageOfUpdate(update) ?? turn.usage; return; }
    if (kind === 'agent_thought_chunk') { turn.sink.answered(); return; }
    if (kind !== 'agent_message_chunk') return;
    const content = update.content && typeof update.content === 'object' ? update.content as Record<string, unknown> : null;
    if (content?.type !== 'text' || typeof content.text !== 'string') return;
    turn.whole += content.text;
    turn.sink.answered();
    // Live text came from the plugin: the whole message only fills in at the end (onResult). Without it, the message is the text.
    if (!turn.live && this.confirmed(turn)) this.emit(turn, content.text);
  }

  private onPlugin(turn: Turn, event: PluginEvent): void {
    if (event.type === 'persona') {
      turn.personaAck = event.ok;
      this.resident.notePersona(event.ok);
      if (!event.ok && !this.inline) this.again(turn);
      return;
    }
    if (event.type === 'tools') {
      if (event.names.length) turn.sink.report({ tools: event.names, model: this.session.model });
      return;
    }
    if (event.type === 'hook-missing') {
      if (event.what === 'persona' && !this.inline) { turn.personaAck = false; this.resident.notePersona(false); this.again(turn); }
      return;
    }
    // A live piece of text. Before her persona is confirmed it is never shown: the turn runs again with it inline.
    if (!this.confirmed(turn)) { this.again(turn); return; }
    turn.live = true;
    turn.sink.answered();
    this.emit(turn, event.text);
  }

  private onResult(turn: Turn, result: Record<string, unknown> | null): void {
    const stop = typeof result?.stopReason === 'string' ? result.stopReason : '';
    if (stop === 'cancelled') { this.finishFailure(turn, failure('这一轮被取消了。')); return; }
    // A session that never confirmed her persona (an older plugin, a session id it did not know): nothing of it is shown.
    if (!this.confirmed(turn)) { this.again(turn); return; }
    // The whole message is the final text: whatever the live pieces missed is shown now (never anything twice).
    if (turn.whole.startsWith(turn.shown)) this.emit(turn, turn.whole.slice(turn.shown.length));
    else if (!turn.shown) this.emit(turn, turn.whole);
    if (stop === 'refusal' && !turn.shown.trim()) {
      this.finishFailure(turn, failure(HARNESS_BOARD_WORDS.empty, 'other', false, { detail: 'stopReason refusal', incident: 'refusal' }));
      return;
    }
    this.finishSuccess(turn, false, usageOf(result) ?? turn.usage);
  }

  private onError(turn: Turn, error: unknown): void {
    if (error instanceof AcpClosedError) {
      // The process went away. Before anything was shown the turn runs once more on a fresh process and session.
      if (!turn.shown && !turn.retried) { this.again(turn, true); return; }
      this.finishFailure(turn, failure(HARNESS_WORDS.crashed, 'network'));
      return;
    }
    const text = error instanceof AcpRequestError ? `${error.message} ${typeof error.data === 'string' ? error.data : JSON.stringify(error.data ?? '')}` : String(error);
    this.finishFailure(turn, harnessFailure(text));
  }

  /** Runs the turn once more in a fresh session (with her persona inline unless only the process went away). Once per turn. */
  private again(turn: Turn, crashed = false): void {
    if (turn.ended) return;
    if (turn.retried || turn.shown) { this.finishFailure(turn, crashed ? failure(HARNESS_WORDS.crashed, 'network') : failure(PERSONA_NOT_USED)); return; }
    turn.retried = true;
    const old = this.session;
    turn.generation = ++this.generation; // the old session's late words are dropped from here on
    this.detachListener();
    if (!crashed) { this.inline = true; this.resident.cancel(old.id, () => true); }
    this.resident.release(old.id);
    turn.whole = '';
    turn.usage = null;
    turn.personaAck = null;
    turn.live = false;
    void this.resident.session(this.session.model).then(async session => {
      if (this.turn !== turn || turn.ended) { this.resident.release(session.id); return; }
      this.session = session;
      // The fresh session (on a fresh process after a crash) needs her persona too: written for the plugin, or inline when the plugin
      // is not there in this process or could not take it.
      if (!this.resident.pluginLoaded || this.resident.personaWorks === false) this.inline = true;
      if (!this.inline) { try { await this.resident.writePersona(session.id, this.options.systemPrompt); } catch { this.inline = true; } }
      if (this.turn !== turn || turn.ended) return;
      this.dispatch(turn);
    }, error => { if (this.turn === turn) this.finishFailure(turn, unavailableFailure(error)); });
  }

  private wantTool(turn: Turn, what: string): void {
    if (turn.ended) return;
    turn.sink.toolWanted(what);
    this.resident.cancel(this.session.id, () => turn.settled);
    this.finishFailure(turn, failure(HARNESS_BOARD_WORDS.toolWanted, 'other', true, { detail: `tool ${what}`.slice(0, 200) }));
  }

  private finishSuccess(turn: Turn, stopped: boolean, usage: ChatUsage | null): void {
    if (turn.ended) return;
    turn.ended = true;
    turn.detachSignal();
    if (this.turn === turn) this.turn = null;
    try { turn.sink.end({ ok: true, output: turn.shown, stopped, ...(!stopped && usage ? { usage } : {}) }); } catch { /* the app's own */ }
  }

  private finishFailure(turn: Turn, value: ChatFailure): void {
    if (turn.ended) return;
    turn.ended = true;
    turn.detachSignal();
    if (this.turn === turn) this.turn = null;
    try { turn.sink.end({ ok: false, failure: value }); } catch { /* the app's own */ }
  }

  stopTurn(): boolean {
    const turn = this.turn;
    if (!turn || turn.ended) return false;
    // What was said stays; Harness is asked to stop (session/cancel) and, if it does not, the process tree goes (resident.ts).
    this.finishSuccess(turn, true, null);
    this.resident.cancel(this.session.id, () => turn.settled);
    return true;
  }

  /** The user stopped the turn and wants nothing more: nothing else is told; Harness is asked to stop. */
  private abandon(): void {
    const turn = this.turn;
    if (!turn || turn.ended) return;
    turn.ended = true;
    turn.detachSignal();
    this.turn = null;
    this.resident.cancel(this.session.id, () => turn.settled);
  }

  close(): void {
    if (!this.live) return;
    this.live = false;
    const turn = this.turn;
    this.turn = null;
    if (turn && !turn.ended) {
      turn.ended = true;
      turn.detachSignal();
      this.resident.cancel(this.session.id, () => turn.settled);
    }
    this.detachListener();
    this.resident.release(this.session.id);
  }
}

/** A conversation that could not start (not installed, not signed in, did not start): its turn ends with that, nothing else. */
class FailedLine implements ChatLine {
  private live = true;
  constructor(private readonly failure: ChatFailure) {}
  get alive(): boolean { return this.live; }
  send(_input: ChatTurnInput, sink: ChatTurnSink): void { this.live = false; sink.end({ ok: false, failure: this.failure }); }
  stopTurn(): boolean { return false; }
  close(): void { this.live = false; }
}

const OFFERED = (() => {
  const models = SLOT_AGENTS.chat.models;
  return new Set([models.chat, models.small, models.picture, ...Object.keys(models.choices)].map(name => name.toLowerCase()));
})();

/**
 * The model a conversation asks for: the caller's when it is one this edition offers (the edition file's chat, small and picture
 * models and the choices), otherwise the edition file's chat model (an empty choice, or a name saved by another edition's settings).
 */
export function harnessModel(model: string | undefined, fallback: string = SLOT_AGENTS.chat.models.chat, offered: ReadonlySet<string> = OFFERED): string {
  const value = (model ?? '').trim();
  return value && offered.has(value.toLowerCase()) ? value : fallback;
}

export interface HarnessSlotOptions {
  readonly firstResponseMs?: number;
}

/** The DeepSeek Harness block over one resident process (chat and small calls share it; each conversation is its own session). */
export function createHarnessChatSlot(resident: HarnessResident, options: HarnessSlotOptions = {}): ChatSlot {
  return Object.freeze({
    agent: HARNESS_AGENT,
    firstResponseMs: options.firstResponseMs ?? HARNESS_FIRST_RESPONSE_MS,
    help: HARNESS_HELP,
    words: HARNESS_BOARD_WORDS,
    async open(open: ChatOpenOptions): Promise<ChatLine> {
      const model = harnessModel(open.model);
      try {
        const session = await resident.session(model);
        let inline = !resident.pluginLoaded || resident.personaWorks === false;
        if (!inline) { try { await resident.writePersona(session.id, open.systemPrompt); } catch { inline = true; } }
        return new HarnessLine(resident, session, { ...open, model }, inline);
      } catch (error) {
        return new FailedLine(unavailableFailure(error));
      }
    },
  });
}
