// soft hearts gem (2026-11-29): the direct Gemini API block's own behaviour, on local stand-in servers only (no real Google endpoint, no
// real key). The two socket contracts (tests/chat-slot-contract.test.ts, tests/chat-engine-contract.test.ts) cover the board around it;
// here: the request (no tools, reasoning_effort, the Bearer key, usage asked), thought never spoken, tool calls stop the turn, every failure
// classified in plain words, stopping part way, usage, pictures, and the key never riding in anything but the request header.
import assert from 'node:assert/strict';
import test from 'node:test';
import { guardLine } from '../electron/brain/chat-slot/board';
import type { ChatTurnSink } from '../electron/brain/chat-slot/contract';
import { ChatSlotFailureError, runOneTurn } from '../electron/brain/chat-slot/one-turn';
import { geminiRequestModel } from '../electron/brain/chat-slot/gemini/models';
import { failureOfStatus, GEMINI_REGION, readEvent, requestBody, usageOf } from '../electron/brain/chat-slot/gemini/protocol';
import { chunk, DAILY_QUOTA, FAKE_GEMINI_KEY, GEMINI_USAGE, GeminiServer, sse, testGeminiSlot } from './helpers/gem-gemini-world';

const TURN = { model: 'gemini-4-hydrogen-low', systemPrompt: '系统提示词' };
const signal = () => new AbortController().signal;
const until = async (check: () => boolean, what: string) => {
  const start = Date.now();
  while (!check()) { if (Date.now() - start > 5_000) assert.fail(`waited for ${what}`); await new Promise(resolve => setTimeout(resolve, 2)); }
};
const failure = (check: (error: ChatSlotFailureError) => void) => (error: unknown) => { assert.ok(error instanceof ChatSlotFailureError, String(error)); check(error); return true; };

test('正常一轮：请求不带 tools，思考档位 low，带上用量请求，Key 只在 Authorization 里；思考的字一个都不出', async () => {
  const server = await GeminiServer.start((_body, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    // Every place thought could appear: a reasoning field, a thought flag, Google's extra_content, a whole thought-only chunk.
    res.write(`data: ${JSON.stringify(chunk({ role: 'assistant', reasoning_content: '先想一下', reasoning: '想', extra_content: { google: { thought: true, text: '想法' } } }))}\n\n`);
    res.write(`data: ${JSON.stringify(chunk({ content: '这是思考', thought: true }))}\n\n`);
    res.write(': keep-alive\n\n');
    res.write(`data: ${JSON.stringify(chunk({ content: '你好，' }))}\n\n`);
    res.write(`data: ${JSON.stringify(chunk({ content: '在呢。' }, 'stop'))}\n\n`);
    res.write(`data: ${JSON.stringify({ id: 'c', object: 'chat.completion.chunk', choices: [], usage: GEMINI_USAGE })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  });
  try {
    const shown: string[] = [];
    const result = await runOneTurn(testGeminiSlot(server), TURN, () => ({ text: '你好' }), signal(), text => shown.push(text));
    assert.deepEqual(shown, ['你好，', '在呢。'], 'only delta.content is speech');
    assert.equal(result.output, '你好，在呢。');
    assert.deepEqual(result.usage, { inputTokens: 40, outputTokens: 9, cacheWriteTokens: null, cacheReadTokens: 80, costUsd: null });
    const request = server.requests[0];
    assert.equal(JSON.stringify(request).includes('"tools"'), false, 'no tools field at any depth');
    assert.equal('tool_choice' in request || 'functions' in request, false);
    assert.equal(request.model, 'gemini-3.5-flash-lite', 'the app asks for the chat agent\'s default: this route\'s own default answers');
    assert.equal(request.reasoning_effort, 'low', 'chat thinks at the lowest level every offered model allows');
    assert.equal(request.stream, true);
    assert.deepEqual(request.stream_options, { include_usage: true });
    assert.equal('extra_content' in request, false, 'no thought summaries are asked for');
    assert.deepEqual(request.messages.map((message: { role: string }) => message.role), ['system', 'user']);
    assert.equal(request.messages[0].content, '系统提示词');
    assert.equal(server.headers[0].authorization, `Bearer ${FAKE_GEMINI_KEY}`);
    assert.equal(JSON.stringify(request).includes(FAKE_GEMINI_KEY), false, 'the key is in the header only, never the body');
  } finally { await server.close(); }
});

test('型号：没选过型号就是密钥路线自己的默认（3.5 Flash-Lite），明选的 hydrogen 三档和 agy 那边一样；调用方明说的档位优先，旧说法也认', () => {
  const lite = { model: 'gemini-3.5-flash-lite', effort: 'low' };
  assert.deepEqual(geminiRequestModel('gemini-4-hydrogen-low'), lite, 'an unset chat model arrives as the chat agent\'s default');
  assert.deepEqual(geminiRequestModel('gemini-4-hydrogen'), { model: 'gemini-4-hydrogen', effort: 'low' }, 'hydrogen low, chosen');
  assert.deepEqual(geminiRequestModel('gemini-4-hydrogen-medium'), { model: 'gemini-4-hydrogen', effort: 'medium' });
  assert.deepEqual(geminiRequestModel('gemini-4-hydrogen-high'), { model: 'gemini-4-hydrogen', effort: 'high' });
  assert.deepEqual(geminiRequestModel(''), lite, 'empty (follow the default) is the chat model');
  assert.deepEqual(geminiRequestModel('sonnet'), lite, 'a Claude edition name is the chat model');
  assert.deepEqual(geminiRequestModel('haiku'), lite, 'the small alias is the small model');
  assert.deepEqual(geminiRequestModel('gemini-high'), { model: 'gemini-4-hydrogen', effort: 'high' }, 'the gem clone\'s level token');
  assert.deepEqual(geminiRequestModel('gemini-4-hydrogen', 'high'), { model: 'gemini-4-hydrogen', effort: 'high' }, 'the caller\'s explicit effort');
  assert.deepEqual(geminiRequestModel('gemini-4-hydrogen-low', 'high'), { model: 'gemini-3.5-flash-lite', effort: 'high' }, 'and on the default');
  assert.equal(requestBody({ model: 'm', effort: 'medium', systemPrompt: 's', messages: [] }).reasoning_effort, 'medium');
});

test('思考字段永远不当成话：readEvent 只认 delta.content', () => {
  for (const delta of [{ reasoning_content: '想' }, { reasoning: '想' }, { thought: '想' }, { thinking: '想' }, { extra_content: { google: { thought: true } } }, { content: '想', thought: true }]) {
    assert.equal(readEvent(chunk(delta))?.delta, undefined, JSON.stringify(delta));
  }
  assert.equal(readEvent(chunk({ content: '说' }))?.delta, '说');
});

test('工具调用如实报出来：tool_calls、finish_reason=tool_calls 或 function_call，按安全停止结束，只留工具之前的字', async () => {
  const tails = {
    delta: [chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'shell', arguments: '{}' } }] })],
    finish: [chunk({}, 'tool_calls')],
    legacy: [chunk({ function_call: { name: 'shell', arguments: '{}' } })],
  };
  for (const [mode, tail] of Object.entries(tails)) {
    const server = await GeminiServer.start((_body, res) => sse(res, [chunk({ content: '先说' }), ...tail, chunk({ content: '工具之后' }), '[DONE]']));
    try {
      const shown: string[] = [];
      await assert.rejects(runOneTurn(testGeminiSlot(server), TURN, () => ({ text: '你好' }), signal(), text => shown.push(text)), failure(error => {
        assert.equal(error.unsafe, true, mode);
        assert.equal(error.failureKind, 'other');
      }));
      assert.deepEqual(shown, ['先说'], mode);
    } finally { await server.close(); }
  }
});

test('失败分类：401/403 Key、400 里说 Key 不对也是 Key、地区不支持、429 太频繁或每天额度、404 型号、5xx 和 408 网络；都是中文', async () => {
  const cases: [number, string, string, RegExp][] = [
    [401, 'Unauthorized', 'login-expired', /API Key/],
    [403, 'PERMISSION_DENIED', 'login-expired', /API Key/],
    [400, 'API key not valid. Please pass a valid API key.', 'login-expired', /API Key/],
    [400, 'User location is not supported for the API use.', 'other', /地区/],
    [429, 'Resource has been exhausted (e.g. check quota). GenerateRequestsPerMinutePerProjectPerModel-FreeTier', 'rate-limited', /太频繁/],
    [429, DAILY_QUOTA.error.message, 'quota', /额度/],
    [404, 'models/gemini-x is not found', 'not-found', /模型/],
    [500, 'Internal error', 'network', /连不上|服务器/],
    // Google's own answers on this endpoint, real calls 2026-11-29 (a wrong key; the model too busy).
    [400, 'Invalid Auth key.', 'login-expired', /API Key/],
    [503, 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.', 'rate-limited', /太忙/],
    [503, 'The model is overloaded.', 'rate-limited', /太忙/],
    [503, 'upstream connect error', 'network', /连不上|服务器/],
    [408, 'timeout', 'network', /连不上|服务器/],
    [400, 'Invalid JSON payload', 'other', /没有接受/],
  ];
  for (const [status, said, kind, words] of cases) {
    const server = await GeminiServer.start((_body, res) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify([{ error: { code: status, message: said } }])); });
    try {
      await assert.rejects(runOneTurn(testGeminiSlot(server), TURN, () => ({ text: '你好' }), signal(), () => {}), failure(error => {
        assert.equal(error.failureKind, kind, `HTTP ${status} ${said}`);
        assert.match(error.message, words, `HTTP ${status}`);
        assert.match(error.message, /[一-鿿]/u, 'plain Chinese words');
      }));
    } finally { await server.close(); }
  }
  assert.equal(failureOfStatus(400, 'User location is not supported for the API use.').message, GEMINI_REGION);
  assert.equal(failureOfStatus(400, 'blocked for SAFETY').incident, 'refusal');
});

test('网络断了：连不上就按网络失败结束；流里的 RESOURCE_EXHAUSTED 是额度', async () => {
  const slot = testGeminiSlot({ url: 'http://127.0.0.1:9/v1beta/openai/chat/completions' } as GeminiServer);
  await assert.rejects(runOneTurn(slot, TURN, () => ({ text: '你好' }), signal(), () => {}), failure(error => assert.equal(error.failureKind, 'network')));
  assert.equal(readEvent([{ error: { code: 429, message: 'quota per day', status: 'RESOURCE_EXHAUSTED' } }])?.failure?.kind, 'quota', 'Google\'s array form');
  assert.equal(readEvent({ error: { message: 'Resource exhausted', status: 'RESOURCE_EXHAUSTED' } })?.failure?.kind, 'rate-limited');
});

test('没有 Key 就不发请求，按 Key 失败结束', async () => {
  const server = await GeminiServer.start((_body, res) => sse(res, [chunk({ content: '不该来' }), '[DONE]']));
  try {
    await assert.rejects(runOneTurn(testGeminiSlot(server, { apiKey: () => null }), TURN, () => ({ text: '你好' }), signal(), () => {}),
      failure(error => assert.equal(error.failureKind, 'login-expired')));
    assert.deepEqual(server.requests, [], 'nothing was sent');
  } finally { await server.close(); }
});

test('Key 不出现在任何失败里，服务器把它原样回显也一样', async () => {
  const echo = await GeminiServer.start((_body, res, req) => { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: `bad key ${String(req.headers.authorization)}` } })); });
  try {
    await assert.rejects(runOneTurn(testGeminiSlot(echo), TURN, () => ({ text: '你好' }), signal(), () => {}), failure(error => {
      assert.equal(error.failureKind, 'login-expired');
      assert.ok(error.detail.includes('[已隐去]'), 'the echo was there and is hidden');
      assert.equal([error.message, error.detail, JSON.stringify(error)].join(' ').includes(FAKE_GEMINI_KEY), false);
    }));
  } finally { await echo.close(); }
  const midway = await GeminiServer.start((_body, res, req) => sse(res, [chunk({ content: '先' }), { error: { code: 500, message: `echo ${String(req.headers.authorization)}` } }]));
  try {
    const ends: unknown[] = [];
    const line = await testGeminiSlot(midway).open(TURN);
    await new Promise<void>(resolve => line.send({ text: '你好' }, { report: () => {}, answered: () => {}, delta: () => {}, toolWanted: () => {}, end: end => { ends.push(end); resolve(); } }, signal()));
    assert.equal(JSON.stringify(ends).includes(FAKE_GEMINI_KEY), false, 'the sink never sees the key');
  } finally { await midway.close(); }
});

test('中途停：断开这次请求，已说的留着，这一轮按停下结束，用量不知道', async () => {
  let aborted = false;
  const server = await GeminiServer.start((_body, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify(chunk({ role: 'assistant', content: '' }))}\n\n`);
    res.write(`data: ${JSON.stringify(chunk({ content: '先说' }))}\n\n`);
    res.on('close', () => { aborted = true; });
  });
  try {
    const slot = testGeminiSlot(server);
    const conversation = guardLine(slot, await slot.open(TURN));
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

test('用户停下（信号）：请求断开，什么都不再交出来', async () => {
  let aborted = false;
  const server = await GeminiServer.start((_body, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify(chunk({ content: '先说' }))}\n\n`);
    res.on('close', () => { aborted = true; });
  });
  try {
    const controller = new AbortController();
    const shown: string[] = [];
    const turn = runOneTurn(testGeminiSlot(server), TURN, () => ({ text: '你好' }), controller.signal, text => { shown.push(text); controller.abort(new Error('用户停下了')); });
    await assert.rejects(turn);
    await until(() => aborted, 'the request to be aborted');
    assert.deepEqual(shown, ['先说']);
  } finally { await server.close(); }
});

test('流没有 [DONE] 不算完成；被安全过滤且没有字时按拒绝结束（OpenAI 的词和 Google 自己的词）', async () => {
  const cut = await GeminiServer.start((_body, res) => { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(`data: ${JSON.stringify(chunk({ content: '说到一半' }))}\n\n`); res.end(); });
  try {
    await assert.rejects(runOneTurn(testGeminiSlot(cut), TURN, () => ({ text: '你好' }), signal(), () => {}), failure(error => assert.equal(error.failureKind, 'network')));
  } finally { await cut.close(); }
  for (const reason of ['content_filter', 'SAFETY']) {
    const filtered = await GeminiServer.start((_body, res) => sse(res, [chunk({ role: 'assistant', content: '' }), chunk({}, reason), '[DONE]']));
    try {
      await assert.rejects(runOneTurn(testGeminiSlot(filtered), TURN, () => ({ text: '你好' }), signal(), () => {}), failure(error => {
        assert.equal(error.failureKind, 'other');
        assert.equal(error.incident, 'refusal', reason);
      }));
    } finally { await filtered.close(); }
  }
});

test('看图：图片按 image_url 的 data URL 放进 user 内容', async () => {
  const server = await GeminiServer.start((_body, res) => sse(res, [chunk({ content: '看见' }, 'stop'), '[DONE]']));
  try {
    const image = 'data:image/png;base64,AAAA';
    await runOneTurn(testGeminiSlot(server), TURN, () => ({ text: '看看', images: [image] }), signal(), () => {});
    const content = server.requests[0].messages[1].content;
    assert.ok(Array.isArray(content));
    assert.deepEqual(content[0], { type: 'text', text: '看看' });
    assert.deepEqual(content[1], { type: 'image_url', image_url: { url: image } });
  } finally { await server.close(); }
});

test('用量：只认流里给的数字，缺的是 null 不是 0；没有花费', () => {
  assert.deepEqual(usageOf({ prompt_tokens: 10, completion_tokens: 2 }), { inputTokens: 10, outputTokens: 2, cacheWriteTokens: null, cacheReadTokens: null, costUsd: null });
  assert.deepEqual(usageOf({ prompt_tokens: 10, prompt_tokens_details: { cached_tokens: 4 } }), { inputTokens: 6, outputTokens: null, cacheWriteTokens: null, cacheReadTokens: 4, costUsd: null });
  // A real hydrogen answer (2026-11-29): the thought tokens are only in the total, and they are charged as output.
  assert.equal(usageOf({ prompt_tokens: 60, completion_tokens: 19, total_tokens: 337 })?.outputTokens, 277);
  assert.equal(usageOf({ prompt_tokens: 24, completion_tokens: 43, total_tokens: 67 })?.outputTokens, 43);
  assert.equal(usageOf({}), null);
  assert.equal(usageOf(null), null);
});

test('板子收尾时，实现不再往 sink 里送任何东西', async () => {
  const server = await GeminiServer.start((_body, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write(`data: ${JSON.stringify(chunk({ content: '先说' }))}\n\n`);
    setTimeout(() => { try { res.write(`data: ${JSON.stringify(chunk({ content: '迟到' }))}\n\n`); res.end(); } catch { /* closed */ } }, 30);
  });
  try {
    const line = await testGeminiSlot(server).open(TURN);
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
