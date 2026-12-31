// A full-screen pull asks the host first (IPC); the answer arrives later. It belongs to the press that asked it only (src/unbound/pull-input.ts
// `press`; 12-05, Codex C-461 item 6, docs/claude/2026-12-05-fullscreen-physics-stance-fixes.md). Before, a cancelled press's late transport
// failure dropped the press now in hand without letting her leg go: after the release her weight stayed on one foot. The real UnboundPull
// runs here; the figure records only the stance it is told, and the two requests are held by the test.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PerspectiveCamera } from 'three';
import { parsePullAnswer } from '../shared/unbound/pull';
import { UnboundPull, type StagePullHit, type UnboundPullAnswer, type UnboundPullFigure } from '../src/unbound/pull-input';

/** `sharedHit`: the figure hands out one hit object for every press (allowed: nothing promises a new one), so only the press's own identity tells two presses apart. */
function rig(sharedHit: boolean) {
  const requests: Array<{ accept(): void; fail(): void }> = [];
  let clock = 0;
  const seen = { stance: null as 'right' | 'left' | null };
  const leg: StagePullHit = { part: 'leg', group: 'leg', side: 'left', heightPx: 400 };
  const body: UnboundPullFigure = {
    rootM: { x: 0, z: -8 }, heightM: 1.6, report: { steps: 0 },
    pullHit: () => sharedHit ? leg : { ...leg },
    pullStart: () => true, pullTo() {}, pullEnd() {}, setPullStance() {},
    pullShownM: () => ({ x: 0, z: 0 }), followTo() {}, holdStance: next => { seen.stance = next; },
  };
  const pull = new UnboundPull({
    figure: () => body, view: () => ({ camera: new PerspectiveCamera(), width: 1600, height: 1000 }),
    eligible: () => true, clock: () => clock, clampX: x => x, clampDepth: d => d,
    send: async message => {
      if (message.phase !== 'start') return;
      return new Promise<UnboundPullAnswer>((resolve, reject) => {
        requests.push({ accept: () => resolve(parsePullAnswer({ accepted: true })!), fail: () => reject(new Error('request failed')) });
      });
    },
  });
  const flush = () => new Promise<void>(resolve => setImmediate(resolve));
  async function drag() {
    assert.ok(pull.down(200, 200));
    clock += 300;
    pull.move(350, 200);
    clock += 300;
    pull.frame();
    await flush();
  }
  return { pull, requests, seen, drag, flush };
}

for (const sharedHit of [false, true]) {
  test(`a late transport failure for a cancelled drag cannot strand the support leg of a later drag (one hit object for every press: ${sharedHit})`, async () => {
    const { pull, requests, seen, drag, flush } = rig(sharedHit);
    await drag();
    assert.equal(requests.length, 1);
    pull.cancel();
    await drag();
    assert.equal(requests.length, 2);
    requests[1]!.accept();
    await flush();
    assert.equal(seen.stance, 'right', 'the second drag really owns the support foot');
    requests[0]!.fail();
    await flush();
    assert.equal(seen.stance, 'right', 'the old failure left the second drag alone');
    pull.up();
    assert.equal(seen.stance, null, 'releasing the second drag restores the scene stance');
  });
}

test('a late acceptance for a cancelled drag does not take the later drag; its own failure leaves both feet down', async () => {
  const { pull, requests, seen, drag, flush } = rig(true);
  await drag();
  pull.cancel();
  await drag();
  assert.equal(requests.length, 2);
  requests[0]!.accept();
  await flush();
  assert.equal(seen.stance, null, 'the first answer is nobody\'s now: no foot is held');
  requests[1]!.fail();
  await flush();
  pull.up();
  assert.equal(seen.stance, null);
});
