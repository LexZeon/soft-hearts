// deep edition, the direct fallback (first written by DeepSeek, C-436): the DeepSeek block's contract world. A real HTTP server on 127.0.0.1 that speaks DeepSeek's Chat Completions
// stream (D-017 A1: `data: {json}`, `reasoning_content` for thought, a last chunk with `usage`, `data: [DONE]`). No request leaves this
// machine and no real DeepSeek endpoint is ever called.
//
// The user text carries `场景:<scene>` (the same convention the other contract fakes use); the server acts that scene out. Two scenes
// cannot happen in a direct block by construction: a request with no `tools` field can never report a tool at the start, and this block
// always reports a clean start before it sends. The wrapper therefore acts those two out itself (without touching the network), so the
// board's own checks in those two contract rules are still run. Every other scene goes through the real block and the real server.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { ChatLine, ChatSlot, ChatTurnInput, ChatTurnSink } from '../../electron/brain/chat-slot/contract';
import { createDeepSeekChatSlot } from '../../electron/brain/chat-slot/deepseek/slot';
import type { ChatScene, ChatSlotUnderTest } from './chat-slot-contract';

const MODEL = 'deepseek-flash';

function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '').join('');
}

function sceneOf(body: Record<string, unknown>): ChatScene | null {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const last = messages.at(-1) as { content?: unknown } | undefined;
  const at = textOf(last?.content).lastIndexOf('场景:');
  if (at < 0) return null;
  return textOf(last?.content).slice(at + 3).trim().split(/\s/u)[0] as ChatScene;
}

function chunk(delta: Record<string, unknown>, finishReason: string | null = null, usage?: Record<string, unknown>): Record<string, unknown> {
  return { id: 'chatcmpl-test', object: 'chat.completion.chunk', created: 1_700_000_000, model: MODEL,
    choices: [{ index: 0, delta, finish_reason: finishReason }], ...(usage ? { usage } : {}) };
}

const USAGE = { prompt_tokens: 40, completion_tokens: 6, total_tokens: 46, prompt_cache_hit_tokens: 960, prompt_cache_miss_tokens: 40 };

/** The local stand-in endpoint. `requests` keeps every body the block sent (the tests read it: no tools field, images, thinking). */
export class DeepSeekServer {
  readonly requests: Record<string, unknown>[] = [];
  url = '';
  private gate: Promise<void> = Promise.resolve();
  private openGate: () => void = () => {};
  private constructor(private readonly server: Server) {}

  static async start(): Promise<DeepSeekServer> {
    const instance = new DeepSeekServer(createServer((request, response) => void instance.handle(request, response)));
    instance.resetGate();
    await new Promise<void>((resolve, reject) => {
      instance.server.once('error', reject);
      instance.server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = instance.server.address();
    if (!address || typeof address === 'string') throw new Error('the fake endpoint has no port');
    instance.url = `http://127.0.0.1:${address.port}/chat/completions`;
    return instance;
  }

  /** Lets a waiting `slow` scene go on. */
  release(): void { this.openGate(); this.resetGate(); }

  async close(): Promise<void> {
    this.openGate();
    this.server.closeAllConnections?.();
    await new Promise<void>(resolve => { this.server.close(() => resolve()); });
  }

  private resetGate(): void { this.gate = new Promise(resolve => { this.openGate = resolve; }); }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await new Promise<string>(resolve => { let data = ''; request.setEncoding('utf8'); request.on('data', part => { data += part; }); request.on('end', () => resolve(data)); });
    let parsed: Record<string, unknown> = {};
    try { parsed = JSON.parse(body) as Record<string, unknown>; } catch { /* the block always sends JSON */ }
    this.requests.push(parsed);
    response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
    response.flushHeaders();
    const write = (payload: unknown): void => {
      if (response.writableEnded || response.destroyed) return;
      try { response.write(`data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`); } catch { /* the client went away */ }
    };
    const end = (text = '', usage: Record<string, unknown> = USAGE, finish = 'stop'): void => {
      write(chunk({ content: text }, finish, usage));
      write('[DONE]');
      if (!response.writableEnded) response.end();
    };
    const hold = (onClose?: () => void): void => {
      request.on('close', () => onClose?.());
      response.on('close', () => onClose?.());
    };
    switch (sceneOf(parsed)) {
      case 'reply':
        write(chunk({ role: 'assistant', content: '' }));
        write(chunk({ content: '你好，' }));
        write(chunk({ content: '在呢。' }));
        end();
        return;
      case 'slow':
        write(chunk({ role: 'assistant', content: '' }));
        await this.gate;
        if (!response.destroyed) end('慢慢');
        return;
      case 'silent':
        // Headers only: the connection is there, no answer ever comes. The board's own first-answer deadline must end it.
        hold();
        return;
      case 'held':
        write(chunk({ role: 'assistant', content: '' }));
        write(chunk({ content: '先说' }));
        hold();
        return;
      case 'fails-midway':
        write(chunk({ role: 'assistant', content: '' }));
        write(chunk({ content: '说到一半' }));
        write({ error: { message: 'Insufficient Balance', type: 'insufficient_balance', code: 'insufficient_balance', status: 402 } });
        if (!response.writableEnded) response.end();
        return;
      case 'wants-tool':
        write(chunk({ role: 'assistant', content: '' }));
        write(chunk({ content: '先说' }));
        write(chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'shell', arguments: '{}' } }] }));
        end();
        return;
      case 'ends-twice':
        write(chunk({ role: 'assistant', content: '' }));
        write(chunk({ content: '一次' }));
        end();
        // A second end after [DONE]: the board must drop it, and this block stops reading at [DONE] anyway.
        setTimeout(() => { write(chunk({ content: '两次' })); write('[DONE]'); }, 20).unref?.();
        return;
      case 'late-after-stop':
        write(chunk({ role: 'assistant', content: '' }));
        write(chunk({ content: '先说' }));
        hold(() => { /* nothing more: the block aborted the request, which is the honest direct behaviour */ });
        return;
      case 'empty':
        write(chunk({ role: 'assistant', content: '' }));
        end('', USAGE);
        return;
      default:
        // tools-at-start / no-start-report are acted out by the wrapper and never reach the server; an ordinary turn is a clean reply.
        write(chunk({ role: 'assistant', content: '' }));
        write(chunk({ content: '收到' }));
        end();
        return;
    }
  }
}

/** A slot whose two by-construction-impossible scenes are acted out locally; everything else is the real block. */
function contractSlot(real: ChatSlot, scene: () => ChatScene | null): ChatSlot {
  return {
    agent: real.agent, firstResponseMs: real.firstResponseMs, help: real.help, words: real.words,
    open: async options => {
      const line = await real.open(options);
      const wrapper: ChatLine = {
        get alive() { return line.alive; },
        send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal) {
          const current = scene();
          if (current === 'tools-at-start') {
            sink.report({ tools: ['shell'], model: MODEL });
            sink.answered();
            sink.delta('不该出来');
            sink.end({ ok: true, output: '不该出来', stopped: false });
            return;
          }
          if (current === 'no-start-report') {
            sink.answered();
            sink.delta('没有报告');
            sink.end({ ok: true, output: '没有报告', stopped: false });
            return;
          }
          line.send(input, sink, signal);
        },
        stopTurn: () => line.stopTurn(),
        close: () => line.close(),
      };
      return wrapper;
    },
  };
}

/** One contract world: the wrapper and the local server; `input` picks the scene. */
export async function deepseekChatWorld(): Promise<ChatSlotUnderTest> {
  const server = await DeepSeekServer.start();
  const real = createDeepSeekChatSlot({ endpoint: server.url, apiKey: () => 'sk-test', firstResponseMs: 30_000 });
  let scene: ChatScene | null = null;
  const slot = contractSlot(real, () => scene);
  return {
    slot,
    input: value => { scene = value; return { text: `场景:${value}` }; },
    release: () => server.release(),
    dispose: async () => { await server.close(); },
  };
}

/** The engine-contract world: the same slot and server, with the scene chosen when its task is built. */
export async function deepseekEngineWorld(): Promise<{ slot: ChatSlot; server: DeepSeekServer; select(scene: ChatScene): void }> {
  const server = await DeepSeekServer.start();
  const real = createDeepSeekChatSlot({ endpoint: server.url, apiKey: () => 'sk-test', firstResponseMs: 30_000 });
  let scene: ChatScene | null = null;
  return { slot: contractSlot(real, () => scene), server, select: value => { scene = value; } };
}

/** The real block against a local server (the block's own tests: no wrapper). */
export function testDeepSeekSlot(server: DeepSeekServer, options: { apiKey?: () => string | null; thinking?: 'default' | 'disabled'; firstResponseMs?: number } = {}): ChatSlot {
  return createDeepSeekChatSlot({ endpoint: server.url, apiKey: options.apiKey ?? (() => 'sk-test'),
    thinking: options.thinking ?? 'default', firstResponseMs: options.firstResponseMs ?? 30_000 });
}
