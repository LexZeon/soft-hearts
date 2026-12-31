/**
 * 2026-12-25 (docs/claude/2026-12-25-night-limit.md): while Claude is out of reach, the line you type to her in full screen is tried all the
 * same (as in the companion window), so she is back the moment you are signed in again; and when it still finds nobody, the box says so.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChatAvailability } from '../electron/brain/chat-availability';
import { sayLine } from '../electron/unbound/say-line';
import { UnboundSayAcks } from '../electron/unbound/say-ack';
import { SUBMIT_HINTS, UnboundTyping, type BoxRefill } from '../electron/unbound/typing';

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(resolve => setImmediate(resolve)); };

function world() {
  const state = { now: 1_000_000, signedIn: false, open: false };
  const availability = new ChatAvailability({ now: () => state.now });
  const acks = new UnboundSayAcks({ now: () => state.now, setTimer: () => 0, clearTimer: () => {}, journal: () => {} });
  const tried: string[] = [], opened: (BoxRefill | undefined)[] = [];
  /** The control window and the chat behind it: every line is a real try of Claude. */
  const send = ({ text, line }: { text: string; line?: number }) => { tried.push(text); queueMicrotask(() => acks.sent(line!)); setImmediate(() => { // accepted at once; what became of it, later
    if (state.signedIn) availability.success();
    else { const error = new Error('Not logged in · Please run /login'); availability.failure(error); availability.notice(error); acks.unanswered(line!); }
  }); };
  const typing = new UnboundTyping({ touch: () => true, acks, shortcut: { register: () => true, unregister: () => {} },
    say: (text, tag) => sayLine({ controlsAlive: () => true, interruptReply: () => null, send }, text, tag),
    outage: () => availability.out,
    input: { open: (_rect, _panel, refill) => { state.open = true; opened.push(refill); }, close: () => { state.open = false; }, destroy: () => {}, isOpen: () => state.open },
    state: () => 'unbound', window: () => ({ x: 0, y: 0, width: 1000, height: 600 }), askHead: async () => null, said: () => {}, clock: () => state.now });
  return { state, availability, typing, tried, opened };
}

test('signed in again, the next line typed in full screen reaches her: the box never refuses it for an outage seen earlier', async () => {
  const w = world();
  assert.deepEqual(await w.typing.submit('在吗'), { ok: true }); await settle();
  assert.equal(w.availability.view().state, 'unavailable');
  w.state.now += 30 * 86_400_000; w.state.signedIn = true;
  assert.deepEqual(await w.typing.submit('我登录好了'), { ok: true }); await settle();
  assert.deepEqual(w.tried, ['在吗', '我登录好了']);
  assert.equal(w.availability.view().state, 'ok', 'and that line is what ends the outage');
});

test('still out: she said why the first time, so the second line comes back in the box with the reason, not in silence', async () => {
  const w = world();
  await w.typing.submit('在吗'); await settle();
  assert.equal(w.opened.length, 0, 'the first time she says it herself: nothing opens over her');
  w.state.now += 5_000;
  await w.typing.openFromShortcut();
  assert.equal(w.opened.at(-1)!.text, '在吗', 'the user opens it: the words are still there');
  await w.typing.submit('在吗？还在吗'); await settle();
  assert.deepEqual(w.tried, ['在吗', '在吗？还在吗']);
  assert.equal(w.opened.length, 2, 'the box opened again by itself');
  assert.deepEqual(w.opened[1], { text: '在吗？还在吗', hint: SUBMIT_HINTS.unavailable });
});
