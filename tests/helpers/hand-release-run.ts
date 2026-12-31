// Her reach to hold your hand while a speech beat's hand (a V sign, a hand at her cheek) is still up on the same arm, then you let go
// (Codex T-1172, T-1175, T-1176, T-1178, T-1179; docs/claude/2026-12-15-arm-release-receipt.md). The real chain, synthetic input: her reply's
// one beat through the real speech-beat player, the hand reach through the real WindowGames (HandsStageLayer, HandReach), the hold and the
// let-go through the real HandsSession, the games' arm laid over the beat's by withOutGames and layFace, the engine's real ArmReach on a
// small synthetic two-armed skeleton (a sphere skinned to the head gives it a measured face, so the cheek and the V can be carried).
// Per frame: the right wrist's place, the arm layer's pose, target and weight on that hand, and whether the wrist was written.
import { Float32BufferAttribute, PerspectiveCamera, SphereGeometry, Vector3, type SkinnedMesh } from 'three';
import { standardMesh } from '../../src/unbound/model/standard-skeleton';
import { ArmReach, type HandTargets } from '../../src/unbound/arm-reach';
import { substeps } from '../../src/unbound/dynamics';
import { WindowGames } from '../../src/unbound/window-mode/window-games';
import { withOutGames } from '../../src/unbound/her/out-games';
import { layFace } from '../../src/unbound/her/face-goals';
import { REST_TARGETS, type PoseTargets } from '../../src/unbound/motion/generator';
import { ProceduralGenerator } from '../../src/unbound/motion/procedural';
import { UnboundSpeechBeats, speechBeatGatesOf } from '../../src/unbound/speech-beat-player';
import { NEUTRAL_HAND_STYLE } from '../../shared/behaviors/hands/knobs';
import { HandsSession } from '../../shared/behaviors/hands/session';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import type { HandWrite } from '../../src/unbound/arm-ability';

export type ReleaseWord = 'v' | 'hand-cheek';
export interface ReleaseFrame {
  f: number; t: number;
  session: string; stage: string;
  /** The games' aim weight on the right hand this frame (null: none). */
  aim: number | null;
  /** The arm layer's pose on the right hand, its target weight and realized weight. */
  pose: string | null; target: number; weight: number;
  /** The right wrist was written this frame. */
  written: boolean;
  receipt: { pose: string; state: HandWrite } | null;
  /** The right wrist (mm, model space). */
  wrist: [number, number, number];
}
export interface ReleaseRun { fps: number; heldAt: number | null; releaseAt: number | null; frames: ReleaseFrame[] }

/** A two-armed body with three finger roots per hand and a head the arm layer can measure. */
export function releaseRig(): SkinnedMesh {
  const specs: Parameters<typeof standardMesh>[0][number][] = [];
  const bone = (name: string, parent: number, x: number, y: number, z = 0) => specs.push({ name, slot: null, finger: null, parent, position: new Vector3(x, y, z) } as never) - 1;
  bone('上半身', -1, 0, 13); bone('頭', 0, 0, 16); // ui-zh-ok: MMD bone names
  for (const [side, d] of [['左', 1], ['右', -1]] as const) { // ui-zh-ok: MMD bone names
    const upper = bone(`${side}腕`, 0, 1.65 * d, 14), elbow = bone(`${side}ひじ`, upper, 4 * d, 12.5), wrist = bone(`${side}手首`, elbow, 6 * d, 11); // ui-zh-ok: MMD bone names
    ['人', '中', '薬', '小'].forEach((finger, i) => { // ui-zh-ok: MMD bone names
      let parent = wrist;
      ['１', '２', '３'].forEach((n, j) => { parent = bone(`${side}${finger}指${n}`, parent, (6.6 + 0.23 * j) * d, 10.55 - 0.14 * j, (i - 1.5) * 0.19); }); // ui-zh-ok: MMD bone names
    });
  }
  const mesh = standardMesh(specs, []);
  const geometry = new SphereGeometry(1, 24, 16).translate(0, 16, 0), skin = Array.from({ length: geometry.attributes.position.count }, () => [1, 0, 0, 0]).flat();
  for (const key of ['skinIndex', 'skinWeight']) geometry.setAttribute(key, new Float32BufferAttribute(skin, 4));
  mesh.geometry = geometry;
  return mesh;
}

export interface ReleaseOptions {
  word: ReleaseWord; fps: number;
  /** When you let go (s); null: you keep holding. */
  release: number | null;
  /** How long the run is (s). */
  seconds?: number;
  /** A control: from the let-go on, the games' arms are dropped (nothing of the reach asks for her hand any more). */
  dropAfterRelease?: boolean;
  /** Rewrites the hands the arm layer gets (a control that removes a field, a test that adds one). */
  hands?: (hands: HandTargets, f: number) => HandTargets;
}

export function runHandRelease(options: ReleaseOptions): ReleaseRun {
  const { fps, word } = options, dt = 1 / fps, { h, count } = substeps(dt), mm = MMD_UNIT_M * 1000;
  const startAt = Math.round(0.5 * fps), releaseAt = options.release === null ? null : Math.round(options.release * fps), last = Math.round((options.seconds ?? 5.5) * fps);
  const camera = new PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 14, 30); camera.updateMatrixWorld(true);
  const mesh = releaseRig(), arm = new ArmReach(mesh), figure = { mesh, canAim: arm.canAim.bind(arm) };
  const games = new WindowGames(null, () => figure), input = { mesh, pointer: { x: 0, y: 0 }, follow: true, camera };
  const session = new HandsSession({ id: 'h', use: 'hold', style: NEUTRAL_HAND_STYLE, waitMs: 4000 }, 500, () => 0.5);
  games.frame(0, input);
  const player = new UnboundSpeechBeats(new ProceduralGenerator());
  const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } } as never, home = { x: 0, z: -0.85 }, sense = { head: null, root: { heading: 0 } } as never;
  player.receive({ id: 't', type: 'beats', text: '', speechBeats: { beats: [{ at: 0, word, how: 'once' }] } } as never);
  player.receive({ id: 't', type: 'delta', text: '好' } as never);
  const wrist = mesh.skeleton.bones.find(b => b.name === '右手首')!; // ui-zh-ok: MMD bone name
  const frames: ReleaseFrame[] = [];
  let canTouch = false, heldAt: number | null = null, started = false;
  const right = () => (arm as unknown as { sides: { s: number; pose: string | null; weight: { value: number; target: number } }[] }).sides.find(s => s.s === -1)!;
  try {
    for (let f = 0; f <= last; f++) {
      if (f === startAt) started = games.startHands({ use: 'hold', style: NEUTRAL_HAND_STYLE });
      if (f === startAt && !started) throw new Error('the reach did not start');
      const touch = canTouch && (heldAt === null || f === releaseAt);
      const gs = games.handsState()!;
      const step = f < startAt ? { commands: [] as string[], answers: [] } : session.step({ now: 500 + (f - startAt) * 1000 / fps, arrived: gs.arrived, far: gs.far, blocked: false, stageIdle: !gs.active, touch });
      for (const c of step.commands) { games.handsCommand(c as never); if (c === 'hold') heldAt = f; }
      let owner: PoseTargets = REST_TARGETS;
      player.frame(dt, lens, home, { sense, setPoseTargets: (p: PoseTargets) => { owner = p; } } as never, true, speechBeatGatesOf(null, true, games.armsHeld(false)));
      const out = games.frame(dt, input);
      const dropped = options.dropAfterRelease && releaseAt !== null && f >= releaseAt ? { ...out, hands: { left: null, right: null } } : out;
      const face = { expr: {}, exprNamed: {}, torso: REST_TARGETS.torso, head: REST_TARGETS.head } as never;
      const laid = layFace(owner, withOutGames(face, dropped, owner));
      const hands = laid.hands ?? { left: null, right: null };
      arm.set(options.hands ? options.hands(hands, f) : hands);
      for (let i = 0; i < count; i++) arm.advance(h);
      const saved = new Map<object, { copy(q: unknown): unknown }>();
      if (arm.active) arm.apply(bone => { if (!saved.has(bone)) saved.set(bone, bone.quaternion.clone()); });
      mesh.updateMatrixWorld(true);
      games.after(camera);
      const anchor = games.handsAnchor(camera, 600, 600);
      canTouch = !!anchor && anchor.x >= 0 && anchor.x < 600 && anchor.y >= 0 && anchor.y < 600;
      const p = wrist.getWorldPosition(new Vector3()).multiplyScalar(mm), side = right(), receipt = arm.receipts.get('right');
      frames.push({ f, t: f / fps, session: f < startAt ? 'idle' : session.phase, stage: games.handsState()?.phase ?? 'idle', aim: out.hands.right?.weight ?? null,
        pose: side.pose, target: side.weight.target, weight: side.weight.value, written: saved.has(wrist),
        receipt: receipt ? { pose: receipt.pose, state: receipt.state } : null, wrist: [p.x, p.y, p.z] });
      for (const [bone, q] of saved) (bone as { quaternion: { copy(q: unknown): unknown } }).quaternion.copy(q);
      mesh.updateMatrixWorld(true);
    }
  } finally { games.dispose(); mesh.geometry.dispose(); mesh.skeleton.dispose(); }
  return { fps, heldAt, releaseAt, frames };
}

/** Distance between two wrist places (mm). */
export const apart = (a: [number, number, number], b: [number, number, number]): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
