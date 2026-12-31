// T-1972 (docs/claude/2026-12-26-codex-red-b.md): with several on stage, a line for one of them that comes back must not be joined to the
// words being typed for another, nor take the box from under them: the next Enter would send those words to the first one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate as tick } from 'node:timers/promises';
import { admitHandedLine, handedLineUnanswered, setHandedLineGate, turnOwnerFor } from '../electron/brain/handed-line-gate';
import { UnboundSayAcks } from '../electron/unbound/say-ack';
import { UnboundTyping, type TypingPorts } from '../electron/unbound/typing';
import { BoxLine } from '../src/unbound/input-line';

/** Guests A and B. A line for A is on its way; then the box is opened for `draftFor` and a draft typed; then A's line finds nobody. */
async function replay(draftFor: 'A' | 'B') {
  let now = 1000, to: string | null = 'A', open = false, field = '';
  const sent: { line: number; text: string; owner: string | null }[] = [];
  const box = new BoxLine();
  const acks = new UnboundSayAcks({ now: () => now, setTimer: () => 1, clearTimer: () => {}, journal: () => {} });
  const ports: TypingPorts = {
    touch: () => true, shortcut: { register: () => true, unregister: () => {} }, acks, outage: () => true,
    say(text, tag) {
      const line = tag!.line;
      acks.own(line, to);
      queueMicrotask(() => { const accept = admitHandedLine(line); sent.push({ line, text, owner: turnOwnerFor(line) }); accept!(); });
      return 'sent';
    },
    addressee: { get: () => to, set: id => { to = id; } },
    input: { open(_rect, _panel, refill) { open = true; field = box.opened(field, refill, to ?? 'primary'); }, close: () => { open = false; }, destroy: () => {}, isOpen: () => open },
    state: () => 'unbound', window: () => ({ x: 0, y: 0, width: 900, height: 600 }), askHead: async () => null, said: () => {}, clock: () => now,
  };
  const typing = new UnboundTyping(ports);
  const enter = async () => { const opened = box.handed(field); const result = await typing.submit(field); box.settled(); if (result.ok && opened === box.opens) field = ''; await tick(); };
  const click = async (who: 'A' | 'B') => { to = who; typing.click({ head: null, menu: false } as never); await tick(); };
  setHandedLineGate(acks);
  await click('A');
  field = 'A的纸船'; await enter();
  now += 500; await click(draftFor);
  field = `${draftFor}的风筝`; typing.typed();
  now += 1000; handedLineUnanswered(sent[0]!.line); await tick();
  return { now: () => ({ field, to, open }), sent, enter, click, typing, done: () => { setHandedLineGate(null); typing.quit(); } };
}

test('T-1972: the draft being typed for B stays B’s; A’s line comes back after it went', async () => {
  const r = await replay('B');
  try {
    assert.deepEqual(r.now(), { field: 'B的风筝', to: 'B', open: true });
    await r.enter();
    assert.deepEqual(r.sent.slice(1).map(one => [one.text, one.owner]), [['B的风筝', 'B']]);
    assert.deepEqual(r.now(), { field: 'A的纸船', to: 'A', open: true });
  } finally { r.done(); }
});

test('T-1972: Esc on B’s box brings A’s line up, alone', async () => {
  const r = await replay('B');
  try {
    r.typing.cancel(); await tick();
    assert.deepEqual(r.now(), { field: 'A的纸船', to: 'A', open: true });
  } finally { r.done(); }
});

test('T-1972: clicking A while B’s draft is in the box does not carry the draft over to A', async () => {
  const r = await replay('B');
  try {
    await r.click('A');
    assert.deepEqual(r.now(), { field: 'A的纸船', to: 'A', open: true });
  } finally { r.done(); }
});

test('T-1972: both for A: the returned line goes in front of what is being typed, as before', async () => {
  const r = await replay('A');
  try { assert.deepEqual(r.now(), { field: 'A的纸船 A的风筝', to: 'A', open: true }); } finally { r.done(); }
});
