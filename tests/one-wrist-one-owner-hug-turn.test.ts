// Round 3D (Codex T-1960, taken over by Claude; Codex T-1929's nine groups): the small window's hug where she stands and her wave in the same
// reply. The window's kiss / hug is off as shipped (shared/behaviors/speech-beats/knobs.ts windowCloseMoments): the hug plays nothing and the
// wave is exactly the wave alone, at 30 and 60 fps, whenever the wave comes (the reply's tail, or the judgment 400 / 1600 ms later). That is
// what this file guards. Switched on in memory only, the hug does not hold both arms for its whole span: what it does today is written in
// docs/claude/2026-12-20-one-wrist-one-owner.md (3D) from TURN3D_REPORT=1 runs of this file, and the option must stay off until the hug
// claims both arms (the claim is not built here). Only what already holds with it on is checked: one answer for the wave, never cut.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPEECH_BEAT_WINDOW } from '../shared/behaviors/speech-beats/knobs';
import { turnHandsRun, type TurnHandsCase, type TurnHandsRun } from './helpers/turn-hands-run';

const REPORT = process.env.TURN3D_REPORT === '1';
function ranges(fs: number[]): string {
  const out: [number, number][] = [];
  for (const f of fs) { const last = out.at(-1); if (last && last[1] === f - 1) last[1] = f; else out.push([f, f]); }
  return out.length ? `${out.map(([a, b]) => a === b ? `F${a}` : `F${a}–${b}`).join(',')} (${fs.length})` : 'none';
}
function wrists(r: TurnHandsRun) {
  const at = (pick: (x: TurnHandsRun['frames'][number]) => boolean) => r.frames.filter(pick).map(x => x.f);
  return {
    armR: at(x => x.arm > 0), armL: at(x => (x.armL ?? 0) > 0), clipR: at(x => x.wav > 0), clipL: at(x => (x.wavL ?? 0) > 0),
    bothR: at(x => x.arm > 0 && x.wav > 0), bothL: at(x => (x.armL ?? 0) > 0 && (x.wavL ?? 0) > 0),
    told: r.reports.map(x => `${x.status}${x.how ? '/' + x.how : ''}${x.detail ? '/' + x.detail : ''}@F${x.f}`),
  };
}
const show = (tag: string, x: ReturnType<typeof wrists>) => {
  if (REPORT) console.log(tag, JSON.stringify({ armR: ranges(x.armR), armL: ranges(x.armL), clipR: ranges(x.clipR), clipL: ranges(x.clipL),
    bothR: ranges(x.bothR), bothL: ranges(x.bothL), told: x.told }));
};
const run = (fps: 30 | 60, hug: boolean, on: boolean, waveAt: number | null) => turnHandsRun({ fps, beat: hug ? 'hug' : null, closeMoments: on,
  waveAt, beatTurn: 'reply-hug', waveTurn: 'reply-hug', seconds: 13 } satisfies TurnHandsCase);

test('the window\'s kiss / hug is off as shipped (on, the hug does not hold both arms for its whole span: see the record, 3D)', () =>
  assert.equal(SPEECH_BEAT_WINDOW.windowCloseMoments, false));

for (const fps of [30, 60] as const) {
  test(`${fps} fps: the hug where she stands and her wave in one reply (Codex T-1929's groups)`, async () => {
    show(`${fps} hug alone, on`, wrists(await run(fps, true, true, null)));
    for (const at of [0, 0.4, 1.6]) { // the tail's wave (before the first frame); the judgment's at 400 / 1600 ms
      const alone = await run(fps, false, true, at), off = await run(fps, true, false, at), on = await run(fps, true, true, at);
      const a = wrists(alone), o = wrists(off), w = wrists(on), tag = `${fps} fps, wave at ${at} s`;
      show(`${tag}: wave alone`, a); show(`${tag}: hug + wave, off`, o); show(`${tag}: hug + wave, on`, w);
      // Off (as shipped): the window refuses the hug, nothing of it plays, the wave is exactly the wave alone.
      assert.equal(off.beatAccepted, false, `${tag}, off: the hug is not played`);
      assert.deepEqual(o, a, `${tag}, off: the wave as alone`);
      assert.deepEqual(off.frames.map(x => x.wav.toFixed(9)), alone.frames.map(x => x.wav.toFixed(9)), `${tag}, off: frame for frame`);
      // On, in memory only: one answer, and a wave that started is never cut.
      assert.equal(w.told.length, 1, `${tag}, on: one answer`);
      if (w.clipR.length) assert.equal(w.clipR.length, a.clipR.length, `${tag}, on: a wave that starts is whole`);
    }
  });
}
