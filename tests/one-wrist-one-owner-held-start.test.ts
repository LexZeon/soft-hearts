// One wrist, one owner, the hole the trial of 2026-12-21 found (docs/claude/2026-12-20-one-wrist-one-owner.md 「起手被按住」): while she listens
// (T-790) her action's clock stands, so a wave her reply asked for can sit at the start of its ease-in for seconds. It had written one frame,
// so it counted as hers to finish: a newer reply, or 新对话, could not take it back, and the old greeting waved ~3 s later. A clip still easing in
// AND held is not yet started: it goes. One that runs, or has eased in, is finished as before. The small window's real frame loop, Gene.
import test from 'node:test';
import assert from 'node:assert/strict';
import { turnHandsRun, type TurnHandsCase, type TurnHandsRun } from './helpers/turn-hands-run';

/** The highest the right wrist gets above where it began (mm): a wave raises it by several hundred. */
const raised = (r: TurnHandsRun) => Math.max(...r.frames.map(x => x.wrist.y)) - r.frames[0].wrist.y;
const fps = 30;
const base: TurnHandsCase = { fps, beat: null, waveAt: 0.2, waveTurn: 'reply-old', seconds: 8, held: { from: 16, until: 100 } };

test('held near its start, alone: the wave waits and then plays whole', async () => {
  const r = await turnHandsRun(base);
  assert.ok(raised(r) > 250, `she waves once she is free (${raised(r).toFixed(0)} mm)`);
});

test('held near its start, a newer reply: the old wave never goes up', async () => {
  const r = await turnHandsRun({ ...base, next: { at: 0.8, turn: 'reply-new' } });
  assert.ok(raised(r) < 120, `her hand stays low (${raised(r).toFixed(0)} mm)`);
});

for (const via of ['user', 'direct'] as const) {
  test(`held near its start, a new conversation (${via}): the old wave never goes up`, async () => {
    const r = await turnHandsRun({ ...base, scope: { frame: 24, via } });
    assert.ok(raised(r) < 120, `her hand stays low (${raised(r).toFixed(0)} mm)`);
  });
}

test('running (not held), a newer reply while it eases in: finished as before', async () => {
  const r = await turnHandsRun({ ...base, held: undefined, next: { at: 0.6, turn: 'reply-new' } });
  assert.ok(raised(r) > 250, `the started wave goes on (${raised(r).toFixed(0)} mm)`);
});

test('held after it has eased in (the hand is up), a newer reply: finished as before', async () => {
  const r = await turnHandsRun({ ...base, held: { from: 45, until: 100 }, next: { at: 2, turn: 'reply-new' } });
  assert.ok(raised(r) > 250, `the raised wave goes on (${raised(r).toFixed(0)} mm)`);
  assert.ok(r.frames.slice(110, 140).some(x => x.wav > 0), 'still waving after it is let go on');
});

test('held near its start, the newer reply has its own wave: the old one is let go and the new one plays', async () => {
  const r = await turnHandsRun({ ...base, next: { at: 0.8, turn: 'reply-new', waveAfter: 1.6 } });
  const played = r.reports.filter(x => x.status === 'played').map(x => x.cueId);
  assert.ok(played.includes('cue-wave-b'), `the new reply's wave played (${JSON.stringify(r.reports.map(x => x.cueId + ':' + x.status))})`);
  assert.ok(raised(r) > 250, `and it goes up once she is free (${raised(r).toFixed(0)} mm)`);
});
