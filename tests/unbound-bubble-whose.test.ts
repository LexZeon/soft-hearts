// The full screen's bubble and input box (docs/claude/2026-12-25-audit-c642-643-bubble.md): a late end of an older reply, and, with several
// on stage, whose reply a typed line interrupts, where the line you typed shows, and who hears that a kiss or a hug of hers was interrupted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { transformSync } from 'esbuild';
import { ReplyBubble } from '../src/unbound/bubbles';
import { bubbleLink } from '../src/unbound/bubble-link';
import { SpeechBubbleGate, type SpeechBeat } from '../src/unbound/director/speech-beat';
import { heardCutFor, sayLine, type UnboundSayLine } from '../electron/unbound/say-line';
import { CloseCutNotice } from '../electron/unbound/close-cut';
import { UnboundTyping, type TypingPorts } from '../electron/unbound/typing';
import { UnboundSayAcks } from '../electron/unbound/say-ack';
import type { UnboundBubble } from '../shared/unbound/scene';
import { stageWorld } from './helpers/stage-world';
import { chatWorld, settle } from './helpers/chat-world';

class El {
  hidden = true; className = ''; scrollTop = 0; scrollHeight = 0; offsetWidth = 72; offsetHeight = 44; own = '';
  readonly style: Record<string, string> = {};
  readonly classList = { add: () => {}, remove: () => {} };
  constructor(readonly ownerDocument: unknown) {}
  get textContent(): string { return this.own; }
  set textContent(value: string) { this.own = value; }
  append() {} replaceChildren() { this.own = ''; } addEventListener() {} setAttribute() {} getAttribute() { return null; }
  getBoundingClientRect() { return { x: 0, y: 0, width: 100, height: 40 }; }
}
const replyBubble = () => { const doc = { createElement: (): El => new El(doc) }; const bubble = new ReplyBubble(new El(doc) as never); bubble.place({ x: 500, y: 300, r: 40 }, { width: 1200, height: 800 }, true); return bubble; };

test('a late done or error of an older reply leaves the newer reply in the bubble', () => {
  for (const type of ['done', 'error'] as const) {
    const bubble = replyBubble();
    bubble.receive({ id: 'r1', type: 'delta', text: '旧的', rev: 1 });
    bubble.receive({ id: 'r2', type: 'delta', text: '新的', rev: 2 });
    bubble.receive({ id: 'r1', type, text: '' } as UnboundBubble);
    assert.equal(bubble.current, '新的', type);
    assert.equal(bubble.state()?.id, 'r2', type);
  }
});

function link() {
  const log: string[] = [];
  let cue: { speaking?: boolean; replyId?: string } = {};
  const send = bubbleLink({ director: { get currentCue() { return cue; }, setCue: (next: typeof cue) => { cue = next; } }, gate: { settleBefore: () => {}, receive: () => {} },
    her: { replyMoved: () => log.push('moved'), play: () => undefined, turnHands: { turn: () => {} } }, beats: { receive: () => {} } } as never);
  return { send: (id: string, type: string, text = '') => send({ id, type, text } as UnboundBubble), cue: () => cue, log };
}

test('a late end of an older reply neither stops the current reply\'s speaking nor ends her thinking look for it', () => {
  const two = link();
  two.send('r1', 'delta', '旧'); two.send('r2', 'delta', '新'); two.log.length = 0;
  two.send('r1', 'done');
  assert.deepEqual([two.cue().speaking, two.cue().replyId, two.log.length], [true, 'r2', 0]);
  two.send('r2', 'done');
  assert.deepEqual([two.cue().speaking, two.log.length], [false, 1], 'her own end does both');
  const waiting = link();
  waiting.send('r1', 'delta', '旧'); waiting.send('r2', 'waiting'); waiting.log.length = 0;
  waiting.send('r1', 'done');
  assert.deepEqual([waiting.cue().speaking, waiting.log.length], [false, 0], 'r1 stops speaking; her wait for r2 goes on');
  waiting.send('r2', 'error');
  assert.equal(waiting.log.length, 1);
});

test('the opening beat that holds a reply\'s words is not cut short by another reply\'s late end', () => {
  const out: string[] = [], cut: string[] = [];
  const beat = { replyId: 'r2', holds: (id: string) => id === 'r2', interrupt: (reason: string) => { cut.push(reason); } } as unknown as SpeechBeat;
  const gate = new SpeechBubbleGate(beat, value => out.push(`${value.id}:${value.type}`), { set: () => 1, clear: () => {} });
  gate.receive({ id: 'r2', type: 'delta', text: '新' });
  gate.receive({ id: 'r1', type: 'done', text: '' });
  assert.deepEqual([out, cut, gate.holding], [['r1:done'], [], 1]);
  gate.receive({ id: 'r3', type: 'delta', text: '再新' });
  assert.deepEqual([cut, gate.holding], [['reply'], 0], 'a newer reply\'s words still let the held ones out first');
});

/** Gene (the first one) and A on stage; you are typing to `to`; `speaker`'s reply is held for her voice in the bubble. */
async function sayWhile(speaker: 'gene' | 'vrm-a', to: 'gene' | 'vrm-a', others = true) {
  const w = stageWorld({ replyOwner: new Map([['reply', speaker]]) });
  await w.enter();
  if (others) await w.bringOut('vrm-a');
  w.host.bubbleHold.connect({ follows: () => true, segmentEnd: () => null });
  w.host.stream({ id: 'reply', kind: 'chat', type: 'delta', text: '我还没说完呢' });
  w.stage.address(to === 'gene' ? '__main' : to);
  const sent: UnboundSayLine[] = [];
  sayLine({ controlsAlive: () => true, interruptReply: () => w.host.bubbleHold.interrupt(), stage: () => w.stage, send: line => sent.push(line) }, '等一下');
  const stopped = w.host.bubbleHold.holding === null;
  w.host.exit(); w.host.quit();
  return { cut: sent[0]!.cut?.id ?? null, stopped };
}

test('several on stage: a typed line stops whoever is speaking, and only her own unfinished reply is told to the one you type to', async () => {
  assert.deepEqual(await sayWhile('vrm-a', 'vrm-a'), { cut: 'reply', stopped: true }, 'typing to A while A speaks');
  assert.deepEqual(await sayWhile('gene', 'vrm-a'), { cut: null, stopped: true }, 'typing to A while the desktop one speaks');
  assert.deepEqual(await sayWhile('vrm-a', 'gene'), { cut: null, stopped: true }, 'typing to the desktop one while A speaks');
  assert.deepEqual(await sayWhile('gene', 'gene'), { cut: 'reply', stopped: true });
  assert.deepEqual(await sayWhile('gene', 'gene', false), { cut: 'reply', stopped: true }, 'alone: as before');
});

test('the line you typed shows beside the one it was sent to, whoever you click before it is accepted', async () => {
  let to: string | null = 'vrm-a', handle = 0;
  const said: [string, string | null][] = [], timers = new Map<number, () => void>();
  const acks = new UnboundSayAcks({ now: () => 1, setTimer: run => { timers.set(++handle, run); return handle; }, clearTimer: id => { timers.delete(id as number); }, journal: () => {} });
  const ports: TypingPorts = { touch: () => true, say: () => 'sent', acks, shortcut: { register: () => true, unregister: () => {} }, input: { open: () => {}, close: () => {}, destroy: () => {} },
    state: () => 'unbound', window: () => null, askHead: () => Promise.resolve(null), said: (text, whom) => said.push([text, whom]), addressee: { get: () => to, set: id => { to = id; } }, clock: () => 1 };
  const typing = new UnboundTyping(ports);
  const quick = typing.submit('马上收到的');
  to = null; // you click the desktop one while it is on its way
  acks.sent(1); await quick;
  assert.deepEqual(said, [['马上收到的', 'vrm-a']]);
  to = 'vrm-a';
  const late = typing.submit('过一会儿才收到的');
  await new Promise(resolve => setImmediate(resolve));
  [...timers.values()].at(-1)!(); // the box stops waiting (the last timer is that wait; the one before it takes the line back)
  await late; to = null; acks.sent(2);
  assert.deepEqual(said.at(-1), ['过一会儿才收到的', 'vrm-a']);
});

const cutRecord = { saidEnd: 2, sentenceEnd: 4, keptEnd: 4, stoppedEnd: 4, by: 'interrupt' } as never;

test('a kiss or a hug of hers that was interrupted is told to her, not to whoever takes the next turn', () => {
  const told: (string | undefined)[] = [];
  const notice = new CloseCutNotice({ clock: () => 1_000, told: owner => told.push(owner) });
  notice.cut({ kind: 'kiss', frame: 'holding', cause: 'pulled-away' }, cutRecord, '她亲了你一下。', 'vrm-a');
  assert.equal(notice.turnLine('gene'), '', 'the desktop one\'s turn hears nothing of A\'s');
  notice.cut({ kind: 'hug', frame: 'holding', cause: 'could-not-reach' }, cutRecord, '她抱了你一下。', 'gene');
  const taken = notice.take('gene');
  assert.ok(taken, 'the desktop one\'s own immediate turn');
  notice.settled(taken.id, true);
  const hers = notice.turnLine('vrm-a');
  assert.match(hers, /亲/u, 'A still hears hers: the later one did not write over it');
  assert.doesNotMatch(hers, /抱/u);
  assert.equal(notice.turnLine('vrm-a'), '', 'once');
  assert.deepEqual(told, ['gene', 'vrm-a']);
});

// The control window paces the same reply on its own, and its count of what was not shown goes with the line too (src/brain/pause-talk-send.ts).
test('several on stage: whichever window counted the unshown rest, only the character whose reply it was hears of it', async () => {
  const w = stageWorld({ replyOwner: new Map([['gene-reply', 'gene'], ['a-reply', 'vrm-a']]) });
  await w.enter();
  const cut = (id: string) => ({ id, shown: 3 });
  assert.deepEqual(heardCutFor(w.stage, cut('gene-reply'), 'vrm-a'), cut('gene-reply'), 'alone: as before, whoever the window says');
  await w.bringOut('vrm-a');
  assert.equal(heardCutFor(w.stage, cut('gene-reply'), 'vrm-a'), undefined);
  assert.equal(heardCutFor(w.stage, cut('a-reply'), 'gene'), undefined);
  assert.deepEqual(heardCutFor(w.stage, cut('a-reply'), 'vrm-a'), cut('a-reply'));
  assert.deepEqual(heardCutFor(w.stage, cut('gene-reply'), 'gene'), cut('gene-reply'));
  assert.equal(heardCutFor(w.stage, undefined, 'gene'), undefined);
  assert.deepEqual(heardCutFor(null, cut('a-reply'), 'gene'), cut('a-reply'), 'never on stage: as before');
  w.host.exit(); w.host.quit();
});

test('the chat turn hands her only what that check lets through', async () => {
  const asked: unknown[][] = [], told: unknown[] = [];
  const world = chatWorld({ env: {
    validateChatRequest: (value: Record<string, unknown>) => ({ attachments: [], ...value, pauseCut: { id: 'earlier', shown: 2 } }),
    unboundHeardCut: (cut: unknown, owner: unknown) => { asked.push([cut, owner]); return undefined; },
    pauseTalk: { userTurn: (_id: string, _text: unknown, cut: unknown) => { told.push(cut); return null; }, delta() {}, cancel() {} },
  } });
  world.send('r1');
  await settle(() => world.settled('r1'), 'settles');
  assert.deepEqual([asked, told], [[[{ id: 'earlier', shown: 2 }, 'c1']], [undefined]]);
});

test('the typing wiring shows the line with the host it was sent to, not the one you click afterwards', async () => {
  const file = new URL('../electron/unbound/typing-wiring.ts', import.meta.url), localRequire = createRequire(file), module = { exports: {} };
  let box: { submit(text: string, gone?: () => boolean, pasted?: unknown): Promise<unknown> } | null = null;
  const stubs: Record<string, unknown> = { electron: { globalShortcut: {} }, '../mood': { reportTouch: () => true },
    './input-window': { InputBoxWindow: class { constructor(wiring: NonNullable<typeof box>) { box = wiring; } open() {} close() {} destroy() {} isOpen() { return false; } dispose() {} } } };
  new Function('require', 'module', 'exports', transformSync(readFileSync(file, 'utf8'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code)(
    (name: string) => stubs[name] ?? localRequire(name), module, module.exports);
  let to: string | null = 'vrm-a';
  const acks = new UnboundSayAcks({ now: Date.now, setTimer: (run, ms) => setTimeout(run, ms), clearTimer: handle => clearTimeout(handle as never), journal: () => {} });
  const shown: string[] = [], tags: { pasted?: unknown }[] = [], hostOf = (name: string) => ({ state: 'unbound', said: (text: string) => shown.push(`${name}:${text}`) });
  (module.exports as typeof import('../electron/unbound/typing-wiring')).createUnboundTyping({ page: {}, call: {}, host: () => hostOf(to ?? 'gene'),
    hostFor: (whom: string | null) => hostOf(whom ?? 'gene'), addressee: { get: () => to, set: () => {} }, acks, say: (_text: string, tag: { line: number; pasted?: unknown }) => { tags.push(tag); to = null; setTimeout(() => acks.sent(tag.line), 0); return 'sent'; } } as never);
  await box!.submit('给你的', () => false, [[1, 3]]);
  assert.deepEqual(tags.map(tag => tag.pasted), [[[1, 3]]], 'I-316: what of it was pasted goes along');
  assert.deepEqual(shown, ['vrm-a:给你的']);
});
