// soft hearts open (I-246 step 7, 11-28 rework): a stand-in for `codex app-server` (JSON-RPC over stdio, one JSON object per line), the
// shape codex-cli 0.167.0-alpha.3.2 has (its own `app-server generate-json-schema`, read locally in an empty CODEX_HOME). Shared by the
// in-process stand-in (tests/helpers/open-fake-codex.ts) and the real stand-in program (scripts/editions/open/fake-codex.mjs, used by
// the process-tree test, the packaged smoke and the first-character measure). No network, no login, no real Codex.
//
// What it plays:
//   initialize / initialized, config/read (the MCP servers "the user's config" lists), thread/start (an ephemeral thread; every listed MCP
//   server the thread's config does not turn off "starts": mcpServer/startupStatus/updated), turn/start (a scene, picked by `场景:<scene>`
//   in the turn's text, else by `next`), turn/interrupt, thread/unsubscribe. Any other method is answered with an error and recorded
//   (`forbidden`): the block must never ask for one.
//   A model in `refuse` fails every turn that runs on it before any text (model not available, usage limit, too many requests).
// Timing (all optional, milliseconds): bootMs before the first answer of a process, threadMs per thread/start, connectMs the first time a
// thread talks to "the server" (a warm thread already paid it), ttftMs from turn/start to the first text.

export const SCENE = '场景:';
const sleep = ms => (ms > 0 ? new Promise(resolve => setTimeout(resolve, ms)) : new Promise(resolve => setImmediate(resolve)));

const FAILURES = {
  model: { message: "The 'gpt-6.2-sol' model is not supported when using Codex with a ChatGPT account.", codexErrorInfo: 'modelNotFound' },
  quota: { message: "You've hit your usage limit. Upgrade to Plus to continue using Codex.", codexErrorInfo: 'usageLimitExceeded' },
  rate: { message: 'exceeded retry limit, last status: 429 Too Many Requests', codexErrorInfo: 'rateLimitExceeded' },
  login: { message: 'unexpected status 401 Unauthorized: Your session has expired, please run codex login', codexErrorInfo: 'unauthorized' },
  network: { message: 'stream disconnected before completion: error sending request for url', codexErrorInfo: { httpConnectionFailed: { httpStatusCode: null } } },
};
const TOOL_ITEMS = { 'wants-tool': 'commandExecution', file_change: 'fileChange', mcp_tool_call: 'mcpToolCall', web_search: 'webSearch', plan: 'plan', collab: 'collabAgentToolCall', dynamic: 'dynamicToolCall', image: 'imageGeneration' };

/**
 * One fake app-server. `send(object)` writes a line to the client. Returns { receive(line), state }. `options`:
 *   reply: fixed pieces for an ordinary answer; mcp: server names config/read lists; agentsMd: whether a global AGENTS.md is "in" CODEX_HOME; codexHome; refuse: { model: kind };
 *   next: scene when the turn names none; gate(): a promise a 'slow' scene waits on; ignoreInterrupt: a turn never stops when asked
 *   (the block must then end the process tree); ignoreMcpOff: a listed MCP server starts even when the thread turns it off; timing;
 *   sceneFor(text): the scene for a turn whose text names none (null: `next`); observe: { started(turn), replied(turn), interrupted(turn) },
 *   told of every turn as it starts, completes with an answer, or is asked to stop (the smoke's log, the pretrial's relay); answer(turn, io):
 *   an ordinary turn's words come from the caller (the pretrial's runner): io.delta(text), io.done(), io.fail(message).
 */
export function fakeAppServer(send, options = {}) {
  const timing = options.timing ?? {};
  const state = { methods: [], forbidden: [], answers: [], threads: new Map(), turns: 0, booted: false, initialized: false, unsubscribed: [], interrupts: 0, threadStarts: [], turnStarts: [] };
  const turns = new Map();
  let threadCount = 0, turnCount = 0, serverRequest = 0;
  const boot = (async () => { await sleep(timing.bootMs ?? 0); state.booted = true; })();
  const notify = (method, params) => send({ method, params });
  const respond = (id, result) => send({ id, result });
  const fail = (id, message) => send({ id, error: { code: -32601, message } });

  async function threadStart(id, params) {
    state.threadStarts.push(params);
    await sleep(timing.threadMs ?? 0);
    const threadId = `thread-${++threadCount}`;
    const offs = params?.config?.mcp_servers ?? {};
    const thread = { id: threadId, model: params?.model ?? 'gpt-6-luna', params, warm: false };
    state.threads.set(threadId, thread);
    respond(id, {
      thread: { id: threadId, ephemeral: params?.ephemeral === true, path: params?.ephemeral === true ? null : `D:\\homes\\one\\.codex\\sessions\\${threadId}.jsonl`, status: { type: 'idle' }, turns: [] },
      model: thread.model, modelProvider: params?.modelProvider ?? 'openai', cwd: params?.cwd ?? null,
      instructionSources: options.agentsMd ? [`${options.codexHome ?? 'D:\\homes\\one\\.codex'}\\AGENTS.md`] : [],
      approvalPolicy: params?.approvalPolicy ?? 'on-request', approvalsReviewer: 'user',
      sandbox: params?.sandbox === 'read-only' ? { type: 'readOnly', networkAccess: false } : { type: 'workspaceWrite', networkAccess: false },
      reasoningEffort: null,
    });
    notify('thread/started', { thread: { id: threadId } });
    for (const name of options.mcp ?? []) {
      if (offs[name]?.enabled === false && !options.ignoreMcpOff) continue;
      notify('mcpServer/startupStatus/updated', { threadId, name, status: 'starting', error: null });
    }
    // The first contact with the model's server (a websocket in the real one) is made when the thread starts: a warm thread paid it.
    (async () => { await sleep(timing.connectMs ?? 0); thread.warm = true; })();
  }

  function turnStart(id, params) {
    const thread = state.threads.get(params?.threadId);
    if (!thread) { send({ id, error: { code: -32600, message: 'thread not found' } }); return; }
    state.turnStarts.push(params);
    const turnId = `turn-${++turnCount}`;
    state.turns++;
    const text = (params.input ?? []).filter(item => item?.type === 'text').map(item => item.text).join('\n');
    const at = options.answer ? -1 : text.lastIndexOf(SCENE); // a caller that answers gets every turn (no scene from the words)
    const scene = at >= 0 ? text.slice(at + SCENE.length).trim().split(/\s/)[0] : options.sceneFor?.(text) ?? options.next ?? 'echo';
    const model = params.model ?? thread.model;
    const turn = { id: turnId, seq: state.turns, threadId: thread.id, interrupted: false, onInterrupt: null, done: false, model, text, input: params.input };
    turns.set(turnId, turn);
    options.observe?.started?.(turn);
    respond(id, { turn: { id: turnId, status: 'inProgress', items: [] } });
    void play(scene, thread, turn);
  }

  async function play(scene, thread, turn) {
    const t = { threadId: thread.id, turnId: turn.id };
    const n = (method, params = {}) => { if (!turn.done || method === 'turn/completed' || scene === 'ends-twice') notify(method, { ...t, ...params }); };
    const started = () => notify('turn/started', { threadId: thread.id, turn: { id: turn.id, status: 'inProgress', items: [] } });
    const message = (id = 'msg_1') => n('item/started', { item: { type: 'agentMessage', id, text: '' } });
    const delta = (text, id = 'msg_1') => n('item/agentMessage/delta', { itemId: id, delta: text });
    const completeMessage = (text, id = 'msg_1') => n('item/completed', { item: { type: 'agentMessage', id, text } });
    const usage = () => n('thread/tokenUsage/updated', { tokenUsage: { last: { inputTokens: 16066, cachedInputTokens: 15000, cacheWriteInputTokens: 0, outputTokens: 5, reasoningOutputTokens: 0, totalTokens: 16071 }, total: {} } });
    const completed = (status = 'completed', error = null) => {
      const first = !turn.done;
      n('turn/completed', { turn: { id: turn.id, status, error, items: [] } }); turn.done = true;
      if (first && status === 'completed') options.observe?.replied?.(turn);
      // The limits message the real server sends after a turn carries the plan again (an upgrade shows up here).
      if (options.planAfterTurn) notify('account/rateLimits/updated', { rateLimits: { limitId: 'codex', primary: { usedPercent: 3, windowDurationMins: 300 }, planType: options.planAfterTurn } });
    };
    const failWith = kind => { const error = FAILURES[kind]; n('error', { error, willRetry: false }); completed('failed', error); };
    const tick = () => sleep(0);
    await sleep((thread.warm ? 0 : timing.connectMs ?? 0) + (timing.ttftMs ?? 0));
    thread.warm = true;
    const refused = options.refuse?.[turn.model];
    if (refused) { started(); failWith(refused); return; }
    turn.onInterrupt = () => completed('interrupted');
    switch (scene) {
      case 'reply':
        started(); n('item/started', { item: { type: 'reasoning', id: 'r_1' } }); message(); await tick();
        delta('你好，'); await tick(); delta('在呢。'); completeMessage('你好，在呢。'); usage(); completed(); return;
      case 'slow':
        started(); n('item/started', { item: { type: 'reasoning', id: 'r_1' } }); await (options.gate?.() ?? tick());
        message(); delta('慢慢'); completeMessage('慢慢'); usage(); completed(); return;
      case 'silent': return;
      case 'wait': started(); return; // no word until it is stopped (the smoke's held turn)
      case 'fixed': // the fixed pieces, whatever the turn's words say (the smoke's chat turns: her prompt mentions JSON too)
        started(); message(); await tick();
        for (const piece of options.reply ?? []) { delta(piece); await tick(); }
        completeMessage((options.reply ?? []).join('')); usage(); completed(); return;
      case 'held': started(); message(); delta('先说'); return;
      case 'fails-midway': started(); message(); delta('说到一半'); await tick(); failWith('quota'); return;
      case 'tools-at-start': case 'no-start-report':
        started(); message(); delta('不该出来'); completeMessage('不该出来'); usage(); completed(); return;
      case 'ends-twice':
        started(); message(); delta('一次'); completeMessage('一次'); usage(); completed(); await tick();
        message('msg_9'); delta('两次', 'msg_9'); completed(); return;
      case 'late-after-stop':
        started(); message(); delta('先说');
        turn.onInterrupt = () => { delta('迟到的字'); completeMessage('先说迟到的字'); completed(); };
        return;
      case 'usage-late': started(); message(); delta('好'); completeMessage('好'); completed(); notify('thread/tokenUsage/updated', { ...t, tokenUsage: { last: { inputTokens: 300, cachedInputTokens: 100, outputTokens: 2 } } }); return;
      case 'empty': started(); n('item/started', { item: { type: 'reasoning', id: 'r_1' } }); await tick(); usage(); completed(); return;
      case 'login': case 'model': case 'network': case 'rate': case 'quota': started(); failWith(scene); return;
      case 'approval': {
        started(); message(); delta('先说'); await tick();
        const requestId = `srv-${++serverRequest}`;
        send({ id: requestId, method: 'item/commandExecution/requestApproval', params: { ...t, itemId: 'cmd_1', command: 'dir' } });
        await tick(); await tick();
        if (!turn.interrupted) { delta('后面'); completeMessage('先说后面'); usage(); completed(); }
        return;
      }
      case 'mcp-late':
        started(); message(); delta('先说'); await tick();
        notify('mcpServer/startupStatus/updated', { threadId: thread.id, name: 'late-server', status: 'starting', error: null });
        await tick();
        if (!turn.interrupted) { delta('后面'); completeMessage('先说后面'); usage(); completed(); }
        return;
      default: {
        if (TOOL_ITEMS[scene]) {
          started(); message(); delta('先说'); await tick();
          n('item/started', { item: { type: TOOL_ITEMS[scene], id: 'item_2', status: 'inProgress' } }); await tick();
          if (!turn.interrupted) { delta('后面'); completeMessage('先说后面'); usage(); completed(); }
          return;
        }
        if (options.answer) {
          // The caller answers (the pretrial's runner): the message item opens with the first piece.
          started();
          let opened = false, said = '';
          options.answer(turn, {
            delta: text => { if (turn.done || !text) return; if (!opened) { opened = true; message(); } said += text; delta(text); },
            done: () => { if (turn.done) return; if (!opened) { opened = true; message(); } completeMessage(said); usage(); completed(); },
            fail: text => { if (turn.done) return; const error = { message: String(text || 'synthetic failure').slice(0, 2000), codexErrorInfo: 'other' }; n('error', { error, willRetry: false }); completed('failed', error); },
          });
          return;
        }
        // An ordinary answer: the fixed pieces when it was given some (the packaged smoke), else the end of the turn's own text, or one
        // JSON object when the prompt asks for one (a small call).
        if (options.reply?.length && !/JSON/.test(turn.text)) {
          started(); message(); await tick();
          for (const piece of options.reply) { delta(piece); await tick(); }
          completeMessage(options.reply.join('')); usage(); completed(); return;
        }
        const answer = /JSON/.test(turn.text) ? '{"ok":true}' : `收到：${turn.text.trim().slice(-12)}`;
        started(); n('item/started', { item: { type: 'reasoning', id: 'r_1' } }); message(); await tick();
        delta(answer.slice(0, 4)); await tick(); delta(answer.slice(4)); completeMessage(answer); usage(); completed(); return;
      }
    }
  }

  async function receive(line) {
    let message;
    try { message = JSON.parse(line); } catch { return; }
    await boot;
    if (message.method === undefined && message.id !== undefined) { state.answers.push(message); return; }
    if (typeof message.method !== 'string') return;
    state.methods.push(message.method);
    if (message.id === undefined) {
      if (message.method === 'initialized') {
        state.initialized = true;
        // The account's plan, said on its own after the login is read (the real server does: account/updated { authMode, planType }).
        if (options.planType) notify('account/updated', { authMode: 'chatgpt', planType: options.planType });
      }
      return;
    }
    const { id, method, params } = message;
    switch (method) {
      case 'initialize': respond(id, { userAgent: 'fake/0.167.0', codexHome: options.codexHome ?? 'D:\\homes\\one\\.codex', platformFamily: 'windows', platformOs: 'windows' }); return;
      case 'config/read': respond(id, { config: { mcp_servers: Object.fromEntries((options.mcp ?? []).map(name => [name, { command: 'x', args: [], enabled: true }])) } }); return;
      case 'thread/start': await threadStart(id, params); return;
      case 'turn/start': turnStart(id, params); return;
      case 'turn/interrupt': {
        state.interrupts++;
        respond(id, {});
        const turn = turns.get(params?.turnId);
        if (turn && !turn.done) options.observe?.interrupted?.(turn);
        if (turn && !turn.done && !options.ignoreInterrupt) { turn.interrupted = true; const late = turn.onInterrupt; turn.onInterrupt = null; late?.(); }
        return;
      }
      case 'thread/unsubscribe': state.unsubscribed.push(params?.threadId); respond(id, { status: 'unsubscribed' }); return;
      default: state.forbidden.push(method); fail(id, `method not allowed in this stand-in: ${method}`);
    }
  }
  return { receive, state, setNext: scene => { options.next = scene; }, options };
}
