/**
 * Her line after waiting for your answer (「等你回话」) and her answer to your touch, in the app's own wiring (tests/helpers/own-lines-app.ts): each is
 * thought of with the user's own things, so someone else sitting down meanwhile does not get to see it (docs/claude/2026-12-25-who-sits-there.md).
 * Made-up lines only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, flush, SEC } from './helpers/own-lines-app';

test('she thinks of her line after a wait and someone else sits down meanwhile: it is not shown; with the user still there it is', async () => {
  for (const visitor of [true, false]) {
    const a = await app(undefined, '{"text":"还在忙吗"}');
    try {
      let asked = 0;
      await a.wait(() => { a.thinking.during = () => { asked++; a.who.visitor = visitor; }; });
      assert.equal(asked, 1, 'she was asked once');
      assert.equal(a.offered.length, visitor ? 0 : 1, String(visitor));
    } finally { await a.done(); }
  }
});

test('she thinks of her answer to a touch and someone else sits down meanwhile: it is not shown; with the user still there it is', async () => {
  for (const visitor of [true, false]) {
    const a = await app('{"action":"speak","text":"干嘛戳我"}');
    try {
      a.chain(false);
      let asked = 0;
      a.thinking.during = () => { asked++; a.who.visitor = visitor; };
      await a.step(60);
      a.gate.setScope(`scope:${a.mood.get().token}`);
      assert.equal(a.mood.touchAttention('capped', { gapMs: SEC, perHour: 9 }), true);
      assert.equal(a.loop.loop.offerOpportunity(a.mood.get().snapshot.cue!, 'touch'), true);
      await flush();
      assert.equal(asked, 1);
      assert.equal(a.offered.length, visitor ? 0 : 1, String(visitor));
    } finally { await a.done(); }
  }
});
