// deep edition, the direct fallback (first written by DeepSeek, C-436; moved onto main's key entry): the DeepSeek direct block's own behaviour, on local stand-in servers only (no real DeepSeek endpoint, no key from the user).
// The two socket contracts (tests/chat-slot-contract.test.ts, tests/chat-engine-contract.test.ts) cover the board around it; here:
// streaming, reasoning hidden, tool calls reported, the D-017 status table, stopping part way, usage, pictures, the small-call's
// thinking switch, and the key staying in the main process.
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import test from 'node:test';
import { guardLine } from '../electron/brain/chat-slot/board';
import type { ChatTurnSink } from '../electron/brain/chat-slot/contract';
import { createDeepSeekChatSlot } from '../electron/brain/chat-slot/deepseek/slot';
import { environmentAgentKey } from '../electron/brain/agent-key';
import { ChatSlotFailureError, runOneTurn } from '../electron/brain/chat-slot/one-turn';

const MODEL = 'deepseek-flash';
const TURN = { model: MODEL, systemPrompt: '系统提示词' };
const signal = () => new AbortController().signal;
const until = async (check: () => boolean, what: string) => {
  const start = Date.now();
  while (!check()) { if (Date.now() - start > 5_000) assert.fail(`waited for ${what}`); await new Promise(resolve => setTimeout(resolve, 2)); }
};

interface TestServer { url: string; requests: Record<string, any>[]; close(): Promise<void> }
async function start(handler: (body: Record<string, any>, res: ServerResponse, req: IncomingMessage) => void): Promise<TestServer> {
  const requests: Record<string, any>[] = [];
  const server: Server = createServer(async (req, res) => {
    const body = await new Promise<string>(resolve => { let data = ''; req.setEncoding('utf8'); req.on('data', part => { data += part; }); req.on('end', () => resolve(data)); });
    const parsed = body ? JSON.parse(body) : {};
    requests.push(parsed);
    handler(parsed, res, req);
  });
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => resolve()); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('no port');
  return { url: `http://127.0.0.1:${address.port}/chat/completions`, requests,
    close: async () => { server.closeAllConnections?.(); await new Promise<void>(resolve => server.close(() => resolve())); } };
}

function sse(res: ServerResponse, data: unknown[]): void {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache' });
  for (const item of data) res.write(`data: ${typeof item === 'string' ? item : JSON.stringify(item)}\n\n`);
  res.end();
}
const chunk = (delta: Record<string, unknown>, finish: string | null = null, usage?: Record<string, unknown>) =>
  ({ id: 'c', object: 'chat.completion.chunk', model: MODEL, choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) });
const USAGE = { prompt_tokens: 100, completion_tokens: 7, prompt_cache_hit_tokens: 60, prompt_cache_miss_tokens: 40 };

test('正常一轮：请求里没有 tools 字段，正文一段段到，思考不出现在字里，用量按契约换算', async () => {
  const server = await start((_body, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: {"choices":[{"index":0,"delta":{"role":"assistant","reasoning_content":"先想一下"}}]}\n\n');
    res.write(': keep-alive\n\n');
    res.write(`data: ${JSON.stringify(chunk({ content: '你好，' }))}\n\n`);
    res.write(`data: ${JSON.stringify(chunk({ content: '在呢。' }))}\n\n`);
    res.write(`data: ${JSON.stringify(chunk({}, 'stop', USAGE))}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  });
  try {
    const slot = createDeepSeekChatSlot({ endpoint: server.url, apiKey: () => 'sk-test' });
    const shown: string[] = [];
    const result = await runOneTurn(slot, TURN, () => ({ text: '你好' }), signal(), text => shown.push(text));
    assert.deepEqual(shown, ['你好，', '在呢。'], 'reasoning_content is never a delta');
    assert.equal(result.output, '你好，在呢。');
    assert.equal(result.stopped, false);
    assert.deepEqual(result.usage, { inputTokens: 40, outputTokens: 7, cacheWriteTokens: null, cacheReadTokens: 60, costUsd: null });
    const request = server.requests[0];
    assert.equal('tools' in request, false, 'a direct chat sends no tools field');
    assert.equal(request.stream, true);
    assert.equal(request.model, MODEL);
    assert.deepEqual(request.messages.map((message: { role: string }) => message.role), ['system', 'user']);
    assert.equal(request.messages[1].content, '你好');
  } finally { await server.close(); }
});

test('工具调用如实报出来：delta.tool_calls 或 finish_reason=tool_calls，板子按安全停止结束，只留工具之前的字', async () => {
  for (const mode of ['delta', 'finish'] as const) {
    const server = await start((_body, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify(chunk({ content: '先说' }))}\n\n`);
      if (mode === 'delta') res.write(`data: ${JSON.stringify(chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'shell', arguments: '{}' } }] }))}\n\n`);
      else res.write(`data: ${JSON.stringify(chunk({}, 'tool_calls'))}\n\n`);
      res.write('data: [DONE]\n\n'); res.end();
    });
    try {
      const slot = createDeepSeekChatSlot({ endpoint: server.url, apiKey: () => 'sk-test' });
      const shown: string[] = [];
      await assert.rejects(runOneTurn(slot, TURN, () => ({ text: '你好' }), signal(), text => shown.push(text)), (error: unknown) => {
        assert.ok(error instanceof ChatSlotFailureError);
        assert.equal(error.unsafe, true, mode);
        assert.equal(error.failureKind, 'other');
        return true;
      });
      assert.deepEqual(shown, ['先说'], mode);
    } finally { await server.close(); }
  }
});

test('D-017 的状态码表：401 登录、402 额度、429 忙、5xx 和 408 网络、400/422 其他；失败不带密钥', async () => {
  const cases: [number, string][] = [[401, 'login-expired'], [402, 'quota'], [429, 'rate-limited'], [408, 'network'], [500, 'network'], [503, 'network'],
    [400, 'other'], [422, 'other'], [403, 'other'], [404, 'other']];
  for (const [status, kind] of cases) {
    const server = await start((_body, res) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: `gateway said ${status}`, apiKey: 'sk-test' } })); });
    try {
      const slot = createDeepSeekChatSlot({ endpoint: server.url, apiKey: () => 'sk-test' });
      await assert.rejects(runOneTurn(slot, TURN, () => ({ text: '你好' }), signal(), () => {}), (error: unknown) => {
        assert.ok(error instanceof ChatSlotFailureError);
        assert.equal(error.failureKind, kind, `HTTP ${status}`);
        assert.ok(!JSON.stringify(error).includes('sk-test'), 'the key never rides in a failure');
        return true;
      });
    } finally { await server.close(); }
  }
});

test('没有 Key 就不发请求，按登录/密钥失败结束；环境变量是主进程的测试入口', async () => {
  const server = await start((_body, res) => sse(res, [chunk({ content: '不该来' }), '[DONE]']));
  try {
    const slot = createDeepSeekChatSlot({ endpoint: server.url, apiKey: () => null });
    await assert.rejects(runOneTurn(slot, TURN, () => ({ text: '你好' }), signal(), () => {}), (error: unknown) => {
      assert.ok(error instanceof ChatSlotFailureError);
      assert.equal(error.failureKind, 'login-expired');
      return true;
    });
    assert.deepEqual(server.requests, [], 'nothing was sent');
    // The shared key entry reads the development run's SOFT_HEARTS_DEEPSEEK_API_KEY for the agent `deepseek` (never the user's
    // general DEEPSEEK_API_KEY, 2026-11-29), never in a packaged app.
    assert.equal(environmentAgentKey('deepseek', { SOFT_HEARTS_DEEPSEEK_API_KEY: '  sk-env  ' }, false), 'sk-env');
    assert.equal(environmentAgentKey('deepseek', { DEEPSEEK_API_KEY: 'sk-set-for-another-tool' }, false), null);
    assert.equal(environmentAgentKey('deepseek', { SOFT_HEARTS_DEEPSEEK_API_KEY: 'sk-env' }, true), null);
    assert.equal(environmentAgentKey('deepseek', {}, false), null);
  } finally { await server.close(); }
});

test('中途停：断开这次请求，已说的留着，这一轮按停下结束，用量不知道', async () => {
  let aborted = false;
  const server = await start((_body, res, req) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify(chunk({ role: 'assistant', content: '' }))}\n\n`);
    res.write(`data: ${JSON.stringify(chunk({ content: '先说' }))}\n\n`);
    res.on('close', () => { aborted = true; });
  });
  try {
    const slot = createDeepSeekChatSlot({ endpoint: server.url, apiKey: () => 'sk-test' });
    const line = await slot.open(TURN);
    const conversation = guardLine(slot, line);
    const shown: string[] = [];
    const turn = conversation.turn({ text: '你好' }, signal(), text => shown.push(text));
    await until(() => shown.length > 0, 'the first piece');
    assert.equal(conversation.stopTurn(), true);
    const end = await turn;
    assert.ok(end.ok && end.stopped);
    assert.equal(end.ok && end.output, '先说');
    assert.ok(end.ok && end.usage === undefined, 'a stopped turn has no usage, not zeros');
    await until(() => aborted, 'the request to be aborted');
    conversation.close();
  } finally { await server.close(); }
});

test('流没有 [DONE] 就不算完成；内容被过滤且没有字时按拒绝结束', async () => {
  const cut = await start((_body, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify(chunk({ content: '说到一半' }))}\n\n`);
    res.end();
  });
  try {
    const slot = createDeepSeekChatSlot({ endpoint: cut.url, apiKey: () => 'sk-test' });
    await assert.rejects(runOneTurn(slot, TURN, () => ({ text: '你好' }), signal(), () => {}), (error: unknown) => {
      assert.ok(error instanceof ChatSlotFailureError);
      assert.equal(error.failureKind, 'network');
      return true;
    });
  } finally { await cut.close(); }
  const filtered = await start((_body, res) => sse(res, [chunk({ role: 'assistant', content: '' }), chunk({}, 'content_filter'), '[DONE]']));
  try {
    const slot = createDeepSeekChatSlot({ endpoint: filtered.url, apiKey: () => 'sk-test' });
    await assert.rejects(runOneTurn(slot, TURN, () => ({ text: '你好' }), signal(), () => {}), (error: unknown) => {
      assert.ok(error instanceof ChatSlotFailureError);
      assert.equal(error.failureKind, 'other');
      assert.equal(error.incident, 'refusal');
      return true;
    });
  } finally { await filtered.close(); }
});

test('看图：图片按 data URL 放进 user 内容的图片块；聊天和小调用都关思考（主人 11-28 定），要开思考得明说', async () => {
  const server = await start((_body, res) => sse(res, [chunk({ role: 'assistant', content: '' }), chunk({ content: '看见' }), chunk({}, 'stop', USAGE), '[DONE]']));
  try {
    const chat = createDeepSeekChatSlot({ endpoint: server.url, apiKey: () => 'sk-test' });
    const image = 'data:image/png;base64,AAAA';
    await runOneTurn(chat, TURN, () => ({ text: '看看', images: [image] }), signal(), () => {});
    const content = server.requests[0].messages[1].content;
    assert.ok(Array.isArray(content));
    assert.deepEqual(content[1], { type: 'image_url', image_url: { url: image } });
    assert.deepEqual(server.requests[0].thinking, { type: 'disabled' }, 'her chat does not think (deep)');
    const thinking = createDeepSeekChatSlot({ endpoint: server.url, apiKey: () => 'sk-test', thinking: 'default' });
    await runOneTurn(thinking, TURN, () => ({ text: '这是开心吗' }), signal(), () => {});
    assert.equal('thinking' in server.requests[1], false, 'only a seam turns the model default back on');
  } finally { await server.close(); }
});

test('板子收尾时，实现不再往 sink 里送任何东西', async () => {
  const server = await start((_body, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify(chunk({ content: '先说' }))}\n\n`);
    setTimeout(() => { try { res.write(`data: ${JSON.stringify(chunk({ content: '迟到' }))}\n\n`); res.end(); } catch { /* closed */ } }, 30);
  });
  try {
    const slot = createDeepSeekChatSlot({ endpoint: server.url, apiKey: () => 'sk-test' });
    const line = await slot.open(TURN);
    const seen: string[] = [];
    let ends = 0;
    const sink: ChatTurnSink = { report: () => {}, answered: () => {}, delta: text => { seen.push(text); }, toolWanted: () => {}, end: () => { ends++; } };
    line.send({ text: '你好' }, sink, signal());
    await until(() => seen.length > 0, 'the first piece');
    line.close();
    const before = seen.join('');
    await new Promise(resolve => setTimeout(resolve, 80));
    assert.equal(seen.join(''), before, 'nothing after close');
    assert.equal(ends, 0, 'close does not invent an end');
  } finally { await server.close(); }
});
