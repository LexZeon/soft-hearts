/**
 * Asleep in full screen, as big as she sleeps when she gets there herself (docs/claude/2026-12-24-asleep-fullscreen.md, last section). Her place
 * was looked for with the camera of where she stood, but the page's eye height follows how far back she stands: near the screen nothing seemed to
 * fit until far back, and she was put there at half her size (on a portrait screen a fifth). Every bundled model and a made-up VRM, on five
 * screens, through the page's own camera (tests/helpers/unbound-asleep-page.ts); her head's drawn vertices on the window say how big she is.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { asleepPage, ASLEEP_SCREENS, type AsleepModel, type AsleepScreenName } from './helpers/unbound-asleep-page';
import { FloorFraming } from '../src/unbound/floor-framing';
import { WorldCamera } from '../src/unbound/camera';
import { UNITS_PER_M } from '../src/unbound/figure';

/**
 * Her head's height in % of the window once she had walked to her desk herself and slept there (the version before 2026-12-24, from 2.1 m; on the
 * 24 in screen from 1.2 m, because from 2.1 m it went back and forth between a seat and walking and had not settled after 40 s).
 */
const WALKED: Record<AsleepModel, Record<AsleepScreenName, number>> = {
  Gene: { laptop: 16.4, '24in': 15.4, '27in4K': 16.4, portrait: 10.2, ultrawide: 16.5 },
  Mumi: { laptop: 17.8, '24in': 16.7, '27in4K': 17.8, portrait: 11.2, ultrawide: 17.9 },
  One: { laptop: 17.4, '24in': 16.4, '27in4K': 17.8, portrait: 11.2, ultrawide: 17.9 },
  VRM: { laptop: 12.7, '24in': 11.9, '27in4K': 12.4, portrait: 8.2, ultrawide: 12.5 },
};
/** Most of her: in a skirt she kneels up at the desk (src/stage/sleep-hem.ts), and from there only her knees and shins (six of her 28 points) may be below the screen. */
const MOST = 0.78;
/** How much of her body shows (0..1), as her sleep judged it from where she lies. */
const body = (page: Awaited<ReturnType<typeof asleepPage>>) => (page.her.sleep.sleep.getState() as { bodySeen?: number } | null)?.bodySeen ?? 0;
/** Side on is fine; the desk pose sits a little past it on some screens. */
const SIDE_ON = 110;

for (const model of Object.keys(WALKED) as AsleepModel[]) {
  test(`${model}, asleep as her window opens near the screen: on every screen as big as she slept after walking there, head and all in view`, { timeout: 600_000 }, async () => {
    for (const on of Object.keys(ASLEEP_SCREENS) as AsleepScreenName[]) {
      const page = await asleepPage(model, on, { depthM: 2.1 });
      try {
        const first = page.frame('asleep'), start = page.seen();
        assert.ok(first.progress > 1.9 && first.choice.startsWith('desk'), `${on}: at her desk on the first frame (${first.choice}, ${first.progress.toFixed(2)})`);
        assert.ok(first.lids > 0.9, `${on}: her eyes are closed on the first frame (${first.lids.toFixed(2)})`);
        let off = first.off, walked = false, last = first;
        for (let i = 0; i < 60; i++) { last = page.frame('asleep'); off = Math.max(off, last.off); walked ||= last.walking; }
        const end = page.seen(), was = WALKED[model][on] / 100;
        for (const [when, seen] of [['first', start], ['after two seconds', end]] as const) {
          assert.ok(seen.height > was * 0.85 && seen.height < was * 1.15, `${on}, ${when}: her head is ${(seen.height * 100).toFixed(1)}% of the window, ${(was * 100).toFixed(1)}% when she walked there`);
          assert.ok(seen.gap > 0.03, `${on}, ${when}: all of her head is in view (${(seen.gap * 100).toFixed(1)}% to the nearest edge)`);
        }
        assert.ok(body(page) >= MOST, `${on}: most of her shows, not only her head (${(body(page) * 100).toFixed(0)}% of her body)`);
        assert.ok(!walked && Math.abs(last.depth - first.depth) < 0.02, `${on}: she does not walk`);
        assert.ok(Math.abs(last.eyeM - first.eyeM) < 0.005, `${on}: the camera is there with her at once (${first.eyeM.toFixed(3)} then ${last.eyeM.toFixed(3)} m)`);
        assert.ok(off < SIDE_ON, `${on}: never her back (${off.toFixed(0)}°)`);
      } finally { page.close(); }
    }
  });
}

test('asleep right at the screen: put back only until most of her shows, her head whole', { timeout: 600_000 }, async () => {
  for (const [model, on] of [['Gene', 'laptop'], ['Mumi', '24in'], ['One', 'portrait'], ['VRM', 'portrait']] as const) {
    const page = await asleepPage(model, on, { depthM: 0.7 });
    try {
      const first = page.frame('asleep'), seen = page.seen();
      assert.ok(first.choice.startsWith('desk') && first.lids > 0.9, `${model}, ${on}: at her desk, eyes closed (${first.choice}, ${first.lids.toFixed(2)})`);
      assert.ok(body(page) >= MOST && seen.gap > 0.03, `${model}, ${on}: ${(body(page) * 100).toFixed(0)}% of her body shows, her head ${(seen.gap * 100).toFixed(1)}% from the nearest edge`);
      assert.ok(seen.height > 0.11, `${model}, ${on}: and she is near (${(seen.height * 100).toFixed(1)}% at ${first.depth.toFixed(2)} m)`);
    } finally { page.close(); }
  }
});

test('asleep where she already fits: one pose through her own camera, she does not get up a moment later', { timeout: 600_000 }, async () => {
  for (const depthM of [4, 5]) {
    const page = await asleepPage('Gene', 'laptop', { depthM });
    try {
      const first = page.frame('asleep'); let low = first.progress;
      for (let i = 0; i < 30 * 10; i++) low = Math.min(low, page.frame('asleep').progress);
      assert.ok(first.choice.startsWith('desk') && low > 1.9, `${depthM} m: down all along (${first.choice}, ${low.toFixed(2)})`);
    } finally { page.close(); }
  }
});

test('falls asleep while out near the screen: one walk, no farther than it needs, then asleep as big as before', { timeout: 600_000 }, async () => {
  const page = await asleepPage('Gene', 'laptop', { depthM: 2.1 });
  try {
    let walks = 0, was = false, last = page.frame('awake');
    for (let i = 1; i < 30 * 34; i++) { const t = i / 30; last = page.frame(t < 2 ? 'awake' : t < 24 ? 'falling-asleep' : 'asleep'); if (last.walking && !was) walks++; was = last.walking; }
    const seen = page.seen(), before = WALKED.Gene.laptop / 100;
    assert.equal(walks, 1, `walked once (${walks})`);
    assert.ok(last.progress > 1.9 && last.choice.startsWith('desk'), `asleep at her desk (${last.choice}, ${last.progress.toFixed(2)})`);
    assert.ok(seen.height > before * 0.85 && seen.gap > 0.03, `her head is ${(seen.height * 100).toFixed(1)}% of the window at ${last.depth.toFixed(2)} m, all in view (${(seen.gap * 100).toFixed(1)}%)`);
  } finally { page.close(); }
});

test('woken: she gets up facing you, walks back to her place, and her eyes open', { timeout: 600_000 }, async () => {
  const page = await asleepPage('Gene', 'laptop', { depthM: 2.1 });
  try {
    let off = 0, last = page.frame('asleep');
    for (let i = 1; i < 30 * 24; i++) { last = page.frame(i < 90 ? 'asleep' : 'awake'); off = Math.max(off, last.off); }
    assert.ok(off < SIDE_ON, `never her back (${off.toFixed(0)}°)`);
    assert.ok(last.progress < 0.05 && Math.abs(last.depth - 2.1) < 0.15, `up and home (${last.progress.toFixed(2)}, ${last.depth.toFixed(2)} m)`);
    const open = []; for (let i = 0; i < 60; i++) open.push(page.frame('awake').lids);
    assert.ok(Math.min(...open) < 0.05, 'her eyes open again');
  } finally { page.close(); }
});

test('her lids: down on the first frame only when she comes asleep; falling asleep later they still close slowly', { timeout: 600_000 }, async () => {
  const awake = await asleepPage('Gene', 'laptop', { depthM: 6 });
  try {
    assert.ok(awake.frame('awake').lids < 0.3, 'awake: open');
    for (let i = 0; i < 30; i++) awake.frame('awake');
    let step = 0, before = awake.frame('asleep').lids;
    for (let i = 0; i < 60; i++) { const now = awake.frame('asleep').lids; if (before > 0.05) step = Math.max(step, now - before); before = now; }
    assert.ok(before > 0.9 && step < 0.15, `closed in the end, never in one frame (${before.toFixed(2)}, step ${step.toFixed(2)})`);
  } finally { awake.close(); }
});

test('put somewhere unseen, the camera is there in the same frame; the eye it told beforehand is the one it takes', () => {
  const camera = new WorldCamera(), framing = new FloorFraming(camera), { display, widthM, heightM } = ASLEEP_SCREENS.laptop;
  const world = { screen: { widthM, heightM, source: 'measured' as const, detail: 'test' }, display: display.bounds, workArea: display.workArea, window: display.workArea, mapping: 'physical' as const,
    viewerDistanceM: 0.55, eyeHeightM: 1.4, placement: { xM: 0, depthM: 2 } };
  const figure = { rootM: { x: 0, z: -2 }, heightM: 1.6, sense: null };
  assert.equal(framing.eyeAt(3, figure), null, 'nothing known before the first scene');
  framing.apply(world); framing.follow(1 / 30, world, figure);
  const told = framing.eyeAt(3.6, figure)!;
  figure.rootM = { x: 0, z: -3.6 };
  framing.arrive(figure);
  assert.ok(Math.abs(framing.eyeHeightM! - told) < 1e-9 && Math.abs(camera.position.y / UNITS_PER_M - told) < 1e-9, `${framing.eyeHeightM} for ${told}`);
  framing.follow(1 / 30, world, figure);
  assert.ok(Math.abs(framing.eyeHeightM! - told) < 1e-6, 'and stays there');
});
