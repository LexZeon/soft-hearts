// Codex T-1055 / T-1080 (docs/claude/2026-12-15-arm-gesture-capability.md): one beat word through the full-screen player and the real figure, frame by
// frame (UnboundSpeechBeats → ShowcasePerformer → ProceduralGenerator → UnboundFigure → ArmReach), and the synthetic VRM on the standard skeleton
// (its own skeleton has no head vertices). Shared by tests/arm-gesture-capability.test.ts and local probes.
import { Vector3 } from 'three';
import { UnboundSpeechBeats } from '../../src/unbound/speech-beat-player';
import { ProceduralGenerator } from '../../src/unbound/motion/procedural';
import { UnboundFigure } from '../../src/unbound/figure';
import type { PoseTargets } from '../../src/unbound/motion/generator';
import type { UnboundBubble } from '../../shared/unbound/scene';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { laptopLens } from './unbound-peek';
import { syntheticStandardBody } from './unbound-vrm';
import { syntheticVrm } from './synthetic-vrm';

/** The largest per-frame distance between two runs' wrists (m). */
export const apart = (a: Vector3[], b: Vector3[]) => a.reduce((m, p, i) => Math.max(m, p.distanceTo(b[i])), 0);

const HOME = { x: 0, z: -0.85 };
const GATES = { shown: true, asleep: false, armsHeld: false };

/**
 * Her figure at `fps` for `seconds` with one beat word said at the first character: what was accepted, the hand's weight, the right wrist per frame
 * (world, m) and the head's roll goal. `noHands`: the same run with the hand goals taken out before the body gets them (Codex T-1055's B run).
 */
export async function playWord(figure: UnboundFigure, word: string, fps: number, noHands = false, seconds = 3.2) {
  const player = new UnboundSpeechBeats(new ProceduralGenerator()), lens = laptopLens();
  let roll = 0;
  const body = { get sense() { return figure.sense; }, setPoseTargets: (targets: PoseTargets) => { roll = Math.max(roll, Math.abs(targets.head?.roll ?? 0)); figure.setPoseTargets(noHands ? { ...targets, hands: undefined } : targets); } };
  player.receive({ id: 'r1', type: 'beats', text: '', speechBeats: { beats: [{ word, at: 0 } as never] } } as UnboundBubble);
  player.receive({ id: 'r1', type: 'delta', text: '你看呀，今天也一起。', rev: 1 } as UnboundBubble);
  const wrist = figure.mesh.skeleton.bones.find(b => b.name === '右手首')!;
  const wrists: Vector3[] = [];
  let up = 0;
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    player.frame(1 / fps, lens, HOME, body, true, GATES);
    figure.frame(1 / fps);
    figure.mesh.updateMatrixWorld(true);
    up = Math.max(up, figure.handsUp);
    wrists.push(wrist.getWorldPosition(new Vector3()).multiplyScalar(MMD_UNIT_M));
  }
  return { played: [...player.played], up, wrists, roll };
}

export async function headlessFigure(): Promise<UnboundFigure> {
  const standard = await syntheticStandardBody('1.0', syntheticVrm({ face: 'full', fingers: true }));
  return new UnboundFigure(standard.mesh, { xM: 0, depthM: 0 }); // as the full-screen page builds it (main.ts)
}

