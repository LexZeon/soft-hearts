// soft hearts gem: the Gemini API block's test world. A real HTTP server on 127.0.0.1 that speaks the OpenAI-compatible Chat Completions
// stream the way Google's docs show it (aistudio.google.com/docs/openai: `data: {json}` chunks, a last chunk with `usage` when
// `stream_options.include_usage` is asked, `data: [DONE]`). No request leaves this machine, no real Google endpoint is ever called and no
// real key exists: every key here is a made-up string.
//
// The user text carries `场景:<scene>` (the convention the other contract fakes use); the server acts that scene out. Two scenes cannot
// happen in a direct block by construction (a request with no `tools` field cannot report a tool at the start, and the block always
// reports a clean start): the wrapper acts those two out itself, so the board's own checks in those two rules still run. Every other scene
// goes through the real block and the real server.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { ChatLine, ChatSlot, ChatTurnInput, ChatTurnSink } from '../../electron/brain/chat-slot/contract';
import { createGeminiChatSlot } from '../../electron/brain/chat-slot/gemini/slot';
import type { ChatScene, ChatSlotUnderTest } from './chat-slot-contract';

/** A made-up key in Google's shape; it is never sent anywhere but the local server. */
export const FAKE_GEMINI_KEY = 'AIzaFAKE-gem-test-key-0000';
export const GEMINI_MODEL = 'gemini-4-hydrogen';

export function textOf(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(part => part && typeof part === 'object' && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '').join('');
}

function sceneOf(body: Record<string, unknown>): ChatScene | null {
  const messages = Array.isArray(body.messages) ? body.messages : [];
  const last = messages.at(-1) as { content?: unknown } | undefined;
  const text = textOf(last?.content);
  const at = text.lastIndexOf('场景:');
  return at < 0 ? null : text.slice(at + 3).trim().split(/\s/u)[0] as ChatScene;
}

export function chunk(delta: Record<string, unknown>, finishReason: string | null = null, usage?: Record<string, unknown>): Record<string, unknown> {
  return { id: 'chatcmpl-gem', object: 'chat.completion.chunk', created: 1_700_000_000, model: GEMINI_MODEL,
    choices: [{ index: 0, delta, finish_reason: finishReason }], ...(usage ? { usage } : {}) };
}

export const GEMINI_USAGE = { prompt_tokens: 120, completion_tokens: 9, total_tokens: 129, prompt_tokens_details: { cached_tokens: 80 } };
/** The free tier's daily limit as Google words it in a 429 (a quota, not a short rate limit). */
export const DAILY_QUOTA = { error: { code: 429, message: 'You exceeded your current quota. Quota exceeded for metric: generate_content_free_tier_requests, quotaId: GenerateRequestsPerDayPerProjectPerModel-FreeTier', status: 'RESOURCE_EXHAUSTED' } };

export type Handler = (body: Record<string, any>, res: ServerResponse, req: IncomingMessage, server: GeminiServer) => void | Promise<void>;

/** The local stand-in endpoint. `requests` keeps every body and `headers` every request's headers (the tests read both). */
export class GeminiServer {
  readonly requests: Record<string, any>[] = [];
  readonly headers: Record<string, string | string[] | undefined>[] = [];
  url = '';
  private gate: Promise<void> = Promise.resolve();
  private openGate: () => void = () => {};
  private constructor(private readonly server: Server, private readonly handler: Handler) {}

  static async start(handler: Handler = sceneHandler): Promise<GeminiServer> {
    const instance: GeminiServer = new GeminiServer(createServer((request, response) => void instance.handle(request, response)), handler);
    instance.resetGate();
    await new Promise<void>((resolve, reject) => { instance.server.once('error', reject); instance.server.listen(0, '127.0.0.1', () => resolve()); });
    const address = instance.server.address();
    if (!address || typeof address === 'string') throw new Error('the fake endpoint has no port');
    instance.url = `http://127.0.0.1:${address.port}/v1beta/openai/chat/completions`;
    return instance;
  }

  /** Waits until release() (a `slow` scene). */
  wait(): Promise<void> { return this.gate; }
  release(): void { this.openGate(); this.resetGate(); }

  async close(): Promise<void> {
    this.openGate();
    this.server.closeAllConnections?.();
    await new Promise<void>(resolve => { this.server.close(() => resolve()); });
  }

  private resetGate(): void { this.gate = new Promise(resolve => { this.openGate = resolve; }); }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const body = await new Promise<string>(resolve => { let data = ''; request.setEncoding('utf8'); request.on('data', part => { data += part; }); request.on('end', () => resolve(data)); });
    let parsed: Record<string, any> = {};
    try { parsed = JSON.parse(body) as Record<string, any>; } catch { /* the block always sends JSON */ }
    this.requests.push(parsed);
    this.headers.push({ ...request.headers });
    await this.handler(parsed, response, request, this);
  }
}

/** Writes one SSE stream (and ends it). */
export function sse(res: ServerResponse, data: unknown[]): void {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
  for (const item of data) res.write(`data: ${typeof item === 'string' ? item : JSON.stringify(item)}\n\n`);
  res.end();
}

/** The contract scenes. */
export const sceneHandler: Handler = async (body, response, request, server) => {
  response.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' });
  response.flushHeaders();
  const write = (payload: unknown): void => {
    if (response.writableEnded || response.destroyed) return;
    try { response.write(`data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`); } catch { /* the client went away */ }
  };
  const end = (text = '', finish = 'stop'): void => {
    write(chunk({ content: text }, finish));
    write({ id: 'chatcmpl-gem', object: 'chat.completion.chunk', model: GEMINI_MODEL, choices: [], usage: GEMINI_USAGE });
    write('[DONE]');
    if (!response.writableEnded) response.end();
  };
  const hold = (): void => { request.on('close', () => {}); };
  switch (sceneOf(body)) {
    case 'reply':
      write(chunk({ role: 'assistant', content: '' }));
      write(chunk({ content: '你好，' }));
      write(chunk({ content: '在呢。' }));
      end();
      return;
    case 'slow':
      write(chunk({ role: 'assistant', content: '' }));
      await server.wait();
      if (!response.destroyed) end('慢慢');
      return;
    case 'silent':
      hold(); // headers only: the board's own first-answer deadline must end it
      return;
    case 'held':
    case 'late-after-stop':
      write(chunk({ role: 'assistant', content: '' }));
      write(chunk({ content: '先说' }));
      hold();
      return;
    case 'fails-midway':
      write(chunk({ role: 'assistant', content: '' }));
      write(chunk({ content: '说到一半' }));
      write(DAILY_QUOTA);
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
      setTimeout(() => { write(chunk({ content: '两次' })); write('[DONE]'); }, 20).unref?.();
      return;
    case 'empty':
      write(chunk({ role: 'assistant', content: '' }));
      end('');
      return;
    default:
      write(chunk({ role: 'assistant', content: '' }));
      write(chunk({ content: '收到' }));
      end();
      return;
  }
};

/** A slot whose two by-construction-impossible scenes are acted out locally; everything else is the real block. */
export function contractSlot(real: ChatSlot, scene: () => ChatScene | null): ChatSlot {
  return {
    agent: real.agent, firstResponseMs: real.firstResponseMs, help: real.help, words: real.words,
    open: async options => {
      const line = await real.open(options);
      const wrapper: ChatLine = {
        get alive() { return line.alive; },
        send(input: ChatTurnInput, sink: ChatTurnSink, signal: AbortSignal) {
          const current = scene();
          if (current === 'tools-at-start') {
            sink.report({ tools: ['shell'], model: GEMINI_MODEL });
            sink.answered(); sink.delta('不该出来'); sink.end({ ok: true, output: '不该出来', stopped: false });
            return;
          }
          if (current === 'no-start-report') {
            sink.answered(); sink.delta('没有报告'); sink.end({ ok: true, output: '没有报告', stopped: false });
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

/** The real block against a server (no wrapper). */
export function testGeminiSlot(server: GeminiServer, options: { apiKey?: () => string | null; firstResponseMs?: number } = {}): ChatSlot {
  return createGeminiChatSlot({ endpoint: server.url, apiKey: options.apiKey ?? (() => FAKE_GEMINI_KEY), firstResponseMs: options.firstResponseMs ?? 30_000 });
}

/** One chat-slot contract world: the wrapper and the local server; `input` picks the scene. */
export async function geminiChatWorld(): Promise<ChatSlotUnderTest> {
  const server = await GeminiServer.start();
  let scene: ChatScene | null = null;
  const slot = contractSlot(testGeminiSlot(server), () => scene);
  return { slot, input: value => { scene = value; return { text: `场景:${value}` }; }, release: () => server.release(), dispose: () => server.close() };
}

/** The engine-contract world's parts: the same slot and server, the scene chosen when a task is built. */
export async function geminiEngineWorld(): Promise<{ slot: ChatSlot; server: GeminiServer; select(scene: ChatScene): void }> {
  const server = await GeminiServer.start();
  let scene: ChatScene | null = null;
  return { slot: contractSlot(testGeminiSlot(server), () => scene), server, select: value => { scene = value; } };
}
