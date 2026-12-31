// I-301 (docs/claude/2026-12-15-i301-blink-rhythm.md): her eyes in the companion window, recorded by the small software renderer (no app,
// no window, no profile): the real window frame loop (window-liveliness.ts → window-body.ts → figure, with her procedural life loaded) on
// Gene, Mumi and One, quiet and speaking (neutral phrases: streamed reading's raw flag, real pauses between phrases), a face crop at 30
// frames a second. Each clip is an animated PNG plus the numbers of every frame (the blink morph's closure, the raw voice, the pauses).
//   node node_modules/tsx/dist/cli.mjs scripts/dev/blink-look.ts <label> [--models Gene,Mumi,One] [--seconds 20] [--fps 30] [--scenes quiet,talk]
//     [--mood calm|happy|excited] [--frames <from>-<to>|blinks]
// → .local/blink-look/<label>/<model>-<scene>.png (APNG) and <model>-<scene>.json. Then scripts/dev/blink-look-page.mjs builds the compare page.
// --frames: also each frame from <from> to <to> s (or around every blink: 'blinks') as its own PNG (<model>-<scene>-<ms>.png), for a strip.
// Heavy (thousands of software draws): run it through scripts/dev/heavy.mjs.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { loadLivelinessForEngine } from '../../src/stage';
import { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';
import { encodePng, renderMeshes, type Picture } from '../../tests/helpers/soft-render';
import { poutRig, view, type PoutModel, type PoutRig } from '../../tests/helpers/pout-talk-run';
import { faceView, card } from '../../tests/helpers/window-face-fixture';
import type { WindowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { pending, root, withPuff } from './pout-picture';
import { buildApng } from './apng.mjs';

const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const label = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'now';
const models = arg('--models', 'Gene,Mumi,One').split(',') as PoutModel[], scenes = arg('--scenes', 'quiet,talk').split(',');
const SECONDS = Number(arg('--seconds', '20')), FPS = Number(arg('--fps', '30')), SIM = 60, W = 240, H = 200;
const MOODS = { calm: { D: 25, O: 40, E: 40, N: 30, C: 45 }, happy: { D: 70, O: 70, E: 60, N: 40, C: 70 }, excited: { D: 80, O: 60, E: 55, N: 85, C: 60 } } as const;
const moodName = arg('--mood', 'calm') as keyof typeof MOODS, framesArg = arg('--frames', '');
const span = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/u.exec(framesArg);
const out = path.join(root, '.local', 'blink-look', label);
mkdirSync(out, { recursive: true });
const DIR: Record<PoutModel, string | null> = { Gene: path.join(root, 'assets/bundled/mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model'), Mumi: path.join(root, 'assets/bundled/mumi'), One: null };

/** Neutral phrases (no words: only when her voice sounds): 1.2–3.6 s of streamed reading (250 ms on, 100 ms off), then a pause of 0.35–1 s. */
function speech(seconds: number, talk: boolean, seed = 3) {
  let s = seed * 7919 + 13; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const phrases: { from: number; to: number }[] = [];
  if (talk) { let t = 1; while (t < seconds) { const len = 1.2 + 2.4 * r(); phrases.push({ from: t, to: Math.min(seconds, t + len) }); t += len + 0.35 + 0.65 * r(); } }
  return { phrases, pauses: phrases.slice(0, -1).map((p, i) => ({ from: p.to, to: phrases[i + 1].from })),
    raw: (t: number) => phrases.some(p => t >= p.from && t < p.to && ((t - p.from) * 1000) % 350 < 250) };
}

/** Her eyes and mouth, as on her window (about 200 px for her face). */
function eyes(rig: PoutRig): Picture {
  rig.body.figure.mesh.updateMatrixWorld(true);
  const { unit, mouth } = view(rig), center = mouth.clone().add(new Vector3(0, unit * 0.3, 0));
  const camera = new PerspectiveCamera(2 * Math.atan(0.55 / 8) * 180 / Math.PI, W / H, unit, unit * 30);
  camera.position.copy(center).add(new Vector3(0, 0, unit * 8)); camera.lookAt(center); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  const undo = withPuff(rig);
  const picture = renderMeshes(rig.drawn.filter(m => m.visible), camera, W, H, { modelDir: DIR[rig.model], background: [154, 160, 171], flat: true });
  undo();
  return picture;
}

/** The blink as drawn: the largest influence of the model's blink morph(s) this frame (MMD まばたき / VRM blink). */
function closure(rig: PoutRig): number {
  let most = 0;
  for (const mesh of rig.drawn) {
    const d = mesh.morphTargetDictionary ?? {};
    for (const [name, index] of Object.entries(d)) if (/^(まばたき|blink|Fcl_EYE_Close)$/iu.test(name)) most = Math.max(most, mesh.morphTargetInfluences?.[index] ?? 0);
  }
  return most;
}

const lib = await loadLivelinessForEngine();
for (const model of models) for (const scene of scenes) {
  const rig = await poutRig(model);
  await Promise.all(pending);
  let s = 5; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lively = new WindowLiveliness(() => {}, random), world = new Scene(), camera = new PerspectiveCamera(32, 420 / 640, 0.1, 3000);
  lively.life.load(lib); lively.sleep.load(lib);
  const mood = { ...faceView({ primary: moodName, companion: null, values: MOODS[moodName] }), characterId: `blink-look-${model}` };
  rig.face.setMood(mood); rig.face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace']));
  const plan = speech(SECONDS, scene === 'talk'), frames: Buffer[] = [], rows: { t: number; closure: number; raw: boolean }[] = [];
  const every = Math.round(SIM / FPS);
  const started = Date.now();
  try {
    for (let k = 0; k <= SECONDS * SIM; k++) {
      const t = k / SIM, dt = k ? 1 / SIM : 0, raw = plan.raw(t);
      rig.body.setSpeaking(raw);
      lively.frame(dt, rig.body, rig.face, { view: mood, rig: (rig.face as unknown as { rig: WindowFaceRig | null }).rig, env: { shown: true, adjusting: false, voiced: rig.body.mouth?.voiced === true, speaking: raw },
        pointer: { x: 0, y: 0.1 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: false, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false,
        camera, lift: rig.body.figure.floorUnits, width: 420, height: 640, scene: world } as Parameters<WindowLiveliness['frame']>[3]);
      const c = closure(rig);
      rows.push({ t: +t.toFixed(4), closure: +c.toFixed(4), raw });
      if (k % every === 0) {
        const png = encodePng(eyes(rig));
        frames.push(png);
        if ((span && t >= Number(span[1]) && t <= Number(span[2])) || (framesArg === 'blinks' && rows.slice(-12).some(r => r.closure > 0.05))) writeFileSync(path.join(out, `${model}-${scene}-${Math.round(t * 1000)}.png`), png);
      }
    }
  } finally { rig.close(); }
  writeFileSync(path.join(out, `${model}-${scene}.png`), buildApng(frames, frames.map(() => 1000 / FPS)));
  writeFileSync(path.join(out, `${model}-${scene}.json`), JSON.stringify({ label, model, scene, seconds: SECONDS, sim: SIM, fps: FPS, phrases: plan.phrases, pauses: plan.pauses, rows }));
  console.log(model, scene, `${frames.length} frames in ${((Date.now() - started) / 1000).toFixed(0)} s`);
}
