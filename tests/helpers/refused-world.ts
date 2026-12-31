// One conversation with the app's real parts stacked as they are in a typed turn (tests/refused-reply-stacked.test.ts): the stream
// reader, the warm process (a fake Claude Code that plays what it is told), the retry after a stop, her closer look, the check that asks
// once more, her beats, the reply protocol and the archive. Every sentence is made up.
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ChatAvailability } from '../../electron/brain/chat-availability';
import { PersistentClaudeChat, type ClaudeTurnControl, type CompanionClaudeTask } from '../../electron/brain/claude-session';
import { CompanionService } from '../../electron/brain/companion';
import { LookContinuation } from '../../electron/brain/look-continuation';
import { herReply } from '../../electron/brain/reply-again';
import { SpeechBeatTurn } from '../../electron/brain/speech-beats/turn';
import { FIXED_OPENING_MARKER } from '../../shared/brain/opening-marker';

export const persona = '角色名称：小满';
export const M = '<sh-open>';
export const TAIL = '\n<sh-state-{N}>{"context":"positive","delta":{"D":5,"O":4},"reason":"试","confidence":0.9,"gesture":"none"}</sh-state-{N}>';
/** One message of a turn as tests/fixtures/refused-stream.mjs plays it; "{N}" in the text is this turn's own code. */
export interface Msg { text?: string; refused?: boolean }
/** What one message to the fake is answered with. `notice`: the request after a stop fails with this text instead. */
export interface Plan { messages: Msg[]; failsWith?: string; delay?: number }

const FIXTURE = pathToFileURL(path.resolve('tests/fixtures/refused-stream.mjs')).href;
const FAKE = `
import { createInterface } from 'node:readline';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { refusedTurnEvents } from ${JSON.stringify(FIXTURE)};
const [log, queue] = process.argv.slice(2);
let chain = Promise.resolve(), nonce = '0', turn = 0;
const write = event => process.stdout.write(JSON.stringify(event) + '\\n');
createInterface({ input: process.stdin }).on('line', raw => {
  let message; try { message = JSON.parse(raw); } catch { return; }
  if (message.type === 'control_request') { write({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id } }); return; }
  if (message.type !== 'user') return;
  nonce = [...JSON.stringify(message).matchAll(/<sh-state-([a-f0-9]+)>/g)].at(-1)?.[1] ?? nonce;
  const list = JSON.parse(readFileSync(queue, 'utf8')), plan = list.shift();
  writeFileSync(queue, JSON.stringify(list));
  appendFileSync(log, JSON.stringify({ pid: process.pid }) + '\\n');
  if (!plan) return;
  let events = refusedTurnEvents(plan.messages.map(m => ({ ...m, text: m.text?.replaceAll('{N}', nonce) })), ++turn);
  if (plan.failsWith) {
    // Everything up to the first stop, then the request Claude Code makes after it fails: its own notice and an error result.
    const stop = events.findIndex(event => event.event?.type === 'message_stop');
    events = [...events.slice(0, stop + 1), { type: 'assistant', error: 'rate_limit', message: { id: 'syn', model: '<synthetic>', content: [{ type: 'text', text: plan.failsWith }] } },
      { type: 'result', subtype: 'success', is_error: true, stop_reason: 'stop_sequence', result: plan.failsWith }];
  }
  chain = chain.then(async () => { for (const event of events) { if (plan.delay) await new Promise(r => setTimeout(r, plan.delay)); write(event); } });
});
`;

export interface SayOptions { abortAfter?: number; control?: ClaudeTurnControl }
export async function refusedWorld() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-stacked-')), script = path.join(directory, 'fake.mjs'), log = path.join(directory, 'log.jsonl'), queue = path.join(directory, 'queue.json');
  await writeFile(script, FAKE);
  const service = new CompanionService(directory, () => {});
  service.setReplyOpening('fixed');
  await service.load();
  await service.context('xiaoman', { kind: 'claude', baseUrl: 'https://refused.invalid/v1', model: 'fixture' }, persona);
  const availability = new ChatAvailability({ cardKey: () => 'xiaoman' });
  const chat = new PersistentClaudeChat({ enabled: true, binary: async () => process.execPath, firstResponseTimeoutMs: 180_000, binaryArgs: [script, log, queue], provider: () => ({ kind: 'claude', model: '' }),
    chattedBefore: () => false, availability, interruptGraceMs: 2000, log: () => {}, longChat: { enabled: true, sessionMaxChars: 200_000, startWarmMinGapMs: 0 } as never });
  const captured: string[] = [];
  const look = new LookContinuation({ senses: () => ({ camera: true, screen: true }), capture: async sense => { captured.push(sense); return { dataUrls: () => [] }; }, note: () => 'NOTE', opening: FIXED_OPENING_MARKER });
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  let count = 0;
  /** How many messages reached a process in this turn, so far. */
  const calls = async () => (await readFile(log, 'utf8').catch(() => '')).split('\n').filter(Boolean).length;
  async function say(plans: Plan[], options: SayOptions = {}) {
    await writeFile(queue, JSON.stringify(plans)); await writeFile(log, ''); captured.length = 0;
    const id = `turn-${++count}`, content = `第 ${count} 句`;
    let shown = '', deltas = 0;
    messages.push({ role: 'user', content });
    const controller = new AbortController();
    const turn = await service.begin(id, content, persona, (type, text) => { if (type !== 'delta') return; shown += text; if (++deltas === options.abortAfter) controller.abort(); });
    const beats = new SpeechBeatTurn(true, () => {});
    const task = { kind: 'chat', model: '', workingDirectory: directory, writable: false, prompt: turn.persona + '\n' + content, replyId: id,
      session: { key: 'conversation', basePersona: persona, persona: turn.persona, messages: [...messages], data: () => null, shown: () => beats.historyText(turn.shownReply?.() ?? null) },
      refusalFallback: { prompt: () => turn.persona + '\n' + content, visible: () => !!shown.trim(), current: () => !controller.signal.aborted } } as unknown as CompanionClaudeTask;
    const reply = herReply(chat, (t, s, e, c) => look.stream(chat, t, s, e, c), { characterId: 'xiaoman', beats: true, tail: true, userText: content, persona }, () => {});
    let error: unknown = null, outcome: { superseded: boolean } | null = null;
    try {
      outcome = await reply(task, controller.signal, beats.input(turn.push, controller.signal), options.control);
      if (!controller.signal.aborted) await beats.end(turn.push);
      controller.signal.throwIfAborted();
      await turn.finish(outcome.superseded ? 'stopped' : 'complete');
      if (turn.emptyReply?.()) error = new Error('emptied');
    } catch (failure) { beats.cancel(); error = failure; await turn.finish(controller.signal.aborted ? 'stopped' : 'error'); }
    if (shown.trim()) messages.push({ role: 'assistant', content: shown });
    // The page is ten rows at most, from the oldest: page to the end. A record that filled up starts a new one (turn.recordId).
    const all: { role: string; content: string; status?: string }[] = [];
    for (let at = 0; ; ) { const page = service.memory.read(turn.scope, turn.recordId, { messageOffset: at, messageLimit: 10 })!; all.push(...page.messages); if (page.nextMessageOffset === undefined) break; at = page.nextMessageOffset; }
    const saved = all.slice(all.map(message => message.role).lastIndexOf('user') + 1);
    return { shown, error: error as Error | null, saved, calls: await calls(), outcome, captured: [...captured], heard: turn.shownReply?.() ?? '' };
  }
  return { say, calls, availability, cleanup: async () => { chat.dispose(); await service.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); } };
}
