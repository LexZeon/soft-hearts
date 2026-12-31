/**
 * The mood you can see on her real body, in numbers: each state from 2 s to 20 s, calm before and after, off and on, 30 and 60 frames a second.
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/mood-see/motion.ts [models] [states]
 */
import { setStanceOn } from '../../../shared/behaviors/stance';
import { setMoodShowOn } from '../../../src/unbound/window-mode/window-mood-show';
import { SCENES, sceneView, type SceneName } from '../../../tests/helpers/mood-show-scene';
import { handsRun, type HandsFrame } from '../hand-in-hem/run';
import { cardOf, type HurtModel } from '../i263-hurt/scenes';
import { footDrift, unexpected } from '../i292-standing/stats';

const DEG = 180 / Math.PI, HEAD = 5, [models = 'gene,mumi,one', states = Object.keys(SCENES).filter(s => s !== 'calm').join(',')] = process.argv.slice(2); // HEAD: STAND_TRACKED
const worst: Record<string, number> = {}, most = (key: string, v: number) => { worst[key] = Math.max(worst[key] ?? 0, v); };
console.log('model state fps on | pitch yaw |tilt| (5–20 s) | unexpected° head°/s | feet mm | hands gap mm, deep mm');
for (const model of models.split(',') as HurtModel[]) for (const state of states.split(',') as SceneName[]) for (const fps of [30, 60]) for (const on of [false, true]) {
  setMoodShowOn(on); setStanceOn(true);
  const calm = sceneView(cardOf(model), 'calm', `move-${model}`), view = sceneView(cardOf(model), state, `move-${model}`);
  const f = await handsRun(model, fps, { seconds: 26, view: t => t < 2 || t > 20 ? calm : view }, { every: 0.1 }), late = f.filter(x => x.t > 1), held = f.filter(x => x.t > 5 && x.t < 20), mean = (of: (x: HandsFrame) => number) => held.reduce((s, x) => s + of(x), 0) / held.length;
  let speed = 0; for (let i = 1; i < late.length; i++) speed = Math.max(speed, late[i].turns[HEAD].angleTo(late[i - 1].turns[HEAD]) * DEG * fps);
  const hands = held.filter(x => x.hands).map(x => x.hands!), gap = Math.max(...hands.map(h => h.gap)), deep = Math.max(...hands.flatMap(h => [h.left.deep, h.right.deep])), step = unexpected(late).worst, feet = footDrift(f);
  const key = `${fps} ${on ? 'on' : 'off'}`; most(`${key} unexpected`, step); most(`${key} head speed`, speed); most(`${key} feet`, feet); most(`${key} gap`, gap); most(`${key} deep`, deep);
  console.log(`${model} ${state} ${fps} ${on ? 'on ' : 'off'} | ${mean(x => x.headPitch).toFixed(1)} ${mean(x => x.headYaw).toFixed(1)} ${mean(x => Math.abs(x.headTilt)).toFixed(1)} | ${step.toFixed(3)} ${speed.toFixed(0)} | ${feet.toFixed(1)} | ${gap.toFixed(1)}, ${deep.toFixed(1)}`);
}
console.log(Object.entries(worst).map(([k, v]) => `${k}: ${v.toFixed(3)}`).join('\n')); process.exit(0);
