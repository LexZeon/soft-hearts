// electron/safety/preload-subscribe.ts: the page keeps one IPC listener per channel. With one per subscriber, the eleven places of the control
// window that follow the current character made Node warn "MaxListenersExceededWarning ... 11 desk:characters listeners" (2026-12-21).
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { createSubscriber } from '../electron/safety/preload-subscribe';

test('however many places subscribe, the channel has one listener and each place gets every value', () => {
  const ipc = new EventEmitter(), subscribe = createSubscriber(ipc), got: string[] = [];
  const stops = Array.from({ length: 20 }, (_, i) => subscribe<string>('desk:characters', value => got.push(`${i}:${value}`)));
  assert.equal(ipc.listenerCount('desk:characters'), 1);
  ipc.emit('desk:characters', {}, 'a');
  assert.deepEqual(got, Array.from({ length: 20 }, (_, i) => `${i}:a`));
  stops.forEach(stop => stop());
  assert.equal(ipc.listenerCount('desk:characters'), 0, 'the last one to stop takes the listener with it');
});

test('each subscriber stops only itself; the same function twice is two subscriptions', () => {
  const ipc = new EventEmitter(), subscribe = createSubscriber(ipc);
  let calls = 0;
  const callback = () => { calls++; };
  const first = subscribe('x', callback), second = subscribe('x', callback);
  ipc.emit('x', {}, 1); assert.equal(calls, 2);
  first(); first();
  ipc.emit('x', {}, 2); assert.equal(calls, 3);
  second();
  ipc.emit('x', {}, 3); assert.equal(calls, 3);
});

test('a stop function kept from before the channel emptied does not silence those who came later', () => {
  const ipc = new EventEmitter(), subscribe = createSubscriber(ipc);
  let calls = 0;
  const old = subscribe('x', () => {});
  old();
  subscribe('x', () => { calls++; });
  old();
  ipc.emit('x', {}, 1);
  assert.equal(calls, 1);
  subscribe('x', () => {});
  assert.equal(ipc.listenerCount('x'), 1, 'the channel is still known: no second listener');
});

test('channels are apart', () => {
  const ipc = new EventEmitter(), subscribe = createSubscriber(ipc), got: unknown[] = [];
  subscribe('x', value => got.push(value)); subscribe('y', value => got.push(['y', value]));
  ipc.emit('y', {}, 1); ipc.emit('x', {}, 2);
  assert.deepEqual(got, [['y', 1], 2]);
});
