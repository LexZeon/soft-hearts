/**
 * I-306 package 2 (docs/claude/2026-12-22-mood-body.md): her body and face show her state. Every case goes from a mood view as the host sends
 * it (tests/helpers/mood-body-view.ts) through the app's own wiring: the liveliness frame, the small window's arbiter port, the stage's tap,
 * the reaction wiring's taste, the window face under a stroke. A pure function fed by hand is how the old faults stayed hidden.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { Scene } from 'three';
import { createReactions, type ReactionMoodPort } from '../electron/mood/reactions/wiring';
import { setStanceOn } from '../shared/behaviors/stance';
import { stanceManner, type StanceManner } from '../shared/behaviors/stance/stance';
import { NEUTRAL_MOTION } from '../shared/behaviors/performance/mood';
import type { TasteFaceCue } from '../shared/behaviors/taste-face';
import type { MoodView } from '../shared/mood/mood-runtime';
import { standLoop } from '../scripts/dev/i292-standing/loop';
import { EMPTY_CONTACT } from '../src/mood/mood-feedback';
import { WindowArbiter } from '../src/unbound/window-mode/window-arbiter';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { WindowStageInputs } from '../src/unbound/window-mode/window-stage-inputs';
import { TapMove } from '../src/unbound/window-mode/window-tap-move';
import { ownDoingsHear, standing, stroked, tapped, tastes } from './helpers/mood-body-runs';
import { herView, type Her } from './helpers/mood-body-view';
import { listenBody } from './helpers/window-listen-run';
import { syntheticRig } from './helpers/window-face-fixture';
import { windowGene, WINDOW } from './helpers/unbound-window';

afterEach(() => { setStanceOn(null); });

test('her stance and her springs know she is sleepy and missing you; awake at her baseline they are as they were', async () => {
  const base = await standing(herView()), sleepy = await standing(herView({ A: 0.85 })), longing = await standing(herView({ M: 85 }));
  assert.deepEqual(base.stance, stanceManner({ D: 50, O: 50, E: 50, N: 50, C: 50 }));
  assert.deepEqual(base.springs, { ...NEUTRAL_MOTION });
  assert.ok(sleepy.springs.hz < 0.8 && sleepy.springs.amp < 0.95 && sleepy.springs.lag > 1.4, `sleepy springs ${JSON.stringify(sleepy.springs)}`);
  assert.ok(sleepy.stance.speed < base.stance.speed - 0.2, `sleepy stance ${sleepy.stance.speed} / ${base.stance.speed}`);
  assert.ok(longing.stance.slump > base.stance.slump + 6 && longing.stance.headDown > base.stance.headDown + 4, `longing slump ${longing.stance.slump}`);
});

test('the centre of her manner stays 50: a card with a high baseline still shows it in how she stands', async () => {
  const usual = await standing(herView()), bright = await standing(herView({ baseline: { D: 80, O: 75 } }));
  assert.ok(bright.stance.bright > usual.stance.bright + 0.3 && bright.stance.lean > usual.stance.lean + 1, `${bright.stance.bright} ${bright.stance.lean}`);
});

test('her own small things in the small window hear A, B and M, and the five as they stand: a high baseline goes on showing in them', () => {
  assert.deepEqual(ownDoingsHear(herView({ baseline: { D: 70 }, values: { O: 80 }, A: 0.8, B: 60, M: 40 })), { D: 70, O: 80, E: 50, N: 50, C: 50, A: 0.8, B: 60, M: 40 });
  assert.deepEqual(ownDoingsHear(herView({ baseline: { D: 70, C: 30 } })), { D: 70, O: 50, E: 50, N: 50, C: 30, A: 0.2, B: 0, M: 0 });
});

test('a tap moves her by her present mood: clearer when closer or missing you, bigger in good spirits, smaller in bad', async () => {
  const base = await tapped({}), close = await tapped({ values: { O: 95 } }), longing = await tapped({ M: 90 }), happy = await tapped({ values: { E: 95 } }), low = await tapped({ values: { E: 10 } });
  assert.equal(await tapped({ baseline: { O: 80, E: 20 } }), base, 'at a card\'s own baseline: as before');
  assert.ok(close > base * 1.05 && longing > base * 1.1, `base ${base} close ${close} longing ${longing}`);
  assert.ok(happy > base * 1.1 && low < base * 0.9, `base ${base} happy ${happy} low ${low}`);
});

test('the taste face she makes follows her present mood', () => {
  const at = (her: Her) => tastes(her, 'loved', 0.5);
  assert.ok(at({ values: { D: 90 } }).strength > at({}).strength && at({ values: { D: 10 } }).strength < at({}).strength, 'how much a loved taste shows');
  const ways = (her: Her) => Array.from({ length: 40 }, (_, i) => tastes(her, 'disliked', (i + 0.5) / 40).way).filter(way => way === 'wince').length;
  assert.ok(ways({ values: { D: 5 } }) < ways({}), 'low: the quieter ways of not liking it');
  assert.deepEqual(tastes({ baseline: { D: 80, O: 20 } }, 'loved', 0.3), tastes({}, 'loved', 0.3), 'at a card\'s own baseline: as before');
});

test('under a stroke her eyes narrow by the shared feeling, not only by a pleasant name', () => {
  const view = herView({ values: { E: 72 } });
  assert.equal(view.snapshot.primary === 'happy', false);
  assert.ok(view.snapshot.companion === 'comfortable' && herView().snapshot.companion === null);
  const calm = herView({ values: { E: 58, C: 50 } });
  assert.equal(calm.snapshot.primary, 'calm');
  assert.equal(stroked({}), 0, 'at her baseline: as before');
  assert.ok(stroked({ values: { E: 58 } }) > 0.03, `a calm name, a pleasant feeling: ${stroked({ values: { E: 58 } })}`);
  // It grows from nothing: a hair above her usual (where a mood on its way back to it nearly always is) is not a switch, on a warm card either.
  const warm = { D: 62, O: 56, E: 62, N: 55, C: 40 };
  for (const baseline of [undefined, warm]) {
    const rise = [0.01, 1, 2, 3, 4, 5, 6].map(up => stroked({ baseline, values: { E: (baseline?.E ?? 50) + up } }));
    assert.ok(rise[0] < 0.005, `a hundredth above: ${rise[0]}`);
    for (let i = 1; i < rise.length; i++) assert.ok(rise[i] >= rise[i - 1] - 1e-6 && rise[i] - rise[i - 1] < 0.08, `one point more: ${rise}`);
  }
});
