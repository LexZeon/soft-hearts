// I-078 step 4: with 「慢慢睡过去」 on, full screen (Gene) and a VRM still pass every check of their own sleep tests: a pose fits, her place is
// held, her feet stay, nothing jumps at 60 and 30 fps. The same tests, once more, with the switch on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';
import { setFallingAsleepOn } from '../shared/mood';
import { HerOutSleep } from '../src/unbound/her/out-sleep';
import { WindowSleep } from '../src/unbound/window-mode/window-sleep';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { loadLivelinessForEngine } from '../src/stage';
import { geneFigure } from './helpers/unbound-gene';
import { faceView } from './helpers/window-face-fixture';

setFallingAsleepOn(true);
await import('./unbound-full-sleep-gene.test');
await import('./unbound-vrm-sleep.test');

test('full screen: how she nods is her own way of moving there too, from her card', async () => {
  const lib = await loadLivelinessForEngine(), { fixture, figure } = await geneFigure({ xM: 0, depthM: 9 });
  const depth = (playful: number, expression: number) => {
    const sleep = new HerOutSleep(() => 0.5); sleep.load(lib); sleep.attach(figure as never, measureWindowModel(fixture.mesh, null, true));
    for (const phase of ['drowsy', 'falling-asleep'] as const) {
      const view = faceView({ primary: 'calm', companion: null, phase, F: 0.9 }); view.parameters.weights.playful = playful; view.parameters.intensity.expression = expression;
      const frame = sleep.frame(1 / 30, { view, owners: { sleepCapable: true, head: false, touched: false, contact: false }, adjusting: false, playing: false, gameHead: false, walking: false, busy: false,
        camera: new PerspectiveCamera(), width: 800, height: 600, scene: new Scene(), drift: { lids: true, shows: true, speaking: false, talking: false, rig: null } });
      frame.overlay!(() => {}, 1 / 30);
    }
    return sleep.sleep.driftState!.her.depth;
  };
  const lively = depth(2.6, 80), quiet = depth(0.2, 10); // 活泼 / 拘谨
  assert.ok(lively > quiet * 1.15, `${quiet} → ${lively}`);
});

/** Full screen, Gene at 9 m with the switch on; `phases` one after another, each for its seconds. */
async function sleeper() {
  const lib = await loadLivelinessForEngine(), { fixture, figure } = await geneFigure({ xM: 0, depthM: 9 });
  const sleep = new WindowSleep(lib, () => 0.5);
  sleep.attach({ mesh: figure.mesh, profile: measureWindowModel(fixture.mesh, null, true).profile, baseY: 0, hasNeck: true } as never);
  const camera = new PerspectiveCamera(), scene = new Scene();
  const run = (seconds: number, phase: 'drowsy' | 'falling-asleep' | 'asleep', approaching: boolean) => { let last!: ReturnType<WindowSleep['frame']>;
    for (let i = 0; i < seconds * 30; i++) { last = sleep.frame(1 / 30, { view: faceView({ primary: 'calm', companion: null, phase, F: 0.9 }), capable: true, headOwned: false, yielding: approaching, busy: false, touched: false,
      camera, lift: 0, width: 800, height: 600, scene, approaching, face: { lids: true, shows: true, speaking: false, talking: false, rig: null } }); last.overlay?.(() => {}, 1 / 30); } return last; };
  return { sleep, run };
}
test('full screen: she walks to where she can lie while she falls asleep: she goes on getting heavier on the way, and does not start over there', async () => {
  const { sleep, run } = await sleeper();
  run(1, 'drowsy', false); assert.equal(sleep.driftState!.stage, 'none');
  const walking = run(4, 'falling-asleep', true);
  assert.equal(sleep.driftState!.stage, 'falling', 'the walk does not make her forget she is falling asleep');
  assert.ok(walking.drift, 'her lids have it on the way'); assert.equal(walking.performing, false, 'nothing chosen on the way');
  const there = run(1, 'falling-asleep', false);
  assert.equal(sleep.driftState!.stage, 'falling'); assert.ok(there.drift);
});
test('full screen: she was asleep before you came: no going under is played', async () => {
  const { sleep, run } = await sleeper(), stages = new Set<string>();
  for (let i = 0; i < 40; i++) { run(0.5, 'asleep', false); stages.add(sleep.driftState!.stage); }
  assert.deepEqual([...stages], ['gone']);
});
