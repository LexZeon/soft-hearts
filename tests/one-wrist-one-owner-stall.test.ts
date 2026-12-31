// Round 3D (Codex T-1959, taken over by Claude; Codex T-1930's fourteen cases): full screen, a V and a wave in the same line, with long frames.
// A hand beat the player took holds her hand until its request comes (BEAT_CLAIM_MS of the clock, and of the animation's own time: a long
// frame moves the animation at most 100 ms). The cap ends a claim only when the page really stops (its animation stands still for
// BEAT_CLAIM_CAP_MS of the clock): before round 3D it counted from the moment the beat was taken, so one stall of 1934 ms or more that ended
// let the wave take the hand first and the V was left out whole. Expected in every case: the V is whole and frame for frame as the V alone with
// the same stall until the wave starts; the wave never takes the hand mid-V (it starts after the V's hand came down); never both on one wrist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fullTurnRun, REPLY_AT_S, type FullTurnCase, type FullTurnRun } from './helpers/turn-hands-full';
import { armSurprise, wristJerk } from './helpers/turn-hands-run';
import { BEAT_CLAIM_CAP_MS } from '../src/unbound/window-mode/window-turn-hands';

const REPORT = process.env.TURN3D_REPORT === '1';
const wrote = (r: FullTurnRun) => r.frames.filter(x => x.wrote).map(x => x.f);
const both = (r: FullTurnRun) => r.frames.filter(x => x.arm > 0 && x.wav > 0).length;
const told = (r: FullTurnRun) => r.reports.map(x => `${x.status}/${x.how ?? ''}`);
function report(tag: string, r: FullTurnRun, fps: number) {
  if (!REPORT) return;
  const w = wrote(r);
  console.log(JSON.stringify({ tag, words: r.wordsAt, v: w.length ? `F${w[0]}–${w.at(-1)} (${w.length})` : 'none', wave: r.waveFrom, both: both(r), dropped: r.dropped.length,
    told: r.reports.map(x => `${x.status}/${x.how ?? ''}/${x.detail ?? ''}@F${x.f}`), asked: r.requested?.map(x => x.f), jerk: Math.round(wristJerk(r, fps)), surprise: +armSurprise(r).toFixed(3) }));
}

/**
 * The V is whole and as the V alone (same stall) until the wave starts; the wave plays once after it, or, when the stall pushed its wait past
 * the cue's own life less its loading time (HER_ACTION_CUE_MS - WAIT_LOAD_MARGIN_MS = 5.5 s from the cue; without a stall it starts about
 * 4.5 s after it), is answered busy once and never starts: `extraMs`, the clock the stall added past normal frames, decides which.
 */
function whole(tag: string, r: FullTurnRun, alone: FullTurnRun, extraMs: number) {
  assert.equal(r.dropped.length, 0, `${tag}: the V is not left out`);
  assert.deepEqual(wrote(r), wrote(alone), `${tag}: the V is whole (F${wrote(r)[0]}–${wrote(r).at(-1)}, alone F${wrote(alone)[0]}–${wrote(alone).at(-1)})`);
  assert.equal(both(r), 0, `${tag}: never both on the wrist`);
  const answer = told(r);
  if (extraMs < 800) assert.deepEqual(answer, ['played/after-hand'], `${tag}: the wave plays once, after the hand`);
  else if (extraMs > 1100) assert.deepEqual(answer, ['busy/timeout'], `${tag}: past the cue's life: answered busy once`);
  else assert.ok(answer.length === 1 && ['played/after-hand', 'busy/timeout'].includes(answer[0]), `${tag}: one answer (${answer})`);
  if (answer[0] === 'busy/timeout') assert.equal(r.waveFrom, 0, `${tag}: a wave answered busy never starts`);
  else assert.ok(r.waveFrom > wrote(r).at(-1)!, `${tag}: the wave starts after the V (F${r.waveFrom})`);
  for (let i = 0; i < (r.waveFrom || r.frames.length + 1) - 1; i++) assert.ok(r.frames[i].wrist.distanceTo(alone.frames[i].wrist) < 1e-6, `${tag}: F${i + 1} as the V alone`);
}

test('the run does not depend on how fast the machine is: slow real frames change no frame', async () => {
  const c: FullTurnCase = { fps: 30, beat: 'v', waveAt: null, seconds: 3 };
  const slow = () => { for (const end = performance.now() + 120; performance.now() < end;); }; // short-wait-ok: not a wait, a frame made slow on purpose (a busy machine)
  const quick = await fullTurnRun(c), busy = await fullTurnRun({ ...c, watch: slow });
  assert.equal(busy.wordsAt, quick.wordsAt, 'her words come out on the same frame');
  assert.deepEqual(wrote(busy), wrote(quick), 'the V on the same frames');
});

for (const fps of [30, 60] as const) {
  const k = fps / 30;
  let taken = 0; // the frame her words (and the V with them) come out: the opening holds them for a moment after the reply reached the page
  const base: FullTurnCase = { fps, beat: 'v', waveAt: 0, seconds: 7 }; // the line's wave reaches the page with her words, waiting for them

  test(`${fps} fps: no stall: the V is whole and the wave waits for it`, async () => {
    const r = await fullTurnRun(base);
    taken = r.wordsAt;
    assert.ok(taken > Math.round(REPLY_AT_S * fps), `her words (and the V) come out after the opening (F${taken})`);
    whole('no stall', r, await fullTurnRun({ ...base, waveAt: null }), 0);
    report(`${fps} none`, r, fps);
  });

  // Codex T-1930's long frames after taking the V (ms), and the cap's edges (Codex T-1959: 1933 / 1934 were the old edge at 30 fps).
  const stalls = fps === 30 ? [433, 434, 466, 467, 499, 500, 501, 1933, 1934, 1999, 2000, 2001, 3000] : [500, 1966, 1999, 2000, 2001];
  test(`${fps} fps: one long frame right after the V was taken, up to and across the ${BEAT_CLAIM_CAP_MS} ms cap: the V is whole, the wave after it`, async () => {
    for (const ms of stalls) {
      const longFrame = { frame: taken + 1, ms };
      const r = await fullTurnRun({ ...base, longFrame });
      report(`${fps} +${ms}`, r, fps);
      whole(`+${ms} ms`, r, await fullTurnRun({ ...base, waveAt: null, longFrame }), ms - 1000 / fps);
    }
  });

  test(`${fps} fps: a stall that ends, spread over frames, or after the V began`, async () => {
    const cases: [string, Partial<FullTurnCase>][] = [
      ['three frames, then 400 ms', { longFrame: { frame: taken + 4 * k, ms: 400 } }],
      ['the V writing, then 850 ms', { longFrame: { frame: taken + 8 * k, ms: 850 } }],
      ['five frames of 500 ms', { longFrames: [1, 2, 3, 4, 5].map(i => ({ frame: taken + i, ms: 500 })) }],
      ['two frames of 1200 ms', { longFrames: [1, 2].map(i => ({ frame: taken + i, ms: 1200 })) }],
      ['500 ms, the clip four frames late', { longFrame: { frame: taken + 1, ms: 500 }, loadFrames: 4 * k }],
    ];
    for (const [tag, c] of cases) {
      const r = await fullTurnRun({ ...base, ...c });
      report(`${fps} ${tag}`, r, fps);
      const extra = [...(c.longFrame ? [c.longFrame] : []), ...(c.longFrames ?? [])].reduce((sum, l) => sum + l.ms - 1000 / fps, 0);
      whole(tag, r, await fullTurnRun({ ...base, ...c, waveAt: null, loadFrames: undefined }), extra);
    }
  });

  test(`${fps} fps: the page really stops (its animation stands still): the claim ends ${BEAT_CLAIM_CAP_MS} ms after its last step, never both`, async () => {
    const freeze = { from: taken + 1, to: taken + 90 * k }; // 3 s of standstill (the clip's first-write backstop does not run out in it)
    const r = await fullTurnRun({ ...base, freeze });
    report(`${fps} freeze`, r, fps);
    const capFrames = Math.ceil(BEAT_CLAIM_CAP_MS / (1000 / fps));
    assert.ok(r.requested!.length === 1 && r.requested![0].f >= taken + capFrames - 1 && r.requested![0].f <= taken + capFrames + 2,
      `the wave is let go about ${BEAT_CLAIM_CAP_MS} ms into the standstill (asked F${r.requested![0]?.f}, taken F${taken})`);
    assert.equal(both(r), 0, 'never both on the wrist');
    assert.equal(told(r).length, 1, 'one answer');
  });

  test(`${fps} fps: the controls: something with priority for a frame, her reply's error, no V`, async () => {
    const block = await fullTurnRun({ ...base, blockFrame: taken + 1 });
    report(`${fps} block`, block, fps);
    assert.equal(both(block), 0, 'priority for a frame: never both');
    assert.equal(told(block).length, 1, 'one answer');
    const error = await fullTurnRun({ ...base, errorFrame: taken + 1 });
    report(`${fps} error`, error, fps);
    assert.equal(error.waveFrom, 0, 'her reply ended in an error: no wave');
    assert.deepEqual(error.reports.map(x => `${x.status}/${x.how}`), ['busy/dropped'], 'dropped, answered once');
    const none = await fullTurnRun({ ...base, beat: null });
    report(`${fps} no V`, none, fps);
    assert.equal(none.waveFrom, none.wordsAt + 1, 'no V: the wave starts as her words come out');
  });
}
