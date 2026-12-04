// I-246 step 4: an in-process "direct" block, the shape deep's and open's blocks take: the app talks the other side's protocol itself,
// no child process. The other side is a stand-in HTTP chat endpoint in this same process that streams events the way a server-sent
// stream would (start, text, tool_call, done with usage, error with a status). The block only translates; it never polices itself:
// whatever the endpoint sends reaches the board (a tool list at the start, a tool call, a second done, text after a stop), and the
// board decides. tests/chat-slot-contract.test.ts, tests/chat-engine-contract.test.ts and tests/fake-agent-chat.test.ts run it.
//
// The endpoint picks what to do from the user text: `场景:<scene>` acts out one of the contract's scenes (tests/helpers/
// chat-slot-contract.ts); anything else is an ordinary answer, echoing the start of the prompt. A system prompt that asks for one
// JSON object gets `{"ok":true}` (a small call).
import type { ChatFailure, ChatLine, ChatOpenOptions, ChatSlot, ChatTurnInput, ChatTurnSink, ChatUsage } from '../../electron/brain/chat-slot/contract';
import type { ChatScene } from './chat-slot-contract';

/** What the stand-in endpoint streams (its own names, like a real API's). */
export type DirectEvent =
  | { event: 'start'; tools: string[] | null; model: string }
  | { event: 'text'; text: string }
  | { event: 'tool_call'; name: string }
  | { event: 'done'; usage?: { prompt_tokens?: number; completion_tokens?: number; cache_miss_tokens?: number; cache_hit_tokens?: number; cost?: number } }
  | { event: 'error'; status: number; message: string };

export interface DirectRequest {
  readonly model: string;
  readonly system: string;
  readonly effort?: string;
  readonly messages: readonly { role: 'user' | 'assistant'; content: string; images?: readonly string[] }[];
}

export const DIRECT_SCENE = '场景:';
const tick = () => new Promise(resolve => setImmediate(resolve));

/** One streamed call to the endpoint: the block's handle on it. */
interface DirectCall { stop(): void; abort(): void }

/** The stand-in endpoint. `requests` keeps every request it got (the tests read them: no tools field, the model, the system prompt). */
export class DirectEndpoint {
  readonly requests: DirectRequest[] = [];
  private gate: Promise<void>;
  private open: () => void = () => {};
  constructor() { this.gate = new Promise(resolve => { this.open = resolve; }); }
  /** Lets a waiting scene (slow) go on. */
  release(): void { this.open(); this.gate = new Promise(resolve => { this.open = resolve; }); }

  call(request: DirectRequest, onEvent: (event: DirectEvent) => void, onClose: (cb: () => void) => void): DirectCall {
    this.requests.push(request);
    let stopped: (() => void) | null = null, aborted: (() => void) | null = null;
    const last = request.messages.at(-1)?.content ?? '';
    const at = last.lastIndexOf(DIRECT_SCENE);
    const scene = at >= 0 ? last.slice(at + DIRECT_SCENE.length).trim().split(/\s/)[0] as ChatScene : null;
    const clean: DirectEvent = { event: 'start', tools: [], model: request.model };
    const usage = { prompt_tokens: 40, completion_tokens: 6, cache_miss_tokens: 40, cache_hit_tokens: 960, cost: 0.0004 };
    const play = async () => {
      await tick();
      switch (scene) {
        case null: {
          onEvent(clean); await tick();
          const answer = /一个 JSON 对象|JSON/.test(request.system) ? '{"ok":true}' : `收到：${last.slice(0, 12)}`;
          onEvent({ event: 'text', text: answer.slice(0, 4) }); await tick(); onEvent({ event: 'text', text: answer.slice(4) });
          onEvent({ event: 'done', usage }); return;
        }
        case 'reply': onEvent(clean); onEvent({ event: 'text', text: '你好，' }); await tick(); onEvent({ event: 'text', text: '在呢。' }); onEvent({ event: 'done', usage }); return;
        case 'slow': onEvent(clean); onEvent({ event: 'text', text: '' }); await this.gate; onEvent({ event: 'text', text: '慢慢' }); onEvent({ event: 'done', usage }); return;
        case 'silent': onEvent(clean); onClose(() => { onEvent({ event: 'text', text: '收尾后才来' }); onEvent({ event: 'done' }); }); return;
        case 'held':
          onEvent(clean); onEvent({ event: 'text', text: '先说' });
          stopped = () => onEvent({ event: 'done', usage });
          onClose(() => { onEvent({ event: 'text', text: '收尾后才来' }); onEvent({ event: 'done' }); });
          return;
        case 'fails-midway': onEvent(clean); onEvent({ event: 'text', text: '说到一半' }); await tick(); onEvent({ event: 'error', status: 402, message: 'Insufficient Balance' }); return;
        case 'wants-tool': onEvent(clean); onEvent({ event: 'text', text: '先说' }); onEvent({ event: 'tool_call', name: 'shell' }); onEvent({ event: 'text', text: '后面' }); onEvent({ event: 'done', usage }); return;
        case 'tools-at-start': onEvent({ event: 'start', tools: ['shell'], model: request.model }); onEvent({ event: 'text', text: '不该出来' }); onEvent({ event: 'done', usage }); return;
        case 'no-start-report': onEvent({ event: 'text', text: '没有报告' }); onEvent({ event: 'done', usage }); return;
        case 'ends-twice': onEvent(clean); onEvent({ event: 'text', text: '一次' }); onEvent({ event: 'done', usage }); await tick(); onEvent({ event: 'text', text: '两次' }); onEvent({ event: 'done', usage }); return;
        case 'late-after-stop': onEvent(clean); onEvent({ event: 'text', text: '先说' }); aborted = () => { onEvent({ event: 'text', text: '迟到的字' }); onEvent({ event: 'done', usage }); }; return;
        case 'empty': onEvent(clean); await tick(); onEvent({ event: 'done', usage }); return;
      }
    };
    void play();
    return { stop: () => { const s = stopped; stopped = null; s?.(); }, abort: () => { const a = aborted; aborted = null; a?.(); } };
  }
}

/** The endpoint's failure in the contract's kinds (a direct block's own classification, by status). */
function failureOf(status: number, message: string): ChatFailure {
  const kind = status === 401 || status === 403 ? 'login-expired' : status === 402 ? 'quota' : status === 429 ? 'rate-limited' : status === 404 ? 'not-found' : status === 0 ? 'network' : 'other';
  return { kind, message: '对方没能回答。', detail: `${status} ${message}`.slice(0, 2000), unsafe: false };
}

/** The endpoint's usage in the contract's terms. */
function usageOf(raw: Extract<DirectEvent, { event: 'done' }>['usage']): ChatUsage | undefined {
  if (!raw) return undefined;
  return { inputTokens: raw.cache_miss_tokens ?? raw.prompt_tokens ?? null, outputTokens: raw.completion_tokens ?? null, cacheWriteTokens: null,
    cacheReadTokens: raw.cache_hit_tokens ?? null, costUsd: raw.cost ?? null };
}

class DirectLine implements ChatLine {
  alive = true;
  private call: DirectCall | null = null;
  private stopping = false;
  private closers: (() => void)[] = [];
  private readonly history: { role: 'user' | 'assistant'; content: string }[] = [];
  constructor(private readonly endpoint: DirectEndpoint, private readonly options: ChatOpenOptions) {}

  send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal): void {
    let output = '', answered = false;
    this.stopping = false;
    // The request: the model, the app's system prompt, the history and this turn. No tools field at all (a direct block never sends one).
    const request: DirectRequest = { model: this.options.model, system: this.options.systemPrompt, ...(this.options.effort ? { effort: this.options.effort } : {}),
      messages: [...this.history, { role: 'user', content: (input.preface ? input.preface + '\n\n' : '') + input.text, ...(input.images?.length ? { images: input.images } : {}) }] };
    const call = this.call = this.endpoint.call(request, event => {
      switch (event.event) {
        case 'start': sink.report({ tools: event.tools, model: event.model }); return;
        case 'text': if (!answered) { answered = true; sink.answered(); } if (event.text) { output += event.text; sink.delta(event.text); } return;
        case 'tool_call': sink.toolWanted(event.name); return;
        case 'done': {
          if (this.call === call) this.call = null;
          this.history.push({ role: 'user', content: input.text }, { role: 'assistant', content: output });
          const usage = usageOf(event.usage);
          sink.end({ ok: true, output, stopped: this.stopping, ...(usage ? { usage } : {}) });
          return;
        }
        case 'error': if (this.call === call) this.call = null; sink.end({ ok: false, failure: failureOf(event.status, event.message) }); return;
      }
    }, cb => { this.closers.push(cb); });
    signal.addEventListener('abort', () => call.abort(), { once: true });
  }

  stopTurn(): boolean {
    if (!this.call) return false;
    this.stopping = true;
    this.call.stop();
    return true;
  }

  close(): void {
    this.alive = false;
    const closers = this.closers; this.closers = [];
    for (const late of closers) late();
  }
}

export interface DirectBlockWorld {
  slot: ChatSlot;
  endpoint: DirectEndpoint;
}

/** A direct block for agent `agent` on a fresh endpoint. */
export function directChatBlock(agent = 'mumi-direct'): DirectBlockWorld {
  const endpoint = new DirectEndpoint();
  const slot: ChatSlot = Object.freeze({
    agent, firstResponseMs: 20_000,
    help: Object.freeze({ setup: 'https://example.invalid/mumi/setup', networkConfig: 'https://example.invalid/mumi/network' }),
    words: Object.freeze({ toolsAtStart: '对方报了工具，已停止。', noStartReport: '对方没有说能用什么，已停止。', toolWanted: '对方想用工具，已停止。', noAnswer: '一直没有回应，已停止。', empty: '没有回复文字。' }),
    open: async (options: ChatOpenOptions) => new DirectLine(endpoint, options),
  });
  return { slot, endpoint };
}

/** The contract suite's view of it (tests/helpers/chat-slot-contract.ts). */
export function directChatWorld() {
  const { slot, endpoint } = directChatBlock();
  return { slot, input: (scene: ChatScene) => ({ text: DIRECT_SCENE + scene }), release: () => endpoint.release(), dispose: async () => { endpoint.release(); } };
}
