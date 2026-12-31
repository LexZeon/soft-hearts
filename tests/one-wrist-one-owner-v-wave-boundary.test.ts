// One wrist, one owner, third round B (Codex T-1904): the cheek, then a V of the same reply at F27, then a wave of that reply. In 3A the
// wave's 4.5 s bound counted the whole time the V was up, so a wave asked at 367 ms (the clock frame before F12) timed out at F147 while one
// asked at 400 ms was let through at F147 and played: one millisecond decided whether her greeting followed the V. Since 3B the bound counts
// only the time the hand keeps the wave waiting without a gesture up (window-turn-hands.ts held), so on both sides of that edge the wave
// waits for the V to be drawn to its end and starts on the same frame. Never both layers on the wrist.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bothLayers, turnHandsRun } from './helpers/turn-hands-run';

const say = (line: string) => { if (process.env.TURN_HANDS_REPORT === '1') console.log(line); };

for (const fps of [30, 60] as const) {
  test(`${fps} fps, cheek then V then a wave on either side of 3A's 400 ms edge (Codex T-1904): every one plays after the V, on the same frame`, async () => {
    const k = fps / 30, run = (waveFrame: number | null) => turnHandsRun({ fps, beat: 'hand-cheek', waveAt: waveFrame === null ? null : waveFrame / fps, beatTurn: 'reply-a', waveTurn: 'reply-a', seconds: 9, beat2: { word: 'v', frame: 27 * k } });
    const alone = await run(null), drawnUntil = alone.frames.filter(x => x.drawn).at(-1)!.f, starts: number[] = [];
    // The wave is sent at the start of its frame, on the clock of the frame before: F12 at 30 fps is 367 ms, F13 is exactly 400 ms, F14 433 ms.
    for (const frame of [12 * k, 13 * k, 14 * k]) {
      const r = await run(frame);
      say(`  ${fps} fps wave asked at ${Math.round((frame - 1) * 1000 / fps)} ms: ${JSON.stringify(r.reports.map(x => [x.status, x.how, Math.round(x.waitedMs ?? 0), x.f]))}, wave from F${r.waveFrom} (V drawn to F${drawnUntil}), both layers ${bothLayers(r)}`);
      assert.deepEqual(r.reports.map(x => [x.status, x.how]), [['played', 'after-hand']], `asked at F${frame}`);
      assert.ok(r.waveFrom > drawnUntil, 'after the V is drawn to its end');
      assert.equal(bothLayers(r), 0);
      starts.push(r.waveFrom);
    }
    assert.equal(new Set(starts).size, 1, `one start frame on both sides of the edge: ${starts.join(', ')}`);
  });
}

// Codex T-1914: the V's beat at 900 ms, the wave asked at exactly 400 ms. In 3A the outcome hung on the frame rate (30 Hz played at 4933 ms,
// 60 and 120 Hz timed out at 4917 and 4908 ms): the hand came free 2533 ms after the V's target reached zero at every rate, but that moment
// itself moved by a frame. With the V's time up off the bound, every rate plays it; when it starts still follows when the V's hand is down,
// which moves by about a 30 Hz frame between rates (Codex measured it), so the starts agree within two of them.
test('30, 60 and 120 Hz, V at 900 ms and a wave asked at 400 ms (Codex T-1914): the same answer at every rate, within two 30 Hz frames of the same time', async () => {
  const starts: number[] = [];
  for (const fps of [30, 60, 120] as const) {
    const r = await turnHandsRun({ fps, beat: 'hand-cheek', waveAt: (0.4 * fps + 1) / fps, beatTurn: 'reply-a', waveTurn: 'reply-a', seconds: 8, beat2: { word: 'v', frame: Math.round(0.9 * fps) } });
    const ms = Math.round((r.waveFrom - 1) * 1000 / fps);
    say(`  ${fps} Hz: ${JSON.stringify(r.reports.map(x => [x.status, x.how, Math.round(x.waitedMs ?? 0)]))}, wave from F${r.waveFrom} (${ms} ms), both layers ${bothLayers(r)}`);
    assert.deepEqual(r.reports.map(x => [x.status, x.how]), [['played', 'after-hand']], `${fps} Hz`);
    assert.equal(bothLayers(r), 0);
    starts.push(ms);
  }
  assert.ok(Math.max(...starts) - Math.min(...starts) <= 67, `starts within two 30 Hz frames: ${starts.join(', ')} ms`);
});
