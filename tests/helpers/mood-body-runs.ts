/** The body package's runs of the app's own wiring (I-306): used by tests/i306-mood-body.test.ts and tests/mood-links.test.ts. */
import assert from 'node:assert/strict';
import type { StanceManner } from '../../shared/behaviors/stance/stance';
import { Scene } from 'three';
import { createReactions, type ReactionMoodPort } from '../../electron/mood/reactions/wiring';
import { setStanceOn } from '../../shared/behaviors/stance';
import type { TasteFaceCue } from '../../shared/behaviors/taste-face';
import type { MoodView } from '../../shared/mood/mood-runtime';
import { standLoop } from '../../scripts/dev/i292-standing/loop';
import { EMPTY_CONTACT } from '../../src/mood/mood-feedback';
import { WindowArbiter } from '../../src/unbound/window-mode/window-arbiter';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { WindowStageInputs } from '../../src/unbound/window-mode/window-stage-inputs';
import { TapMove } from '../../src/unbound/window-mode/window-tap-move';
import { herView, type Her } from './mood-body-view';
import { listenBody } from './window-listen-run';
import { syntheticRig } from './window-face-fixture';
import { windowGene, WINDOW } from './unbound-window';

/** Two seconds of the real window frame loop with this view handed to her liveliness, as window-stage.ts hands the host's. */
export async function standing(view: MoodView) {
  setStanceOn(true);
  const g = await listenBody('gene'), scene = new Scene();
  g.figure.setClips({ pose: g.stand, gesture: null, expression: null }, false); scene.add(g.mesh);
  const loop = await standLoop({ mesh: g.mesh, figure: g.figure, body: g.body, camera: g.camera, scene, profile: g.profile, standard: g.standard, reviewed: g.reviewed },
    { seconds: 2, extra: () => ({ view }) }, { characterId: 'mood-body' });
  try {
    for (let i = 0; i <= 60; i++) loop.step(i / 30);
    return { stance: (loop.lively.stance.rules as unknown as { manner: StanceManner }).manner, springs: loop.lively.performance.motion };
  } finally { loop.close(); g.close(); }
}

/** One tap on her cheek through the stage's own tapAnswer; the farthest her head turns over the first second. */
export async function tapped(her: Her): Promise<number> {
  const g = await windowGene();
  try {
    g.figure.mesh.updateMatrixWorld(true); g.camera.updateMatrixWorld(true);
    const tapMove = new TapMove();
    const stage = { body: { figure: g.figure }, disposed: false, moodView: herView(her), face: { tapMove }, lively: { style: { values: { shy: 50, clingy: 50, lively: 50, restrained: 50 } } },
      gameView: () => ({ camera: g.camera, width: WINDOW.width, height: WINDOW.height }), arbiter: { touched: () => {} }, pace: { wake: () => {} } };
    let far = 0;
    for (const x of [0.5, 0.56, 0.62]) for (const y of [0.16, 0.2, 0.24, 0.3]) {
      if (tapMove.active) break;
      WindowStageInputs.prototype.tapAnswer.call(stage as never, x * WINDOW.width, y * WINDOW.height, { part: 'hair', side: null } as never);
    }
    assert.ok(tapMove.active, 'the tap found her head');
    for (let i = 0; i < 60; i++) { const f = tapMove.frame(1 / 60, { off: false, head: false, face: false, speaking: false, body: false }, null); if (f) far = Math.max(far, Math.abs(f.head.yaw)); }
    return far;
  } finally { g.close(); }
}

/** The taste cues the reaction wiring sends for this view. */
export function tastes(her: Her, taste: 'loved' | 'disliked', random: number): TasteFaceCue {
  const view = { ...herView(her), characterId: 'gene' };
  const mood: ReactionMoodPort = { get: () => view, isTestMoodActive: () => false, setReactionPort: () => {}, reactionBlush: () => ({ done: true }), lift: () => {} };
  const cues: unknown[] = [];
  const app = createReactions({ directory: () => null, defaultEnabled: false, mood: () => mood, persona: () => '', petVisible: () => true, available: () => true, // no-pet-ok: petVisible is the existing option name of createReactions
    actions: () => null, stage: cue => { cues.push(cue); return true; }, ask: async () => '{}', host: { random: () => random } });
  app.taste('gene', 'snack-1', taste);
  return cues[0] as TasteFaceCue;
}

/** The most her eyes narrow in four seconds of a stroke on the window face. */
export function stroked(her: Her): number {
  const face = new WindowFace(); face.attach(syntheticRig()); face.setMood(herView(her)); face.setContact({ ...EMPTY_CONTACT, contact: true, x: 0.2, y: 0.3 });
  let lids = 0;
  for (let i = 0; i < 240; i++) lids = Math.max(lids, face.frame(1 / 60, { shown: true, adjusting: false, voiced: false, speaking: false, heightM: 1.6, naturalBlink: 0, lifeBlush: 0 } as never).lids);
  return lids;
}

/** What her mood alone puts on her face: her brows and the smile, settled (two places). */
export function wears(view: MoodView): { sad: number; joy: number } {
  const face = new WindowFace(); face.attach(syntheticRig()); face.setMood(view); let sad = 0, joy = 0;
  for (let i = 0; i < 480; i++) { const { softFace } = face.frame(1 / 60, { shown: true, adjusting: false, voiced: false, speaking: false, heightM: 1.6, naturalBlink: 0, lifeBlush: 0 } as never); sad = softFace?.sad ?? 0; joy = softFace?.joy ?? 0; }
  return { sad: Math.round(sad * 100) / 100, joy: Math.round(joy * 100) / 100 };
}

/** What her own small things hear: the small window's arbiter as window-stage.ts feeds it. */
export function ownDoingsHear(view: MoodView) {
  const arbiter = new WindowArbiter({ every: () => () => {} });
  arbiter.situation({ shown: true, typing: false, waiting: false, speaking: false, playing: false, view });
  return (arbiter.host as unknown as { ports: { mood(): unknown } }).ports.mood();
}
