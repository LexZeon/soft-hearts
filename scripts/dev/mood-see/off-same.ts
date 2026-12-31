/**
 * With 心情看得出来 off she must be exactly what she was before it existed: every bone and every face shape of the three bundled models, every
 * frame, through moods that change, words, typing, a hand on her, a pull, a gesture, a tired phase and another character. One digest a run.
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/mood-see/off-same.ts > new.txt
 * Copy this file into an export of the older code, run it there, and compare the two (a line that differs is a frame that differs). `--on`: the look on
 * (then the lines must differ, or this measures nothing). `--full`: full screen only, `--window`: the small window only, `--models gene`: only these.
 */
import { createHash } from 'node:crypto';
import { Scene } from 'three';
import { listenBody, type ListenModel } from '../../../tests/helpers/window-listen-run';
import { createMoodState, getMoodSnapshot } from '../../../shared/foundation/mood';
import { moodPresetValues } from '../../../shared/foundation/mood-presets';
import { createFatigue, fatigueSnapshot } from '../../../shared/mood/fatigue';
import type { MoodView } from '../../../shared/mood';
import { hurtView } from '../../../tests/helpers/hurt-scene';
import { poutRig } from '../../../tests/helpers/pout-talk-run';
import { talkEyesRun } from '../../../tests/helpers/talk-eyes-run';
import { cardOf } from '../i263-hurt/scenes';
import { standLoop, type StandScript } from '../i292-standing/loop';

const on = process.argv.includes('--on'), models = (process.argv[process.argv.indexOf('--models') + 1 || Infinity] ?? 'gene,mumi,one').split(',') as ListenModel[];
if (on) (await import('../../../src/unbound/window-mode/window-mood-show')).setMoodShowOn(true);
interface Numbers { levels?: Record<string, number>; B?: number; M?: number; A?: number; primary?: string }
const STATES: Record<string, Numbers> = { calm: {}, happy: { levels: { D: 70, E: 60, O: 55, C: 40 }, primary: 'happy' }, sad: { levels: { D: 35, O: 45, E: 40 }, M: 70, primary: 'sad' }, upset: { levels: { C: 70, N: 70, D: 30, O: 40, E: 35 }, primary: 'upset' },
  longing: { levels: { O: 60, E: 45, D: 45 }, M: 45 }, sleepy: { A: 0.64 }, bored: { B: 90 }, shy: { levels: { O: 64, N: 70, C: 63, D: 57 } } };
/** Kept here on purpose (not tests/helpers/mood-show-scene.ts): the older code has no such file. */
function viewOf(model: ListenModel, state: string, characterId: string): MoodView {
  const parameters = cardOf(model as never), n = STATES[state], now = 1_000_000_100_000;
  if (state === 'hurt') return hurtView({ on: true, kind: 'cross', parameters, characterId });
  const snapshot = getMoodSnapshot({ ...createMoodState(now, parameters), values: moodPresetValues({ levels: n.levels ?? {} } as never, parameters) }, now, parameters);
  return { characterId, token: 'mood-token', revision: 1, developerMode: false, expressions: true, parameters, gesture: null,
    snapshot: { ...snapshot, ...(n.primary ? { primary: n.primary } : {}), boredom: n.B ?? 0, longing: n.M ?? 0, cue: null, phase: 'idle', blush: null },
    fatigue: { ...fatigueSnapshot(createFatigue({ monotonicMs: 0, localMinute: 900 }, { A: n.A ?? 0.24, F: n.A ?? 0.22, phase: (n.A ?? 0) >= 0.6 ? 'drowsy' : 'awake' })), sleepEntryReady: false } } as unknown as MoodView;
}
const RUNS: Record<string, { order: readonly string[]; every: number; over?: Partial<StandScript> }> = {
  states: { order: ['calm', 'happy', 'sad', 'upset', 'longing', 'sleepy', 'bored', 'shy', 'hurt', 'calm'], every: 4 },
  talk: { order: ['sad', 'happy', 'shy'], every: 7, over: { typing: [[2, 5]], sent: [5], waiting: [[5.1, 7]], preparing: [[6.8, 7.2]], speaking: [[7.2, 10], [11, 14], [16, 19]], beats: [{ at: 8, word: 'smile-warm' }, { at: 12, word: 'nod' }] } },
  held: { order: ['longing', 'bored', 'sleepy'], every: 5, over: { pulled: [[3, 5]], handHeld: [[7, 9]], performing: [[11, 13]] } },
};
/** Full screen (HerOutFace), quiet and talking, her mood changing under it. */
if (!process.argv.includes('--window')) for (const model of models) for (const fps of [30, 60]) {
  let x = 7; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const rig = await poutRig(({ gene: 'Gene', mumi: 'Mumi', one: 'One' } as Record<string, 'Gene' | 'Mumi' | 'One'>)[model]), all = createHash('sha256'), order = Object.keys(STATES), views = order.map(s => viewOf(model, s, `full-${model}`)); let n = 0;
  await talkEyesRun(rig, fps, { stage: 'full', beats: [{ at: 3, word: 'smile-warm' }], talkS: 14, after: 12, before: (t, { her }) => her!.setMood(views[Math.min(views.length - 1, Math.floor(t / 3.2))]), each: () => {
    n++; for (const bone of rig.body.figure.mesh.skeleton.bones) all.update(new Float64Array([...bone.quaternion.toArray() as number[], ...bone.position.toArray()])); all.update(new Float64Array(rig.body.figure.mesh.morphTargetInfluences ?? []));
  } });
  console.log(`${model} full screen ${fps} fps: ${all.digest('hex').slice(0, 24)} (${rig.body.figure.mesh.skeleton.bones.length} bones, ${n} frames)`);
}
if (!process.argv.includes('--full')) for (const model of models) for (const [name, run] of Object.entries(RUNS)) for (const fps of [30, 60]) {
  let x = 7; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const views = Object.fromEntries(run.order.map(s => [s, viewOf(model, s, `same-${model}`)])), seconds = run.order.length * run.every;
  const other = viewOf(model, 'sad', 'same-other');
  const g = await listenBody(model), scene = new Scene(); g.figure.setClips({ pose: g.stand, gesture: null, expression: null }, false); scene.add(g.mesh);
  const loop = await standLoop({ mesh: g.mesh, figure: g.figure, body: g.body, camera: g.camera, scene, profile: g.profile, standard: g.standard, reviewed: g.reviewed } as never,
    { seconds, view: t => t > seconds - 2 ? other : views[run.order[Math.min(run.order.length - 1, Math.floor(t / run.every))]], ...run.over }, {});
  const all = createHash('sha256'); let shapes = 0;
  for (let i = 0; i <= Math.round(fps * seconds); i++) {
    // A hand on her for a while in the third run.
    if (name === 'held' && i === fps * 13) loop.face.setContact({ contact: true, hover: 1, x: 0.1, y: 0.1, zone: 'head' } as never);
    if (name === 'held' && i === fps * 14) loop.face.setContact(null);
    loop.step(i / fps);
    for (const bone of g.mesh.skeleton.bones) all.update(new Float64Array([...bone.quaternion.toArray() as number[], ...bone.position.toArray()]));
    const m = g.mesh.morphTargetInfluences ?? []; all.update(new Float64Array(m)); shapes = Math.max(shapes, ...m);
    const f = loop.face.getState() as unknown as Record<string, unknown>; delete f.moodShow; all.update(JSON.stringify(f));
  }
  console.log(`${model} ${name} ${fps} fps: ${all.digest('hex').slice(0, 24)} (${g.mesh.skeleton.bones.length} bones, ${Math.round(fps * seconds) + 1} frames, most ${shapes.toFixed(3)})`); loop.close(); g.close();
}
process.exit(0);
