/**
 * 吃醋关着时，「站着松一点」的她一帧都不变 (I-312, 2026-12-27: with the wish off her feet lifted 14 mm instead of 22 as she changed legs, in every small window
 * that has her stance on). The window's own frame loop, a chat with its changes of leg: the same with everything this look adds taken out of the run, bone
 * for bone; and a step as high as it always was, so a rule let loose in both is seen too. Compared with the main line itself on the day: no frame of 25,392 differed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTERS, STAND_SCENES } from '../scripts/dev/i292-standing/cases';
import type { StandFrame } from '../scripts/dev/i292-standing/loop';
import { standRun } from '../scripts/dev/i292-standing/run';
import { setStanceOn } from '../shared/behaviors/stance';
import { setWantsYou } from '../shared/foundation/mood-wants';
import { Gait } from '../src/unbound/gait';
import { FOOTHOLD_CLEARANCE_M } from '../src/unbound/gait-tuning';
import { setMoodShowOn } from '../src/unbound/window-mode/window-mood-show';
import { WindowWants } from '../src/unbound/window-mode/window-wants';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
const numbers = (f: StandFrame) => [...f.feet, f.eyeYaw, f.eyePitch, ...f.turns.flatMap(q => q.toArray())];
/** The highest an ankle comes over where it stands (mm). */
const lifted = (frames: readonly StandFrame[]) => Math.max(...[1, 4].map(i => Math.max(...frames.map(f => f.feet[i])) - Math.min(...frames.map(f => f.feet[i]))));

test('her stance on, her wish off: every frame as it was without it, and her soft steps as high', async () => {
  const wants = WindowWants.prototype.apply, knobs = Gait.prototype.setKnobs; setWantsYou(false); setStanceOn(true); setMoodShowOn(true);
  try {
    for (const model of ['gene', 'mumi', 'one'] as const) for (const fps of [30, 60]) {
      const run = () => standRun(model, fps, STAND_SCENES.chat, { dispositions: CHARACTERS.neutral.dispositions }), now = await run();
      WindowWants.prototype.apply = () => {}; Gait.prototype.setKnobs = function (this: Gait, { heels: _heels, ...rest }) { knobs.call(this, rest); };
      const without = await run(); WindowWants.prototype.apply = wants; Gait.prototype.setKnobs = knobs;
      const other = now.findIndex((f, i) => { const was = numbers(without[i]); return numbers(f).some((v, k) => !Object.is(v, was[k])); });
      assert.equal(now.length, without.length); assert.equal(other, -1, `${model} ${fps}: frame ${other} is another`);
      const up = lifted(now), whole = FOOTHOLD_CLEARANCE_M * 1000; assert.ok(up > 0.88 * whole && up < 1.05 * whole, `${model} ${fps}: a foot comes up ${up.toFixed(1)} mm`);
    }
  } finally { WindowWants.prototype.apply = wants; Gait.prototype.setKnobs = knobs; setWantsYou(null); setStanceOn(null); setMoodShowOn(null); }
});
