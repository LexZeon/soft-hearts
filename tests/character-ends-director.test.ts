import assert from 'node:assert/strict';
import test from 'node:test';
import { Director, type DirectorAction, type DirectorWorld } from '../src/unbound/director/director';
import { releaseHeldOnCharacter } from '../src/unbound/character-change';
import { FigureSoft } from '../src/unbound/figure-soft';
import type { PeekReport, PeekCancelReason } from '../shared/unbound/director';

function example() {
  const reports: PeekReport[] = [];
  const action: DirectorAction = { id: 'close-moment', begin({ id }) {
    let reason: PeekCancelReason | null = null;
    return {
      id, pressM: 0.012, cameraDipM: 0.02,
      get phase() { return reason ? 'back' as const : 'hold' as const; },
      get cancelled() { return reason; }, cancel(r) { reason = r; },
      next() { throw Error('retired action still advances'); },
    };
  } };
  const director = new Director([action], { reset() {} } as never, r => reports.push(r));
  const world = {} as DirectorWorld;
  const start = (id: string) => director.command({ type: 'start', id, plan: { action: 'close-moment' } as never, trial: false, armAfterMs: 0 }, world);
  start('old');
  let cuts = 0;
  const release = () => releaseHeldOnCharacter({ director, press: { cutSoftPress() { cuts++; } },
    pulls: { cancel() {} }, nearReturn: { cancel() {} }, fog: { clear() {} } });
  return { director, reports, release, start, world, cuts: () => cuts };
}

for (const backing of [false, true]) test('another character ends the old ' + (backing ? 'return' : 'kiss') + ' immediately', () => {
  const { director, reports, release, start, world, cuts } = example();
  if (backing) director.cancel('pull');
  assert.ok(director.softPressM > 0);
  release();
  assert.equal(director.active, false);
  assert.equal(director.lastId, null);
  assert.equal(director.softPressM, 0);
  assert.equal(director.cameraDipM, 0);
  assert.equal(cuts(), 1);
  let rests = 0;
  director.frame(1 / 60, world, { sense: null, intentIdle: true, setPoseTargets() { rests++; } });
  assert.equal(rests, 1);
  release();
  assert.deepEqual(reports.filter(r => r.phase === 'done'), [{ id: 'old', phase: 'done', cancelled: backing ? 'pull' : 'input' }]);
  start('new');
  director.command({ type: 'cancel', id: 'old', reason: 'pull' }, world);
  assert.equal(director.lastId, 'new');
  assert.equal(director.softPressM, .012);
  assert.equal(director.cancelled, null);
});

test('a shared mesh loses the pressure spring without resetting other tools', () => {
  const calls: boolean[] = [];
  const soft = Object.assign(Object.create(FigureSoft.prototype), {
    closer: { depth: .2 }, layer: { tools: [{ name: 'eyes', cut() { assert.fail(); } }, { name: 'press', cut(drop: boolean) { calls.push(drop); } }] },
  });
  soft.cutPress();
  assert.deepEqual(calls, [true]);
  assert.equal(soft.closer, null);
});
