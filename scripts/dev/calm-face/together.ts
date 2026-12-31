/**
 * Her calm face and the clearer moods (shared/behaviors/mood-show/) on her real body, on the small window's own frame loop: each bundled model
 * with its own card, calm, sad, calm, happy, calm, then another card on the same body and back; the old middle (`fixed`) and the one the app
 * shows, the clearer moods off (as shipped) and on (the edition the user lives with), 30 and 60 frames a second.
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/calm-face/together.ts [models]
 * Prints what shows in each stretch, the largest step of any face shape in one frame, the largest unexpected turn of a bone, and what differs
 * between the two middles at all: which shapes, which bones, how far.
 */
import { Quaternion, Scene, type Bone } from 'three';
import { FACE_CENTRE, setFaceCentre, type FaceCentre } from '../../../src/mood/mood-face/centred-reading';
import { setMoodShowOn } from '../../../src/unbound/window-mode/window-mood-show';
import { setStanceOn } from '../../../shared/behaviors/stance';
import { sceneView } from '../../../tests/helpers/mood-show-scene';
import { listenBody, type ListenModel } from '../../../tests/helpers/window-listen-run';
import { cardOf } from '../i263-hurt/scenes';
import { standLoop } from '../i292-standing/loop';

const DEG = 180 / Math.PI;
const OTHER: Record<ListenModel, ListenModel> = { gene: 'mumi', mumi: 'gene', one: 'mumi' } as Record<ListenModel, ListenModel>;
/** When each stretch begins (s), and the part of it that has settled. */
export const STRETCHES = [['calm', 0], ['sad', 6], ['calm', 16], ['happy', 28], ['calm', 38], ['other', 50], ['calm', 58]] as const;
export const SECONDS = 66;

export interface Run { fps: number; frames: { t: number; shapes: Record<string, number>; bones: Quaternion[] }[]; names: string[] }
export async function together(model: ListenModel, centre: FaceCentre, show: boolean, fps: number, seconds = SECONDS): Promise<Run> {
  const random = Math.random; let x = 7; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  setFaceCentre(centre); setMoodShowOn(show); setStanceOn(true);
  const own = cardOf(model as never), id = `together-${model}`, views = { calm: sceneView(own, 'calm', id), sad: sceneView(own, 'sad', id), happy: sceneView(own, 'happy', id), other: sceneView(cardOf(OTHER[model] as never), 'calm', 'together-other') };
  const g = await listenBody(model), scene = new Scene(); g.figure.setClips({ pose: g.stand, gesture: null, expression: null }, false); scene.add(g.mesh);
  try {
    const loop = await standLoop({ mesh: g.mesh, figure: g.figure, body: g.body, camera: g.camera, scene, profile: g.profile, standard: g.standard, reviewed: g.reviewed } as never,
      { seconds, view: t => views[[...STRETCHES].reverse().find(([, from]) => t >= from)![0]] });
    const frames: Run['frames'] = [], bones = g.mesh.skeleton.bones as Bone[];
    for (let i = 0; i <= Math.round(fps * seconds); i++) {
      loop.step(i / fps);
      const expr = loop.face.getState().expr as Record<string, number>, shapes: Record<string, number> = Object.fromEntries(Object.entries(expr).map(([slot, v]) => [`face:${slot}`, v]));
      for (const [name, k] of Object.entries(g.mesh.morphTargetDictionary ?? {})) { const v = g.mesh.morphTargetInfluences![k]; if (v > 1e-4) shapes[name] = v; }
      frames.push({ t: i / fps, shapes, bones: bones.map(b => b.quaternion.clone().normalize()) });
    }
    loop.close(); return { fps, frames, names: bones.map(b => b.name) };
  } finally { g.close(); setFaceCentre(); setMoodShowOn(null); setStanceOn(null); Math.random = random; }
}
/** The largest change of a shape in one frame from `from` on; blinks and her own mouth are left out by `only`. */
export function shapeStep(run: Run, only: (name: string) => boolean, from = 1): { step: number; name: string; t: number } {
  let worst = { step: 0, name: '', t: 0 };
  for (let i = 1; i < run.frames.length; i++) { const a = run.frames[i - 1].shapes, b = run.frames[i].shapes; if (run.frames[i].t < from) continue;
    for (const name of new Set([...Object.keys(a), ...Object.keys(b)])) if (only(name)) { const step = Math.abs((b[name] ?? 0) - (a[name] ?? 0)); if (step > worst.step) worst = { step, name, t: run.frames[i].t }; } }
  return worst;
}
export function boneStep(run: Run, from = 1): { deg: number; name: string; t: number } {
  const s = new Quaternion(), l = new Quaternion(), inv = new Quaternion(); let worst = { deg: 0, name: '', t: 0 };
  for (let i = 2; i < run.frames.length; i++) { if (run.frames[i].t < from) continue; const [a, b, c] = [run.frames[i - 2], run.frames[i - 1], run.frames[i]].map(f => f.bones);
    for (let k = 0; k < c.length; k++) { s.copy(c[k]).multiply(inv.copy(b[k]).invert()); l.copy(b[k]).multiply(inv.copy(a[k]).invert()); const deg = s.angleTo(l) * DEG; if (deg > worst.deg) worst = { deg, name: run.names[k], t: run.frames[i].t }; } }
  return worst;
}
/** What is not the same in two runs: how far apart each shape and each bone ever is. */
export function apart(a: Run, b: Run, until = Infinity): { shapes: Record<string, number>; bones: Record<string, number> } {
  const shapes: Record<string, number> = {}, bones: Record<string, number> = {};
  for (let i = 0; i < a.frames.length && a.frames[i].t < until; i++) { const p = a.frames[i], q = b.frames[i];
    for (const name of new Set([...Object.keys(p.shapes), ...Object.keys(q.shapes)])) { const d = Math.abs((p.shapes[name] ?? 0) - (q.shapes[name] ?? 0)); if (d > 1e-6) shapes[name] = Math.max(shapes[name] ?? 0, d); }
    for (let k = 0; k < p.bones.length; k++) { const d = p.bones[k].angleTo(q.bones[k]) * DEG; if (d > 1e-4) bones[a.names[k]] = Math.max(bones[a.names[k]] ?? 0, d); } }
  return { shapes, bones };
}
/** The mean of a shape in the settled part of stretch `n` (its last three seconds). */
export function held(run: Run, n: number, name: string): number {
  const end = STRETCHES[n + 1]?.[1] ?? SECONDS, part = run.frames.filter(f => f.t > end - 3 && f.t < end); return part.reduce((sum, f) => sum + (f.shapes[name] ?? 0), 0) / part.length;
}
/** What her mood puts on her face, as drawn (the face's goals, `face:`, are eased by her body after this; her blink and a yawn move by their own rules). */
export const MOOD_SHAPES = /^(?:困る|にっこり|笑い)$/u; // ui-zh-ok: MMD morph names inside the model file

if (process.argv[1]?.replaceAll('\\', '/').endsWith('calm-face/together.ts')) {
  const f = (n: number) => n.toFixed(3), list = (o: Record<string, number>) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([n, v]) => `${n} ${f(v)}`).join(', ') || 'none';
  for (const model of (process.argv[2] ?? 'gene,mumi,one').split(',') as ListenModel[]) for (const show of [false, true]) for (const fps of [30, 60]) {
    const runs = { fixed: await together(model, 'fixed', show, fps), now: await together(model, FACE_CENTRE, show, fps) };
    for (const [name, run] of Object.entries(runs)) {
      const s = shapeStep(run, n => MOOD_SHAPES.test(n)), b = boneStep(run);
      console.log(`${model} clearer moods ${show ? 'on ' : 'off'} ${fps} ${name.padEnd(5)} | brow smile eyes: ` + STRETCHES.map(([state], n) => `${state} ${['困る', 'にっこり', '笑い'].map(name => held(run, n, name).toFixed(2)).join('/')}`).join('  ') + ` | drawn step ${f(s.step)} ${s.name} at ${s.t.toFixed(2)} | bone ${f(b.deg)}° ${b.name} at ${b.t.toFixed(2)}`);
    }
    const d = apart(runs.fixed, runs.now); console.log(`   differ, shapes: ${list(d.shapes)}\n   differ, bones (${Object.keys(d.bones).length} of ${runs.now.names.length}): ${list(d.bones)}`);
  }
  process.exit(0);
}
