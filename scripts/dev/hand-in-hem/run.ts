/**
 * Her hands through a small-window chat, in numbers (docs/claude/2026-12-22-hand-in-hem.md), on the real frame loop of ../i292-standing.
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/hand-in-hem/run.ts [models] [characters] [off,on] [seeds] [fps] [without] [moods]
 * `without`: leave one writer out, to find who moves them: arms (the idle's arm turns), clock (listening does not hold her stand).
 */
import { readFileSync } from 'node:fs';
import { Scene, type AnimationClip, type Object3D, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { parseVmdWith } from '../../../src/foundation/vmd';
import { withKeyframeInterpolation } from '../../../src/stage/keyframe-interpolation';
import { listenBody, type ListenModel } from '../../../tests/helpers/window-listen-run';
import { figureBone } from '../../../src/unbound/model/figure-bones';
import { LimbResidual } from '../../../src/unbound/limb-residual';
import { CHARACTERS, chatIn, type CharacterId } from '../i292-standing/cases';
import { standLoop, type StandFrame, type StandScript } from '../i292-standing/loop';
import { quantile, r1, unexpected } from '../i292-standing/stats';
import { setStancePlay } from '../i292-standing/switch';
import { HandsShownReader, type HandsShown } from './hands-shown';

export type Without = 'arms' | 'clock' | '';
/** What is going on by time (s) in CHAT. */
export const PHASES = { 安静站着: [2.5, 5], 听你说: [6, 11], 在想: [11.6, 14.6], 在说: [15.3, 24.6], 刚说完: [24.6, 27], 说完了: [27, 34] } as const;
export type HandsFrame = StandFrame & { hands: HandsShown | null };

export function shownOf(g: Awaited<ReturnType<typeof listenBody>>): HandsShownReader {
  const own = g.standard?.model, wrist = (side: 'left' | 'right') => (own?.bone((side === 'left' ? 'wristLeft' : 'wristRight') as never) ?? figureBone(g.mesh, [side === 'left' ? '左手首' : '右手首']))!; // ui-zh-ok: MMD bone names inside the model file, not interface text
  const arm = (side: 'left' | 'right') => (own?.bone((side === 'left' ? 'armLeft' : 'armRight') as never) ?? figureBone(g.mesh, [side === 'left' ? '左腕' : '右腕']))!; // ui-zh-ok: MMD bone names inside the model file, not interface text
  const meshes = (own?.meshes ?? [g.mesh]) as SkinnedMesh[];
  return new HandsShownReader({ meshes: meshes.filter(m => m.isSkinnedMesh), wrists: { left: wrist('left'), right: wrist('right') }, arms: [arm('left'), arm('right')] as Object3D[], head: own?.bone('head') ?? g.figure.head, mm: 1000 / g.figure.heightUnits * 1.6 });
}

/** Another standing pose of hers than the default stand (a VMD, turned for this model as the stage turns it). */
function clipFor(g: Awaited<ReturnType<typeof listenBody>>, file: URL): AnimationClip {
  const bytes = readFileSync(file), vmd = parseVmdWith(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, g.transform);
  return (withKeyframeInterpolation(new MMDLoader()) as unknown as { animationBuilder: { build(vmd: unknown, mesh: SkinnedMesh): AnimationClip } }).animationBuilder.build(vmd, g.mesh);
}

export async function handsRun(model: ListenModel, fps: number, script: StandScript, options: { character?: CharacterId; seed?: number; every?: number; without?: Without; pose?: URL } = {}): Promise<HandsFrame[]> {
  const g = await listenBody(model), scene = new Scene(), set = LimbResidual.prototype.set;
  if (options.without === 'arms') LimbResidual.prototype.set = function (t) { set.call(this, { ...t, armRot: undefined }); };
  if (options.without === 'clock') g.figure.setActionClock = () => {};
  g.figure.setClips({ pose: options.pose ? clipFor(g, options.pose) : g.stand, gesture: null, expression: null }, false); scene.add(g.mesh);
  if (options.seed !== undefined) { await new Promise(r => setImmediate(r)); (g.body.idle as unknown as { idle: { reset(seed: number): void } }).idle.reset(options.seed); }
  const loop = await standLoop({ mesh: g.mesh, figure: g.figure, body: g.body, camera: g.camera, scene, profile: g.profile, standard: g.standard, reviewed: g.reviewed }, script, { dispositions: CHARACTERS[options.character ?? 'neutral'].dispositions, seed: 41 + (options.seed ?? 0) });
  const reader = shownOf(g), frames: HandsFrame[] = [], every = Math.max(1, Math.round((options.every ?? 0.25) * fps));
  try { for (let i = 0; i <= Math.round(fps * script.seconds); i++) { const f = loop.step(i / fps); frames.push({ ...f, hands: i % every === 0 ? reader.read() : null }); } }
  finally { loop.close(); g.close(); LimbResidual.prototype.set = set; }
  return frames;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('hand-in-hem/run.ts')) {
  const [models = 'gene,mumi,one', who = 'neutral', switches = 'off,on', seeds = '0', fps = '30', without = '', moods = 'calm'] = process.argv.slice(2);
  for (const model of models.split(',') as ListenModel[]) for (const on of switches.split(',')) for (const character of who.split(',') as CharacterId[]) for (const seed of seeds.split(',')) for (const mood of moods.split(',')) {
    setStancePlay(on === 'on');
    const frames = await handsRun(model, Number(fps), chatIn(mood), { character, seed: Number(seed) || undefined, without: without as Without }); setStancePlay(null);
    console.log(`${model} stance ${on} ${character} seed ${seed} ${mood} unexpected ${unexpected(frames).worst.toFixed(3)}`);
    for (const [phase, [from, to]] of Object.entries(PHASES)) {
      const h = frames.filter(f => f.hands && f.t >= from && f.t < to).map(f => f.hands!), of = (get: (v: HandsShown) => number) => { const v = h.map(get); return `${r1(quantile(v, 0.5))}/${r1(Math.max(...v))}`; };
      console.log(`  ${phase}\tL盖住% ${of(v => v.left.covered * 100)} 深 ${of(v => v.left.deep)}\tR盖住% ${of(v => v.right.covered * 100)} 深 ${of(v => v.right.deep)}\t间隙 ${of(v => v.gap)}\t错开 ${[0, 1, 2].map(k => r1(quantile(h.map(v => v.apart[k]), 0.5))).join(',')}`);
    }
  }
}
