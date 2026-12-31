/**
 * I-292: how she stands, in numbers, on the real frame loop (./loop.ts) in node, on the three bundled models.
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/i292-standing/run.ts [models] [scenes] [now|proposal|both] [fps] [character]
 * Prints one line per run; writes nothing.
 */
import { Scene } from 'three';
import { listenBody, type ListenModel } from '../../../tests/helpers/window-listen-run';
import type { GeneEdit } from '../../../tests/helpers/unbound-gene';
import { CHARACTERS, CHAT_PARTS, STAND_SCENES, type CharacterId } from './cases';
import { standLoop, type StandFrame, type StandOptions, type StandScript } from './loop';
import { describe } from './stats';
import { setStancePlay } from './switch';

export async function standRun(model: ListenModel, fps: number, script: StandScript, options: StandOptions & { edit?: GeneEdit } = {}): Promise<StandFrame[]> {
  const g = await listenBody(model, options.edit), scene = new Scene();
  g.figure.setClips({ pose: g.stand, gesture: null, expression: null }, false); scene.add(g.mesh);
  const loop = await standLoop({ mesh: g.mesh, figure: g.figure, body: g.body, camera: g.camera, scene, profile: g.profile, standard: g.standard, reviewed: g.reviewed }, script, options);
  const frames: StandFrame[] = [];
  try { for (let i = 0; i <= Math.round(fps * script.seconds); i++) frames.push(loop.step(i / fps)); }
  finally { loop.close(); g.close(); }
  return frames;
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('i292-standing/run.ts')) {
  const [models = 'gene,mumi,one', scenes = 'quiet,chat,sad,happy,close,distant', which = 'now', fps = '30', who = 'neutral'] = process.argv.slice(2);
  setStancePlay(which === 'proposal');
  for (const scene of scenes.split(',')) for (const model of models.split(',') as ListenModel[]) {
    const frames = await standRun(model, Number(fps), STAND_SCENES[scene], { dispositions: CHARACTERS[who as CharacterId].dispositions });
    if (scene === 'chat') for (const [part, [from, to]] of Object.entries(CHAT_PARTS)) console.log(JSON.stringify({ model, scene: `chat:${part}`, ...describe(frames.filter(f => f.t >= from && f.t <= to)) }));
    console.log(JSON.stringify({ model, scene, ...describe(frames) }));
  }
}
