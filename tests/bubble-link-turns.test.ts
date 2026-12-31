// The page sees a new reply at its first piece (src/unbound/bubble-link.ts, wrist round 3B): an empty placeholder or a beats piece reaches
// her hands' turn order before the director, the gate or the beats, so an older reply's action still on its way is withdrawn the frame the
// reply arrives, not when the opening beat lets its words out (Codex T-1860, T-1863). Done, error and pieces without an id are no new reply.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bubbleLink } from '../src/unbound/bubble-link';
import type { UnboundBubble } from '../shared/unbound/scene';

const link = () => {
  const log: string[] = [];
  const director = { currentCue: {}, setCue: () => log.push('director') };
  const gate = { settleBefore: () => log.push('settle'), receive: () => log.push('gate') };
  const her = { replyMoved: () => log.push('moved'), play: () => undefined, turnHands: { turn: (id: string) => log.push(`turn ${id}`) } };
  const beats = { receive: () => log.push('beats') };
  return { log, send: bubbleLink({ director, gate, her, beats } as never) };
};

test('a reply\'s first piece (the empty placeholder) is seen as a new turn first, before the gate may hold it', () => {
  const { log, send } = link();
  send({ type: 'delta', id: 'reply-b', text: '' } as UnboundBubble);
  assert.deepEqual(log[0], 'turn reply-b');
  assert.ok(log.includes('gate'));
});

test('a beats piece is seen too, before the beats are received', () => {
  const { log, send } = link();
  send({ type: 'beats', id: 'reply-c', beats: [] } as unknown as UnboundBubble);
  assert.deepEqual(log.slice(0, 2), ['turn reply-c', 'settle']);
});

test('done, error and a piece without an id are no new turn', () => {
  const { log, send } = link();
  send({ type: 'done', id: 'reply-b' } as UnboundBubble);
  send({ type: 'error', id: 'reply-b', message: 'x' } as unknown as UnboundBubble);
  send({ type: 'delta', id: '', text: 'x' } as UnboundBubble);
  assert.equal(log.filter(x => x.startsWith('turn')).length, 0);
});
