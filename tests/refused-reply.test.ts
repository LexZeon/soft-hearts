// A reply that Claude stops itself (a safety classifier), in the two shapes seen: after words of hers were on screen, and before any.
// Claude Code 2.1.316 asks once more inside the same turn; until 2026-12-23 the app still took that turn for a refusal, and glued the second
// answer to the word the first one broke off at. The stream is the recorded one (tests/fixtures/refused-stream.mjs); the reader, the warm
// process, the one-shot call, the session, the opening gate, the archive and the mood are the real ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ChatAvailability } from '../electron/brain/chat-availability';
import { CLAUDE_REFUSED_MESSAGE, ClaudeStreamReader, streamClaude } from '../electron/brain/claude';
import { observeRefusedTurns, RefusedLegs, lastAnswer, type RefusedTurn } from '../electron/brain/claude-refused-leg';
import { PersistentClaudeChat, type CompanionClaudeTask } from '../electron/brain/claude-session';
import { unknownStreamKind } from '../electron/brain/claude-stream-kinds';
import { ClaudeTurnError } from '../electron/brain/claude-process';
import { CompanionService } from '../electron/brain/companion';
import { herReply } from '../electron/brain/reply-again';
import { LookContinuation } from '../electron/brain/look-continuation';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { claudeSmallCalls } from '../electron/brain/small-call/claude-code';
import { wordsOfRaw } from '../electron/brain/reply-opening';
import { voiceLegTask } from '../electron/voice/voice-leg-task';
import { outageDisplayText } from '../shared/brain/chat-availability';
import { journalBrainReports } from '../electron/wiring/brain-reports-wiring';
import { buildJournalEntry } from '../shared/memory/journal';
import { APP_AGAIN_MARKER, FIXED_OPENING_MARKER } from '../shared/brain/opening-marker';
import { filterSpeechBeats } from '../shared/behaviors/speech-beats/choose';
import { REFUSED_TURNS, refusedTurnEvents } from './fixtures/refused-stream.mjs';

type Name = keyof typeof REFUSED_TURNS;
const WHOLE = '她们会什么我不管，你坐过来，我听你说。';
const TECHNICAL = /API Error|Claude Code|safeguard|classifier|refus|拒绝|sh-open/iu;
const FIXTURE = pathToFileURL(path.resolve('tests/fixtures/refused-stream.mjs')).href;
const persona = '角色名称：小满';

const FAKE = `
import { createInterface } from 'node:readline';
import { appendFileSync } from 'node:fs';
import { REFUSED_TURNS, refusedTurnEvents } from ${JSON.stringify(FIXTURE)};
let turn = 0;
createInterface({ input: process.stdin }).on('line', raw => {
  let message; try { message = JSON.parse(raw); } catch { return; }
  if (message.type !== 'user') return;
  const said = JSON.stringify(message), name = [...said.matchAll(/TURN:([a-z-]+)/g)].at(-1)?.[1] ?? 'ok';
  appendFileSync(process.argv[2], JSON.stringify({ pid: process.pid, name }) + '\\n');
  for (const event of refusedTurnEvents(REFUSED_TURNS[name], ++turn)) process.stdout.write(JSON.stringify(event) + '\\n');
});
`;

async function app(mode: 'persistent' | 'per-message') {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-refused-')), script = path.join(directory, 'fake.mjs'), log = path.join(directory, 'log.jsonl');
  await writeFile(script, FAKE); await writeFile(log, '');
  const service = new CompanionService(directory, () => {});
  service.setReplyOpening('fixed'); // as the app sets it (brain-wiring.ts)
  await service.load();
  await service.context('xiaoman', { kind: 'claude', baseUrl: 'https://refused.invalid/v1', model: 'fixture' }, persona);
  const availability = new ChatAvailability({ line: () => '唔，刚刚走神了，你再说一遍好不好？', cardKey: () => 'xiaoman' });
  const chat = new PersistentClaudeChat({ enabled: mode === 'persistent', binary: async () => process.execPath, firstResponseTimeoutMs: 180_000, binaryArgs: [script, log], provider: () => ({ kind: 'claude', model: '' }),
    chattedBefore: () => false, availability, interruptGraceMs: 300, log: () => {}, longChat: { enabled: true, sessionMaxChars: 200_000, startWarmMinGapMs: 0 } as never });
  const messages: { role: 'user' | 'assistant'; content: string }[] = [], noted: string[] = [];
  let count = 0;
  // Behind the check that asks her once more when a reply does not look like hers (reply-again.ts), as in the app: it must not ask here.
  const again: string[] = [];
  const reply = herReply(chat, chat.stream.bind(chat), { characterId: 'xiaoman', beats: false, tail: true, userText: '你好', persona }, entry => { again.push(entry.type); });
  async function say(name: Name) {
    const id = `turn-${++count}`, content = `TURN:${name}`;
    let shown = '';
    messages.push({ role: 'user', content });
    const turn = await service.begin(id, content, persona, (type, text) => { if (type === 'delta') shown += text; }), window = [...messages];
    const task: CompanionClaudeTask = { kind: 'chat', model: '', workingDirectory: directory, writable: false, prompt: content, replyId: id,
      session: { key: 'conversation', basePersona: persona, persona: turn.persona, messages: window, data: () => null, shown: () => turn.shownReply?.() ?? null },
      refusalFallback: { prompt: () => 'TURN:ok', visible: () => !!shown.trim(), current: () => true, noted: kind => { noted.push(kind); } } } as CompanionClaudeTask;
    let error: unknown = null;
    try { await reply(task, new AbortController().signal, turn.push); await turn.finish('complete'); }
    catch (failure) { error = failure; await turn.finish('error'); }
    if (shown.trim()) messages.push({ role: 'assistant', content: shown });
    const saved = service.memory.read(turn.scope, turn.recordId, { messageLimit: 40 })!.messages.slice(-2).map(message => [message.role, message.content, message.status]);
    return { shown, error, saved };
  }
  const calls = async () => (await readFile(log, 'utf8')).trim().split('\n').filter(Boolean).map(line => JSON.parse(line) as { pid: number; name: string });
  return { say, noted, again, calls, availability, cleanup: async () => { chat.dispose(); await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } };
}

const read = (name: Name) => {
  let text = '';
  const reader = new ClaudeStreamReader((type, value) => { if (type === 'delta') text += value; });
  for (const event of refusedTurnEvents(REFUSED_TURNS[name])) reader.consumeEvent(event as Record<string, unknown>);
  return { reader, text, words: wordsOfRaw(text) };
};
const reported = (run: () => void): RefusedTurn[] => {
  const rows: RefusedTurn[] = [];
  observeRefusedTurns(row => rows.push(row));
  try { run(); } finally { observeRefusedTurns(null); }
  return rows;
};

test('a stop that Claude Code asked again after is no refusal; only a turn whose last message was stopped is', () => {
  for (const name of ['half-then-whole', 'nothing-then-whole', 'scrap-then-whole', 'tail-then-whole', 'ok'] as const) assert.equal(read(name).reader.refused, false, name);
  for (const name of ['half-then-nothing', 'nothing'] as const) { const { reader } = read(name); assert.equal(reader.refused, true, name); assert.equal(reader.failure, '', name); }
});

test('what she says: words already out stay and trail off, then a new line; words nobody saw are gone', () => {
  assert.equal(read('half-then-whole').words, `别人家的再懂……\n${WHOLE}`);
  assert.equal(read('nothing-then-whole').words, WHOLE);
  assert.equal(read('scrap-then-whole').words, WHOLE);
  assert.equal(read('half-then-nothing').words, '别人家的再懂……');
  assert.equal(read('nothing').text, '');
  assert.equal(read('tail-then-whole').words.split('<sh-state')[0]!.trim(), '我在这儿。', 'she had said it all: not said twice');
  assert.equal(read('ok').text, REFUSED_TURNS.ok[0]!.text, 'an ordinary reply goes out byte for byte');
});

test('a finished sentence gets no dots, whatever hidden mark stands behind it', () => {
  for (const [first, front] of [['我在。', '我在。\n'], ['我在。⟦nod⟧', '我在。⟦nod⟧\n'], ['我在，', '我在，……\n'], ['I am', 'I am……\n']] as const) {
    const legs = new RefusedLegs();
    legs.begin('a', true);
    const out = legs.words(`<sh-open>${first}`);
    legs.refuse(); legs.begin('b', true);
    assert.equal(wordsOfRaw(out + legs.words('<sh-open>好。')), `${front}好。`);
  }
});

test('a hidden mark cut in the middle shows nothing of itself', () => {
  const legs = new RefusedLegs();
  legs.begin('a', true);
  const out = legs.words('<sh-open>来，⟦no');
  legs.refuse(); legs.begin('b', true);
  const all = out + legs.words('<sh-open>坐这儿。');
  const words = wordsOfRaw(filterSpeechBeats(all).text);
  assert.ok(words.includes('坐这儿。') && words.startsWith('来，'), words);
  assert.doesNotMatch(words, /sh-open/u);
});

test('the journal gets one row per such turn: closed words, never one of the reply', () => {
  assert.deepEqual(reported(() => read('ok')), []);
  assert.deepEqual(reported(() => read('half-then-whole')), [{ outcome: 'answered', shown: true }]);
  assert.deepEqual(reported(() => read('scrap-then-whole')), [{ outcome: 'answered', shown: false }]);
  assert.deepEqual(reported(() => read('half-then-nothing')), [{ outcome: 'refused', shown: true }]);
  assert.deepEqual(reported(() => read('nothing')), [{ outcome: 'refused', shown: false }]);
  const rows = reported(() => { const reader = new ClaudeStreamReader(() => {}); for (const event of refusedTurnEvents([{ refused: true, category: 'reasoning_extraction' }, { text: '<sh-open>好。' }])) reader.consumeEvent(event as Record<string, unknown>); });
  assert.deepEqual(rows, [{ outcome: 'answered', shown: false, category: 'reasoning_extraction' }]);
  assert.equal(buildJournalEntry({ type: 'reply-refused', characterId: 'gene', outcome: 'answered', shown: true, category: '别人家的再懂' } as never, 0), null, 'words are not written');
  const odd = reported(() => { const reader = new ClaudeStreamReader(() => {}); for (const event of refusedTurnEvents([{ refused: true, category: '一句话' }])) reader.consumeEvent(event as Record<string, unknown>); });
  assert.equal(odd[0]!.category, 'odd');
});

test('the app writes that row for the character on stage, and the journal takes it', () => {
  const written: unknown[] = [];
  journalBrainReports(input => { written.push(input); }, () => 'gene');
  try { read('half-then-whole'); } finally { observeRefusedTurns(null); }
  assert.deepEqual(written, [{ type: 'reply-refused', characterId: 'gene', outcome: 'answered', shown: true }]);
  assert.ok(buildJournalEntry(written[0] as never, 0));
});

test('the events that tell of a stop are not journaled as unknown kinds; a peer line still is', () => {
  const kinds = refusedTurnEvents(REFUSED_TURNS.nothing).map(unknownStreamKind).filter(Boolean).map(kind => `${kind!.event}/${kind!.subtype ?? ''}`);
  assert.ok(!kinds.includes('user/') && !kinds.includes('system/model_refusal_no_fallback'), kinds.join());
  assert.deepEqual(unknownStreamKind({ type: 'user', message: {} }), { event: 'user' });
});

for (const mode of ['persistent', 'per-message'] as const) {
  test(`${mode}: in the app, both shapes end as one reply, saved once as complete, and the next sentence goes on`, async () => {
    const env = await app(mode);
    try {
      const half = await env.say('half-then-whole');
      assert.equal(half.error, null);
      assert.equal(half.shown, `别人家的再懂……\n${WHOLE}`);
      assert.deepEqual(half.saved, [['user', 'TURN:half-then-whole', 'complete'], ['assistant', half.shown, 'complete']]);
      for (const name of ['nothing-then-whole', 'scrap-then-whole'] as const) {
        const turn = await env.say(name);
        assert.equal(turn.error, null, name);
        assert.equal(turn.shown, WHOLE, name);
        assert.deepEqual(turn.saved[1], ['assistant', WHOLE, 'complete'], name);
      }
      assert.deepEqual(env.noted, [], 'the good answer was kept, nothing was asked again by the app');
      const kept = await env.say('half-then-nothing');
      assert.equal(kept.error, null);
      assert.equal(kept.shown, '别人家的再懂……');
      assert.deepEqual(env.noted, ['refusal-kept']);
      const again = await env.say('nothing');
      assert.equal(again.shown, '嗯，我在听。', 'nothing was out: asked once more with the short window');
      assert.deepEqual(env.noted, ['refusal-kept', 'refusal-fallback']);
      const next = await env.say('ok');
      assert.equal(next.shown, '嗯，我在听。');
      for (const turn of [half, kept, again, next]) assert.doesNotMatch(turn.shown, TECHNICAL);
      assert.deepEqual(env.again, [], 'one repeat, not two on top of each other');
      assert.equal(env.availability.view().state, 'ok');
      if (mode === 'persistent') {
        const calls = await env.calls(), main = calls.filter(call => call.pid === calls[0]!.pid);
        assert.deepEqual(main.map(call => call.name), ['half-then-whole', 'nothing-then-whole', 'scrap-then-whole', 'half-then-nothing', 'nothing', 'ok'], 'one warm process all along');
        assert.equal(calls.length, 7, 'and one short retry');
      }
    } finally { await env.cleanup(); }
  });
}

test('a small call (a note, a JSON line) gets the last answer only, never two halves', async () => {
  assert.equal(lastAnswer(read('scrap-then-whole').text), `<sh-open>${WHOLE}`);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-refused-small-')), script = path.join(directory, 'fake.mjs');
  try {
    await writeFile(script, FAKE.replace('refusedTurnEvents(REFUSED_TURNS[name], ++turn)', `refusedTurnEvents([{ text: '{"note":"半', refused: true }, { text: '{"note":"整句"}' }], ++turn)`));
    let text = '';
    await claudeSmallCalls.run!({ kind: 'chat', model: '', workingDirectory: directory, writable: false, prompt: '写一行' }, new AbortController().signal,
      (type, value) => { if (type === 'delta') text += value; }, process.execPath, [script, path.join(directory, 'log.jsonl')]);
    assert.deepEqual(JSON.parse(text), { note: '整句' });
    await assert.rejects(streamClaude({ kind: 'chat', model: '', workingDirectory: directory, writable: false, prompt: 'TURN:nothing' }, new AbortController().signal, () => {},
      process.execPath, [await (async () => { const file = path.join(directory, 'two.mjs'); await writeFile(file, FAKE); return file; })(), path.join(directory, 'log.jsonl')], { firstResponseTimeoutMs: 180_000 }),
      (error: { incident?: string }) => error.incident === 'refusal');
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
});

test('nothing came at all: she says she missed it, in words a person would use, every time and not twice the same', () => {
  const availability = new ChatAvailability({ cardKey: () => 'xiaoman' });
  const missed = () => outageDisplayText(availability.notice(availability.quietFailure(Object.assign(new Error(CLAUDE_REFUSED_MESSAGE), { incident: 'refusal' }))));
  const first = missed(), second = missed(), third = missed();
  assert.ok(first && second && third, 'never silence for the user\'s own words');
  assert.notEqual(first, second);
  for (const line of [first, second]) { assert.match(line!, /没接上/u); assert.doesNotMatch(line!, /Claude|拒绝|问题|出错|请求/iu); }
  assert.equal(availability.view().state, 'unavailable', 'three in a row: the control window says something is wrong');
  availability.success();
  assert.equal(missed(), first);
  // Lines in her own voice go first, another one each time.
  const own = new ChatAvailability({ cardKey: () => 'xiaoman', line: (_kind, pick) => ['甲。', '乙。', '丙。'][pick % 3]! });
  const said = () => outageDisplayText(own.notice(own.quietFailure(new Error('x'))));
  assert.deepEqual([said(), said()], ['甲。', '乙。']);
});

test('her mood moves by an answered turn as by any other, stopped in between or not; a turn she never answered moves nothing', async () => {
  const moved = async (name: Name): Promise<number> => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-refused-mood-'));
    const service = new CompanionService(directory, () => {});
    try {
      service.setReplyOpening('fixed'); await service.load();
      await service.context('xiaoman', { kind: 'claude', baseUrl: 'https://refused.invalid/v1', model: 'fixture' }, persona);
      const turn = await service.begin('turn', '外面下雨了', persona, () => {}), nonce = /<sh-state-([a-z0-9-]+)>/iu.exec(turn.persona)![1];
      const dopamine = () => service.mood.get().snapshot!.values.D, before = dopamine();
      const tail = `\n<sh-state-${nonce}>${JSON.stringify({ context: 'positive', delta: { D: 5, O: 4 }, reason: '抱抱', confidence: 0.95 })}</sh-state-${nonce}>`;
      const messages = REFUSED_TURNS[name].map((message: { text?: string; refused?: boolean }, index: number, all: unknown[]) => index === all.length - 1 && !message.refused ? { ...message, text: message.text + tail } : message);
      const reader = new ClaudeStreamReader((type, text) => { if (type === 'delta') turn.push('delta', text); });
      for (const event of refusedTurnEvents(messages)) reader.consumeEvent(event as Record<string, unknown>);
      await turn.finish(reader.refused && name === 'nothing' ? 'error' : 'complete');
      return dopamine() - before;
    } finally { await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
  };
  const plain = await moved('ok'); // D: only what her tail says moves it here
  assert.ok(plain > 0.5, `an ordinary answered turn moves D: ${plain}`);
  for (const name of ['half-then-whole', 'nothing-then-whole', 'scrap-then-whole'] as const) assert.ok(Math.abs(await moved(name) - plain) < 0.05, name);
  for (const name of ['half-then-nothing', 'nothing'] as const) { const by = await moved(name); assert.ok(Math.abs(by) < 0.05, `${name}: ${by}`); }
});

test('a spoken leg carries the same recovery as typed chat: what is out stays, else one short retry', () => {
  const messages = Array.from({ length: 41 }, (_, index) => ({ role: index % 2 ? 'assistant' as const : 'user' as const, content: `第${index}句` }));
  const leg = { capture: { scope: 's', settings: { persona, provider: { model: 'm' } } }, replyId: 'r', messages, language: null, persona: () => persona, frames: () => [], relaxed: null, once: undefined, cutTold: false };
  const ports = { chatDirectory: () => 'c', tempDirectory: () => 't' };
  const task = voiceLegTask(ports, { ...leg, refused: { visible: () => true, current: () => true } } as never);
  assert.equal(task.refusalFallback?.visible?.(), true);
  assert.equal(task.refusalFallback?.current(), true);
  const prompt = task.refusalFallback!.prompt();
  assert.ok(prompt.includes('第40句') && prompt.includes('第17句') && !prompt.includes('第16句'), 'a short window, the newest line in it');
  assert.equal(voiceLegTask(ports, leg as never).refusalFallback, undefined);
});

// c629 item 16: the trail-off behind a line break stands on its own line, and what she says next on the one after.
test('a stopped line ending in a line break gets its dots on their own line; a finished one gets no empty line', () => {
  for (const [first, want] of [['我还没说完\n', '我还没说完\n……\n好了。'], ['说完了。\n', '说完了。\n好了。'], ['我还没说完', '我还没说完……\n好了。']] as const) {
    const legs = new RefusedLegs();
    legs.begin('a', true);
    let raw = legs.words('<sh-open>' + first);
    legs.refuse(); legs.begin('b', true);
    raw += legs.words('<sh-open>好了。') + legs.end();
    assert.equal(wordsOfRaw(raw), want);
  }
});

// c629 item 7: the retry's own stop ends with the retry; a later stop of the same turn (her closer look in a call) reaches what really runs.
test('after the retry of a refused turn is over, a later supersede is asked of the turn below again', async () => {
  const chat = new PersistentClaudeChat({ enabled: true, provider: () => ({ kind: 'claude', model: '' }), chattedBefore: () => false, longChat: { enabled: true } } as never);
  let lower = 0, wrapper: (() => boolean) | null = null, retried: AbortSignal | null = null;
  const inside = chat as unknown as { route: unknown; perMessage: unknown };
  inside.route = async (_task: unknown, _signal: AbortSignal, _emit: unknown, control: { started?: (given: () => boolean) => void }) => {
    control.started?.(() => { lower++; return false; });
    throw new ClaudeTurnError('已拒绝', 'failed', '', 'refusal');
  };
  inside.perMessage = async (_task: unknown, signal: AbortSignal) => { retried = signal; return { superseded: false, output: '' }; };
  const task = { kind: 'chat', model: '', workingDirectory: '', writable: false, prompt: 'hi', refusalFallback: { prompt: () => 'retry', visible: () => false, current: () => true } };
  await chat.stream(task as never, new AbortController().signal, () => {}, { started: given => { wrapper = given; } });
  assert.equal(wrapper!(), false);
  assert.deepEqual([lower, (retried as AbortSignal | null)!.aborted], [1, false]);
});

// Review of the fix above (2026-12-24): her closer look judged the whole of what had gone out, the app's marker and the scrap in front with it.
test('a reply started over takes its closer look as any other: the app marker and the scrap in front of it are no words of hers', async () => {
  const run = async (chunks: string[], more: string, sensing: boolean) => {
    let asked = 0, shown = '', live = '';
    const chat = { stream: async (_task: unknown, _signal: AbortSignal, emit: (type: 'delta', text: string) => void) => { for (const chunk of chunks) emit('delta', chunk); return { superseded: false, output: '' }; },
      continueReply: async (_task: unknown, _signal: AbortSignal, emit: (type: 'delta', text: string) => void) => { asked++; emit('delta', more); live = shown; return { superseded: false, output: more }; } };
    const continuation = new LookContinuation({ senses: () => ({ camera: sensing, screen: sensing }), capture: async () => ({ dataUrls: () => ['data:,'] }), note: () => 'note', opening: FIXED_OPENING_MARKER });
    const protocol = new MoodReplyProtocol(text => { shown += text; }, { opening: 'fixed', chineseChat: true, userText: '你好', speakOnly: true } as never);
    await continuation.stream(chat as never, { kind: 'chat', prompt: 'p' } as never, new AbortController().signal, (type, text) => { if (type === 'delta') protocol.push(text); });
    protocol.finish(true);
    return { asked, shown, live };
  };
  const plain = ['<sh-open>⟦look-screen⟧'], over = ['分 2026', APP_AGAIN_MARKER, ...plain];
  // The sense is off and the look was all she wrote: she is still asked to go on in words.
  assert.deepEqual(await run(over, '<sh-open>看不到呢。', false), await run(plain, '<sh-open>看不到呢。', false));
  assert.equal((await run(over, '<sh-open>看不到呢。', false)).asked, 1);
  // Words of hers, then the look: what she goes on with shows as it comes, marker or not.
  const said = ['<sh-open>让我看看哦⟦look-screen⟧'];
  const after = await run([APP_AGAIN_MARKER, ...said], '我看看，你在忙。\n早点睡。', true);
  assert.deepEqual(after, await run(said, '我看看，你在忙。\n早点睡。', true));
  assert.ok(after.live.includes('你在忙'), `held until the reply was over: ${after.live}`);
});
