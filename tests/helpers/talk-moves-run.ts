// Her talk moves on the companion window's real figure loop (tests/helpers/unbound-window.ts, unbound-vrm.ts): the clip layer over her idle, at
// any frame rate. What comes back is what was drawn: every tracked joint's world turn, her finger joints, where her hands are.
import { Quaternion, Vector3, type Bone } from 'three';
import { WindowClips } from '../../src/unbound/window-mode/window-clips';
import { figureBone } from '../../src/unbound/model/figure-bones';
import { TALK_MOVES, type TalkManner } from '../../shared/behaviors/talk-moves';
import { smoothCapturedClip } from '../../src/senses';
import { isChatGestureTrack } from '../../src/stage';
import { catalogMotionFile } from './frame-stats';
import { standClip } from './unbound-gene';
import { windowGene } from './unbound-window';
import { windowVrm } from './unbound-vrm';
import { syntheticVrm } from './synthetic-vrm';

const ARMS = ['上半身', '上半身2', '首', '頭', '左肩', '右肩', '左腕', '右腕', '左ひじ', '右ひじ', '左手首', '右手首'];
/** The two captured clips as the host cuts them (shared/actions/chat-gesture.ts). */
const OLD = { explain: { file: catalogMotionFile('genea-2022-gestures', 'speaking-gesture-2'), s: 6 }, upbeat: { file: catalogMotionFile('mpi-embm-gestures', 'conversation-joy'), s: 88 / 30 } };
const LEGS = ['左足', '右足', '左ひざ', '右ひざ', '左足首', '右足首'];
export interface TalkRun { fps: number; move?: string; old?: { clip: 'explain' | 'upbeat'; strength: number }; side?: 'left' | 'right'; manner?: Partial<TalkManner>; stopAt?: number; then?: { move: string; at: number };
  voice?: (t: number) => number; seconds?: number; model?: 'gene' | 'vrm'; edit?: (bones: readonly Bone[]) => void; playAt?: number }
export async function talkRun(run: TalkRun) {
  const g = run.model === 'vrm' ? await windowVrm(syntheticVrm({ body: 'full' } as never)) : await windowGene(), mesh = 'fixture' in g ? g.fixture.mesh : g.standard.mesh, figure = g.figure;
  if ('fixture' in g) figure.setClips({ pose: await standClip(mesh), gesture: null, expression: null }, false);
  run.edit?.(mesh.skeleton.bones);
  const clips = new WindowClips(mesh, () => 0, null); figure.setMotionLayer(clips);
  const find = (names: readonly string[]) => names.map(name => figureBone(mesh, [name])).filter((b): b is Bone => !!b);
  const bones = find(ARMS), legs = find(LEGS), wrists = find(['左手首', '右手首']), fingers = mesh.skeleton.bones.filter(b => /[親人中薬小]指/.test(b.name)), root = figureBone(mesh, ['上半身'])!;
  const playAt = run.playAt ?? 1, move = TALK_MOVES.find(m => m.id === run.move), manner: TalkManner = { size: 1, pace: 1, close: 0, ...run.manner };
  const seconds = run.seconds ?? playAt + (move ? (move.end + move.down) / manner.pace : 6) + 0.6, old = run.old ? await standClip(mesh, OLD[run.old.clip].file) : null;
  if (old) { old.duration = OLD[run.old!.clip].s; smoothCapturedClip(old, isChatGestureTrack); }
  const frames: Quaternion[][] = [], feet: Quaternion[][] = [], digits: Quaternion[][] = [], hands: Vector3[][] = [], states: ReturnType<typeof clips.chat.getState>[] = [], morphs: number[][] = [];
  const done = new Set<string>(), once = (key: string, due: boolean) => due && !done.has(key) && !!done.add(key), of = (id: string) => TALK_MOVES.find(m => m.id === id)!;
  try {
    for (let i = 0; i <= Math.round(run.fps * seconds); i++) {
      const t = i / run.fps, dt = i ? 1 / run.fps : 0;
      if (once('play', t >= playAt)) { if (old) clips.chat.play({ id: 'a', clip: old, strength: run.old!.strength }); else if (move) clips.playTalk({ id: 'a', move, side: run.side ?? 'right', manner }); }
      if (run.stopAt !== undefined && once('stop', t >= playAt + run.stopAt)) clips.yieldChat();
      if (run.then && once('then', t >= playAt + run.then.at)) clips.playTalk({ id: 'b', move: of(run.then.move), side: 'left', manner });
      clips.chat.moves.heard = { open: run.voice?.(t - playAt) ?? 0, speaking: !!run.voice };
      g.body.frame(dt, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: false }, dt);
      mesh.updateMatrixWorld(true);
      const world = (list: readonly Bone[]) => list.map(b => b.getWorldQuaternion(new Quaternion()));
      frames.push(world(bones)); feet.push(world(legs)); digits.push(fingers.map(b => b.quaternion.clone()));
      hands.push(wrists.map(b => root.worldToLocal(b.getWorldPosition(new Vector3())))); states.push(clips.chat.getState()); morphs.push([...(mesh.morphTargetInfluences ?? [])]);
    }
  } finally { clips.dispose(); g.close(); }
  const at = (list: unknown[], from: number, to: number) => list.slice(Math.round((playAt + from) * run.fps), Math.round((playAt + to) * run.fps) + 1);
  return { names: bones.map(b => b.name), frames, feet, digits, hands, states, morphs, playAt, span: (from: number, to: number) => at(frames, from, to) as Quaternion[][], fingerSpan: (from: number, to: number) => at(digits, from, to) as Quaternion[][] };
}
