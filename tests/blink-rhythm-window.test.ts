// I-301 (docs/claude/2026-12-15-i301-blink-rhythm.md): the window's whole frame loop hands her one blink rhythm what it reads (her mood's
// tempo from procedural life, that she speaks, her voice's raw flag for its pauses), and on a real model a blink over smiling lids closes
// only the room the smile leaves (the lid ceiling), never past shut. Gene, 30 fps, neutral speech (no words: only when her voice sounds).
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Scene } from 'three';
import { loadLivelinessForEngine } from '../src/stage';
import { WindowLiveliness } from '../src/unbound/window-mode/window-liveliness';
import type { WindowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { MORPH_ALIASES } from '../shared/foundation/universal-skeleton';
import { poutRig } from './helpers/pout-talk-run';
import { faceView, card } from './helpers/window-face-fixture';
import { closures, seeded, speechPlan } from './helpers/blink-rhythm-run';

const FPS = 30, SECONDS = 90;
const named = (aliases: readonly string[]) => (mesh: { morphTargetDictionary?: Record<string, number>; morphTargetInfluences?: number[] }) =>
  Math.max(0, ...Object.entries(mesh.morphTargetDictionary ?? {}).filter(([n]) => aliases.some(a => a.toLowerCase() === n.toLowerCase())).map(([, i]) => mesh.morphTargetInfluences?.[i] ?? 0));
const blinkOf = named(MORPH_ALIASES.blink), smileOf = named(MORPH_ALIASES.smileEyes);

async function run(mood: ReturnType<typeof faceView>, talk: boolean, seed: number, smile = false) {
  const lib = await loadLivelinessForEngine(), rig = await poutRig('Gene', false);
  const lively = new WindowLiveliness(() => {}, seeded(seed)), world = new Scene(), camera = new PerspectiveCamera(32, 420 / 640, 0.1, 3000);
  lively.life.load(lib); lively.sleep.load(lib);
  const view = { ...mood, characterId: `blink-window-${seed}` };
  rig.face.setMood(view); rig.face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace']));
  const plan = speechPlan(seed, SECONDS, talk), shown: number[] = [], sums: number[] = [], smiling: boolean[] = [];
  try {
    for (let k = 0; k <= SECONDS * FPS; k++) {
      const t = k / FPS, raw = plan.raw(t);
      rig.body.setSpeaking(raw);
      if (smile && k % (FPS * 8) === FPS) rig.face.speechBeat('smile-warm', true, false, true); // a warm smile held, every 8 s
      lively.frame(k ? 1 / FPS : 0, rig.body, rig.face, { view, rig: (rig.face as unknown as { rig: WindowFaceRig | null }).rig, env: { shown: true, adjusting: false, voiced: rig.body.mouth?.voiced === true, speaking: raw },
        pointer: { x: 0, y: 0.1 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: false, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false,
        camera, lift: rig.body.figure.floorUnits, width: 420, height: 640, scene: world } as Parameters<WindowLiveliness['frame']>[3]);
      const mesh = rig.body.figure.mesh, b = blinkOf(mesh), s = smileOf(mesh);
      shown.push(b); sums.push(b + s); smiling.push(s > 0.25);
    }
  } finally { rig.close(); }
  return { counts: { ...rig.body.life.rhythm.counts }, perMin: closures(shown).length / (SECONDS / 60), sums, smiling, shown };
}

test('the window\'s frame loop hands the rhythm her mood, her speaking and her voice\'s pauses (Gene, 30 fps)', async () => {
  const calm = faceView({ primary: 'calm', companion: null, values: { D: 25, O: 40, E: 40, N: 30, C: 45 } });
  const excited = faceView({ primary: 'excited', companion: null, values: { D: 80, O: 60, E: 55, N: 85, C: 60 } });
  const quiet = await run(calm, false, 2), talk = await run(calm, true, 2), lively = await run(excited, false, 2);
  assert.ok(talk.counts.pauses >= 10, `her voice's pauses reach the rhythm (${talk.counts.pauses})`);
  assert.equal(quiet.counts.pauses, 0);
  assert.ok(talk.counts.blinks > quiet.counts.blinks, `more while she speaks (${talk.counts.blinks} vs ${quiet.counts.blinks} in ${SECONDS} s)`);
  assert.ok(lively.counts.blinks > quiet.counts.blinks + 3, `her mood's tempo (excited ${lively.counts.blinks} vs calm ${quiet.counts.blinks})`);
  assert.ok(quiet.perMin >= 9 && quiet.perMin <= 21, `the drawn blink closes on the model (${quiet.perMin.toFixed(1)}/min)`);
});

test('a blink over smiling lids closes only the room left, never past shut (Gene, a warm smile held, 30 fps)', async () => {
  const happy = faceView({ primary: 'happy', companion: null, values: { D: 70, O: 70, E: 60, N: 40, C: 70 } });
  const r = await run(happy, false, 3, true);
  const smiling = r.sums.filter((_, i) => r.smiling[i]);
  assert.ok(smiling.length > FPS * 10, `she smiled (${smiling.length} frames)`);
  assert.ok(Math.max(...smiling) <= 1.05, `smile eyes plus the blink at most shut (${Math.max(...smiling).toFixed(3)})`);
  assert.ok(r.shown.some((b, i) => r.smiling[i] && b > 0.3), 'she blinked while smiling');
});
