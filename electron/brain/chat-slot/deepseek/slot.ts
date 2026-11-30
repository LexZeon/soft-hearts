// deep edition (the direct fallback; first written by DeepSeek, D-018/D-019, moved onto main's shared pieces): the DeepSeek block on the chat socket (../contract.ts). A conversation is direct: the app itself POSTs to DeepSeek's
// OpenAI-compatible Chat Completions endpoint and reads the server-sent events; there is no child process. One turn is one request,
// stopping part way is aborting that request, and the whole window comes in the turn's own words (the host's engine, engine.ts
// slotChatEngine, opens one conversation per turn), so nothing is kept warm here.
//
// The block only translates. It reports the start (the request carries no `tools` field, so tools is []), every piece of text
// (never `reasoning_content`), a tool call the response still asks for, the usage and one end. It never decides what is safe: the board
// (../board.ts guardLine) decides, exactly as for every other block. The key is read in the main process only, through main's shared key entry (../../agent-key: safeStorage, a packaged app never reads the environment).
import type { ChatFailure, ChatLine, ChatOpenOptions, ChatSlot, ChatTurnInput, ChatTurnSink, ChatUsage } from '../contract';
import {
  DEEPSEEK_AGENT, DEEPSEEK_BOARD_WORDS, DEEPSEEK_ENDPOINT, DEEPSEEK_FIRST_RESPONSE_MS, DEEPSEEK_HELP,
} from './descriptor';
import { chatAgentKey } from '../../agent-key';

/** Where a turn gets the key (main process only). The app uses the shared key entry; the tests pass their own. */
export type ApiKeySource = () => string | null | Promise<string | null>;
import {
  failureOfStatus, failureOfThrown, missingKeyFailure, readEvent, requestBody, requestStartReport, responseModel,
  usageOf, userMessage, type DeepSeekMessage,
} from './protocol';

/** A cap on one response: far above a long reply, low enough that a broken gateway cannot fill memory. */
const MAX_STREAM_BYTES = 2_000_000;
/** A cap on the error body kept for classification (never shown to a window). */
const MAX_ERROR_BODY = 4_000;
const TOO_MUCH = 'DeepSeek 这次返回的内容太多了，已经停下来了。';
const NO_BODY = 'DeepSeek 没有返回内容。';
const INCOMPLETE = 'DeepSeek 的连接提前结束了，这一轮没有说完。';
const BUSY_TURN = '上一轮还没结束。';

/** The block's test seams (the app sets none of them): where it POSTs, how it gets the key, and whether it thinks. */
export interface DeepSeekChatSlotSeams {
  readonly endpoint?: string;
  readonly apiKey?: ApiKeySource;
  readonly thinking?: 'default' | 'disabled';
  readonly firstResponseMs?: number;
  readonly fetchImpl?: typeof fetch;
}

interface TurnState {
  readonly sink: ChatTurnSink;
  readonly controller: AbortController;
  readonly message: DeepSeekMessage;
  readonly detach: () => void;
  output: string;
  answered: boolean;
  ended: boolean;
  closed: boolean;
  aborted: boolean;
  refusal: boolean;
  incomplete: boolean;
  usage: ChatUsage | null;
}

/** One conversation: no process, no warm state; the history of this conversation only (the app opens one per turn). */
class DeepSeekLine implements ChatLine {
  private live = true;
  private turn: TurnState | null = null;
  private readonly history: DeepSeekMessage[] = [];
  constructor(private readonly options: ChatOpenOptions, private readonly endpoint: string, private readonly keySource: ApiKeySource,
    private readonly thinking: 'default' | 'disabled', private readonly fetchImpl: typeof fetch) {}

  get alive(): boolean { return this.live; }

  send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal): void {
    if (!this.live) { sink.end({ ok: false, failure: { kind: 'other', message: '这段聊天已经结束了。', detail: '', unsafe: false } }); return; }
    if (this.turn) { sink.end({ ok: false, failure: { kind: 'other', message: BUSY_TURN, detail: '', unsafe: false } }); return; }
    // The request this block is about to send has no `tools` field at all: it can honestly say it may use none. The board checks it.
    sink.report(requestStartReport(this.options.model));
    const controller = new AbortController();
    const onAbort = () => { turn.aborted = true; controller.abort(); };
    const message = userMessage(input.text, input.preface, input.images);
    const turn: TurnState = { sink, controller, message, detach: () => signal.removeEventListener('abort', onAbort), output: '', answered: false,
      ended: false, closed: false, aborted: false, refusal: false, incomplete: false, usage: null };
    this.turn = turn;
    signal.addEventListener('abort', onAbort, { once: true });
    if (signal.aborted) onAbort();
    void this.run(turn).catch(error => { if (!turn.ended && !turn.closed && !turn.aborted) this.finishFailure(turn, failureOfThrown(error)); });
  }

  private async run(turn: TurnState): Promise<void> {
    if (turn.aborted || turn.closed) return;
    let key: string | null;
    try { key = await this.keySource(); } catch { key = null; }
    if (turn.aborted || turn.closed) return;
    if (!key) { this.finishFailure(turn, missingKeyFailure()); return; }
    const body = requestBody({ model: this.options.model, systemPrompt: this.options.systemPrompt,
      messages: [...this.history, turn.message], thinking: this.thinking, ...(this.options.effort ? { effort: this.options.effort } : {}) });
    let response: Response;
    try {
      response = await this.fetchImpl(this.endpoint, { method: 'POST', signal: turn.controller.signal,
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'text/event-stream' }, body: JSON.stringify(body) });
    } catch (error) {
      if (!turn.aborted && !turn.closed) this.finishFailure(turn, failureOfThrown(error));
      return;
    }
    if (turn.aborted || turn.closed) return;
    if (!response.ok) {
      let detail = '';
      try { detail = (await response.text()).slice(0, MAX_ERROR_BODY); } catch { /* unreadable is still the status */ }
      // The raw body is for classification only, and the key is never part of it; still, never carry the key if a gateway echoes it.
      this.finishFailure(turn, failureOfStatus(response.status, detail.replaceAll(key, '[已隐去]')));
      return;
    }
    if (!response.body) { this.finishFailure(turn, { kind: 'other', message: NO_BODY, detail: '', unsafe: false }); return; }
    await this.read(turn, response.body);
  }

  private async read(turn: TurnState, body: ReadableStream<Uint8Array>): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '', done = false, sawDone = false;
    const consume = (line: string): boolean => {
      if (!line.startsWith('data:')) return true; // blank lines and `: keep-alive` comments are not events
      const data = line.slice(5).trim();
      if (!data) return true;
      if (data === '[DONE]') { sawDone = true; return false; }
      let payload: unknown;
      try { payload = JSON.parse(data); } catch { return true; } // a broken event is ignored, as the old relay did
      const event = readEvent(payload);
      if (!event) return true;
      if (event.failure) { this.finishFailure(turn, event.failure); return false; }
      if (event.answered && !turn.answered) { turn.answered = true; turn.sink.answered(); }
      if (event.usage) turn.usage = event.usage;
      if (event.delta) {
        turn.output += event.delta;
        if (turn.output.length > MAX_STREAM_BYTES) { this.finishFailure(turn, { kind: 'other', message: TOO_MUCH, detail: '', unsafe: false }); return false; }
        turn.sink.delta(event.delta);
      }
      if (event.finishReason === 'content_filter') turn.refusal = true;
      else if (event.finishReason === 'insufficient_system_resource' || event.finishReason === 'aborted') turn.incomplete = true;
      // A tool call is never text and never retried: the board stops the turn and the conversation as soon as it is reported.
      if (event.toolWanted || event.finishReason === 'tool_calls') {
        const what = event.toolWanted ?? 'tool';
        turn.sink.toolWanted(what);
        this.finishFailure(turn, { kind: 'other', message: DEEPSEEK_BOARD_WORDS.toolWanted, detail: `tool_calls ${what}`.slice(0, 2_000), unsafe: true });
        return false;
      }
      return true;
    };
    try {
      while (!turn.ended && !turn.closed && !turn.aborted && !done) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        if (buffer.length > MAX_STREAM_BYTES) { this.finishFailure(turn, { kind: 'other', message: TOO_MUCH, detail: '', unsafe: false }); done = true; break; }
        let at: number;
        while (!done && (at = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, at).replace(/\r$/u, '');
          buffer = buffer.slice(at + 1);
          if (!consume(line)) done = true;
        }
      }
      if (!done && !turn.ended && !turn.closed && !turn.aborted) {
        buffer += decoder.decode();
        if (buffer.trim()) consume(buffer.replace(/\r$/u, ''));
      }
    } catch (error) {
      if (!turn.aborted && !turn.closed && !turn.ended) this.finishFailure(turn, failureOfThrown(error));
      return;
    } finally {
      try { await reader.cancel(); } catch { /* already closed */ }
    }
    if (turn.ended || turn.closed || turn.aborted) return;
    if (!sawDone) { this.finishFailure(turn, { kind: 'network', message: INCOMPLETE, detail: 'no [DONE] in the stream', unsafe: false }); return; }
    if (turn.incomplete) { this.finishFailure(turn, { kind: 'network', message: INCOMPLETE, detail: 'the stream said it was interrupted', unsafe: false }); return; }
    if (turn.refusal && !turn.output.trim()) {
      this.finishFailure(turn, { kind: 'other', message: DEEPSEEK_BOARD_WORDS.empty, detail: 'finish_reason content_filter', unsafe: false, incident: 'refusal' });
      return;
    }
    this.finishSuccess(turn, false);
  }

  private finishSuccess(turn: TurnState, stopped: boolean): void {
    if (turn.ended || turn.closed) return;
    turn.ended = true;
    turn.detach();
    if (this.turn === turn) this.turn = null;
    this.history.push(turn.message);
    if (turn.output) this.history.push({ role: 'assistant', content: turn.output });
    // A stopped turn's cost is not known (the contract says so): no usage at all, never zeros.
    try { turn.sink.end({ ok: true, output: turn.output, stopped, ...(!stopped && turn.usage ? { usage: turn.usage } : {}) }); } catch { /* the app's own */ }
  }

  private finishFailure(turn: TurnState, failure: ChatFailure): void {
    if (turn.ended || turn.closed || turn.aborted) return;
    turn.ended = true;
    turn.detach();
    if (this.turn === turn) this.turn = null;
    try { turn.sink.end({ ok: false, failure }); } catch { /* the app's own */ }
  }

  stopTurn(): boolean {
    const turn = this.turn;
    if (!turn || turn.ended || turn.closed) return false;
    this.finishSuccess(turn, true);
    turn.controller.abort();
    return true;
  }

  close(): void {
    if (!this.live) return;
    this.live = false;
    const turn = this.turn;
    this.turn = null;
    if (!turn) return;
    turn.closed = true;
    turn.detach();
    turn.controller.abort();
  }
}

/** A DeepSeek block (the direct fallback). Chat and small calls are the same implementation and the same agent id. */
export function createDeepSeekChatSlot(seams: DeepSeekChatSlotSeams = {}): ChatSlot {
  const endpoint = seams.endpoint ?? DEEPSEEK_ENDPOINT;
  const keySource = seams.apiKey ?? chatAgentKey;
  // Thinking off for chat and small calls alike (deep); a seam may turn it back on.
  const thinking = seams.thinking ?? 'disabled';
  const fetchImpl = seams.fetchImpl ?? globalThis.fetch;
  return Object.freeze({
    agent: DEEPSEEK_AGENT,
    firstResponseMs: seams.firstResponseMs ?? DEEPSEEK_FIRST_RESPONSE_MS,
    help: DEEPSEEK_HELP,
    words: DEEPSEEK_BOARD_WORDS,
    async open(options: ChatOpenOptions): Promise<ChatLine> {
      if (typeof fetchImpl !== 'function') throw new Error('这个运行环境没有 fetch，DeepSeek 的聊天发不出去。');
      return new DeepSeekLine(options, endpoint, keySource, thinking, fetchImpl);
    },
  });
}

export { responseModel, usageOf };
