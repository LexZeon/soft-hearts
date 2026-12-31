// One wrist, one owner, third round out in full-screen Unbound (docs/claude/2026-12-20-one-wrist-one-owner.md 第三轮; Codex T-1834, T-1841):
// the page's own frame order (tests/helpers/turn-hands-full.ts). Reply A: a hand at her cheek, then the judgment's wave 0.8 s later; the wave
// waits for the hand to come down, asks for its clip, and starts when it comes back. Reply B (with its own cheek, and its own wave 1.6 s
// later) reaches the page somewhere in that time. The old wave that has not started is withdrawn; B's cheek and B's wave both happen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HER_ACTION_DETAILS } from '../shared/actions';
import { fullTurnRun, type FullTurnCase, type FullTurnRun } from './helpers/turn-hands-full';

const say = (line: string) => { if (process.env.TURN_HANDS_REPORT === '1') console.log(line); };
const base = (fps: 30 | 60, over: Partial<FullTurnCase> = {}): FullTurnCase => ({ fps, beat: 'hand-cheek', waveAt: 0.8, seconds: 14, loadFrames: Math.round(fps / 5), ...over });
const writes = (r: FullTurnRun, id: string) => r.frames.filter(x => x.act === id).length;
/** Frames from a clip's first write to its last (a held key may leave one frame inside unchanged). */
const span = (r: FullTurnRun, id: string) => { const f = r.frames.filter(x => x.act === id); return f.length ? f.at(-1)!.f - f[0].f + 1 : 0; };
const armAfter = (r: FullTurnRun, from: number) => r.frames.filter(x => x.f >= from && x.wrote).length;
const answersOf = (r: FullTurnRun, id: string) => r.reports.filter(x => x.cueId === id);

for (const fps of [30, 60] as const) {
  test(`${fps} fps, full screen: B (a cheek and its own wave) reaches the page while A's wave loads: A withdrawn once, B's cheek and B's wave whole`, async () => {
    const alone = await fullTurnRun(base(fps));
    const asked = alone.requested!.find(x => x.cueId === 'cue-wave')!.f;
    assert.ok(alone.waveFrom > asked);
    for (const frame of [asked + 1, alone.waveFrom - 1]) {
      const r = await fullTurnRun(base(fps, { next: { frame, beat: 'hand-cheek', waveAfter: 1.6 } }));
      const a = answersOf(r, 'cue-wave'), b = answersOf(r, 'cue-wave-b');
      say(`  full ${fps} fps, B at F${frame} (A asked F${asked}, alone starts F${alone.waveFrom}): A wrote ${writes(r, 'cue-wave')}, A ${JSON.stringify(a.map(x => [x.f, x.how, x.detail]))}; B cheek ${armAfter(r, frame)} frames; B wave ${writes(r, 'cue-wave-b')} frames ${JSON.stringify(b.map(x => [x.f, x.status, x.how]))}`);
      assert.equal(writes(r, 'cue-wave'), 0, `B at F${frame}: the old wave never writes`);
      assert.deepEqual(a.map(x => [x.f, x.status, x.how, x.detail]), [[frame, 'busy', 'dropped', HER_ACTION_DETAILS.turnGone]]);
      assert.ok(armAfter(r, frame) >= Math.round(fps * 1.2), 'B\'s cheek is up');
      assert.ok(Math.abs(span(r, 'cue-wave-b') - span(alone, 'cue-wave')) <= 1, `B's own wave plays whole (${span(r, 'cue-wave-b')} frames, alone ${span(alone, 'cue-wave')}; the clip's 30 fps keys land on another frame phase)`);
      assert.deepEqual(b.map(x => x.status), ['played']);
    }
  });
}

test('30 fps, full screen: A\'s wave already started when B comes: kept (never cut)', async () => {
  const alone = await fullTurnRun(base(30));
  const r = await fullTurnRun(base(30, { next: { frame: alone.waveFrom + 1, beat: 'hand-cheek' } }));
  assert.equal(writes(r, 'cue-wave'), writes(alone, 'cue-wave'));
  assert.deepEqual(answersOf(r, 'cue-wave').map(x => x.status), ['played']);
});

test('30 fps, full screen: A\'s late cue after B began never starts; B\'s cheek is whole', async () => {
  const r = await fullTurnRun(base(30, { waveAt: null, waveFrame: 70, seconds: 10, loadFrames: 0, next: { frame: 60, beat: 'hand-cheek' } }));
  assert.equal(writes(r, 'cue-wave'), 0);
  assert.deepEqual(answersOf(r, 'cue-wave').map(x => [x.f, x.status, x.how, x.detail]), [[70, 'busy', 'dropped', HER_ACTION_DETAILS.turnGone]]);
  assert.ok(armAfter(r, 60) >= 36, 'B\'s cheek is up');
  assert.equal(r.dropped.length, 0);
});
