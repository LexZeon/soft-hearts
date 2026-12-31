// 2026-12-23 (docs/claude/2026-12-23-fullscreen-thinking.md): while you wait for her reply, full-screen Unbound shows the small window's three
// dots beside whoever answers; they go with her first words, with words held for her voice, with any end, and are never added to a call.
import assert from 'node:assert/strict';
import test from 'node:test';
import { waitingEvent } from '../electron/unbound/reply-waiting';
import { voiceReplyBubbleEvent } from '../electron/unbound/voice-bubble';
import { UNBOUND_EVENTS, type UnboundBubble } from '../shared/unbound/scene';
import { bubbleLink } from '../src/unbound/bubble-link';
import { ReplyBubble } from '../src/unbound/bubbles';
import { chatWorld } from './helpers/chat-world';
import { StageWindow, stageWorld } from './helpers/stage-world';

const bubbles = (win: StageWindow) => win.of(UNBOUND_EVENTS.bubble) as UnboundBubble[];
const voice = (type: string, more: Record<string, unknown> = {}) => ({ type, replyId: 'v1', groupId: 'g', epoch: 'e', owner: 'pet', ...more }); // no-pet-ok: the window owner's existing name

// ---- the host -------------------------------------------------------------------------------------------------------------------

test('host: an accepted reply is told to her page as waiting, with no text, no revision and no cue; her words follow as ever', async () => {
  const w = stageWorld(), win = await w.enter();
  w.host.stream(waitingEvent('r1'));
  assert.deepEqual(bubbles(win), [{ id: 'r1', type: 'waiting', text: '' }]);
  assert.equal(w.host.readAloud.currentId === 'r1', false, 'nothing of it to prove');
  assert.equal(w.host.bubbleHold.interrupt(), null, 'nothing of it has been shown');
  w.host.stream({ id: 'r1', kind: 'chat', type: 'delta', text: '嗯。' });
  assert.equal(bubbles(win).at(-1)!.type, 'delta');
});

test('host: several on stage: only the window of whoever answers is told, and nobody\'s floor moves', async () => {
  const w = stageWorld({ replyOwner: new Map([['r-a', 'vrm-a']]) });
  const main = await w.enter(), a = await w.bringOut('vrm-a'), b = await w.bringOut('pmx-b');
  w.host.stream(waitingEvent('r-a'));
  assert.deepEqual([main, a, b].map(win => bubbles(win).length), [0, 1, 0]);
  w.host.stream(waitingEvent('r-main'));
  assert.deepEqual([main, a, b].map(win => bubbles(win).length), [1, 1, 0], 'the first one\'s own reply goes to the first one');
});

test('host: spoken words wait the same way outside a call; in a call nothing is added; an end always gets through', async () => {
  assert.deepEqual(voiceReplyBubbleEvent('desk:voice-conversation', voice('start')), { id: 'v1', kind: 'chat', type: 'waiting', text: '' });
  const w = stageWorld({ peek: true }), win = await w.enter();
  w.host.voiceReply('desk:voice-conversation', voice('start'));
  assert.deepEqual(bubbles(win).map(b => b.type), ['waiting']);
  w.host.voiceReply('desk:voice-conversation', voice('cancelled'));
  assert.deepEqual(bubbles(win).map(b => b.type), ['waiting', 'error']);
  const ports = (w.host as unknown as { ports: { peek: { inCall(): boolean } } }).ports.peek;
  ports.inCall = () => true;
  w.host.voiceReply('desk:voice-conversation', voice('start', { replyId: 'v2' })); w.host.stream(waitingEvent('typed-in-call'));
  assert.equal(bubbles(win).length, 2, 'a call shows it its own way');
});

test('host: she comes out while you are already waiting: her page gets the dots then; not once the words came, it ended, or a call is on', async () => {
  const delta = (text: string) => ({ id: 'r1', kind: 'chat', type: 'delta', text });
  const cases: [string, (w: ReturnType<typeof stageWorld>) => void, string[]][] = [
    ['still waiting', () => {}, ['waiting']],
    ['a blank is not a word', w => w.host.stream(delta('\n')), ['waiting']],
    ['an older reply ended late', w => w.host.stream({ id: 'r0', kind: 'chat', type: 'error', text: '' }), ['waiting']],
    ['words came', w => w.host.stream(delta('嗯。')), []],
    ['stopped', w => w.host.stream({ id: 'r1', kind: 'chat', type: 'error', text: '' }), []],
    ['ended', w => w.host.stream({ id: 'r1', kind: 'chat', type: 'done', text: '' }), []],
    ['a call began', w => { (w.host as unknown as { ports: { peek: { inCall(): boolean } } }).ports.peek.inCall = () => true; }, []],
  ];
  for (const [name, then, expected] of cases) {
    const w = stageWorld({ peek: true });
    w.host.stream(waitingEvent('r1')); then(w);
    assert.deepEqual(bubbles(await w.enter()).map(b => b.type), expected, name);
  }
});

test('host: nothing is sent while she is home', async () => {
  const w = stageWorld(), win = await w.enter();
  w.host.exit(); w.host.stream(waitingEvent('r1'));
  assert.deepEqual(bubbles(win), []);
});

test('whose reply it is is known before anyone hears that it was accepted (her dots and her words go to one window)', async () => {
  const seen: unknown[] = [];
  const w = chatWorld({ hold: true, env: { tellChatStarted: (started: { id: string }) => { seen.push((w.pending.get(started.id) as { characterId?: string } | undefined)?.characterId ?? 'not known'); } } });
  w.send('r1');
  assert.equal(seen.length, 1); assert.notEqual(seen[0], 'not known');
  w.release();
});

// ---- the page -------------------------------------------------------------------------------------------------------------------

class El {
  id = ''; hidden = false; className = ''; scrollTop = 0; scrollHeight = 0; offsetWidth = 72; offsetHeight = 44; own = '';
  readonly style: Record<string, string> = {}; children: El[] = []; dataset: Record<string, string> = {};
  readonly attributes = new Map<string, string>(); readonly classes = new Set<string>();
  readonly classList = { add: (c: string) => { this.classes.add(c); }, remove: (c: string) => { this.classes.delete(c); } };
  constructor(readonly ownerDocument: Doc) {}
  get textContent(): string { return this.own; }
  set textContent(value: string) { this.own = value; this.children = []; }
  append(...nodes: El[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: El[]) { this.own = ''; this.children = nodes; }
  getAttribute(name: string) { return this.attributes.get(name) ?? null; }
  setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  removeAttribute(name: string) { this.attributes.delete(name); }
}
interface Doc { head: El; createElement(): El; getElementById(): El | null }
function page() {
  const doc = { createElement: () => new El(doc), getElementById: () => null } as unknown as Doc; doc.head = new El(doc);
  const root = new El(doc), bubble = new ReplyBubble(root as unknown as HTMLElement), node = root.children[0]!;
  const place = () => bubble.place({ x: 500, y: 300, r: 40 }, { width: 1200, height: 800 }, true);
  place();
  return { bubble, node, place, dots: () => !node.hidden && node.classes.has('reply-waiting') && node.children.length === 3 };
}
const wait = (id: string): UnboundBubble => ({ id, type: 'waiting', text: '' });

test('page: three dots in her bubble\'s place at once, claiming no words; her first words take their place in the same bubble', () => {
  const p = page();
  p.bubble.receive(wait('r1')); p.place();
  assert.equal(p.dots(), true); assert.equal(p.bubble.state(), null); assert.equal(p.bubble.current, '');
  assert.ok(p.node.style.transform, 'beside her head, where the bubble goes');
  p.bubble.receive({ id: 'r1', type: 'delta', text: '\n', rev: 1 });
  assert.equal(p.dots(), true, 'a blank is not a word yet');
  p.bubble.receive({ id: 'r1', type: 'delta', text: '我在。', rev: 2 });
  assert.equal(p.dots(), false); assert.equal(p.node.hidden, false); assert.equal(p.node.textContent, '我在。');
  assert.equal(p.node.getAttribute('role'), null, 'the waiting status is not left on her words');
  p.bubble.receive(wait('r1'));
  assert.equal(p.node.textContent, '我在。', 'a late start never covers her words');
});

test('page: words held back for her voice are no longer thinking: "……", not the dots', () => {
  const p = page();
  p.bubble.receive(wait('r1')); p.bubble.receive({ id: 'r1', type: 'delta', text: '', hold: true });
  assert.equal(p.node.textContent, '……');
  assert.equal(p.node.classes.has('reply-waiting'), false); assert.equal(p.node.getAttribute('role'), null, 'nothing says "waiting for the reply" any more');
});

test('page: any end without a word takes the dots away (stopped, failed, only performed), and they stay as long as she thinks', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const type of ['error', 'done'] as const) {
    const p = page();
    p.bubble.receive(wait('r1')); t.mock.timers.tick(100_000);
    assert.equal(p.dots(), true, 'no clock of its own');
    p.bubble.receive({ id: 'r1', type, text: '', lingerMs: 30_000 }); t.mock.timers.tick(1); t.mock.timers.tick(700);
    assert.equal(p.node.hidden, true, type); assert.equal(p.node.children.length, 0);
    p.bubble.receive(wait('r2'));
    assert.equal(p.dots(), true, 'the next one shows them again');
  }
});

test('page: the older reply\'s late end does not take the new one\'s dots away; the lingering words of the older one give way', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const p = page();
  p.bubble.receive({ id: 'r1', type: 'delta', text: '上一句。', rev: 1 }); p.bubble.receive({ id: 'r1', type: 'done', text: '', lingerMs: 5_000 });
  p.bubble.receive(wait('r2'));
  assert.equal(p.dots(), true); assert.equal(p.node.textContent, '');
  p.bubble.receive({ id: 'r1', type: 'error', text: '' }); t.mock.timers.tick(1); t.mock.timers.tick(20_000);
  assert.equal(p.dots(), true); assert.equal(p.node.classes.has('fading'), false);
});

test('page: waiting reaches her bubble only: no speaking cue, no new turn, and her thinking look goes on', () => {
  const log: string[] = [];
  bubbleLink({ director: { currentCue: {}, setCue: () => log.push('cue') }, gate: { settleBefore: () => log.push('settle'), receive: () => log.push('bubble') },
    her: { replyMoved: () => log.push('moved'), play: () => undefined, turnHands: { turn: () => log.push('turn') } }, beats: { receive: () => log.push('beats') } } as never)(wait('r1'));
  assert.deepEqual(log, ['bubble']);
});
