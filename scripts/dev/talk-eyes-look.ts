// Her eyes while she talks with a laugh or a content face held (docs/claude/2026-12-21-eyes-shut-while-talking.md): made-up lines through the
// real code of both stages on Gene, Mumi and One. Numbers: the share of the speaking time her eyes are shut and half shut. Pictures (--pictures):
// the small software renderer (no app, no window), one frame every --every seconds, a face crop as on the user's window.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/talk-eyes-look.ts <label> [--models Gene,Mumi,One] [--stages window,full] [--fps 60]
//     [--scenes laugh,content,sly,twice,mixed] [--pictures] [--every 0.25] [--film]   → .local/talk-eyes/<label>/
// Heavy with --pictures: one model a process, side by side.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PerspectiveCamera, Vector3 } from 'three';
import { encodePng, renderMeshes, type Picture } from '../../tests/helpers/soft-render';
import { poutRig, view, type PoutModel, type PoutRig } from '../../tests/helpers/pout-talk-run';
import { talkEyesRun, talkSummary, type TalkBeat, type TalkStage } from '../../tests/helpers/talk-eyes-run';
import { pending, root } from './pout-picture';

const arg = (name: string, fallback: string) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const has = (name: string) => process.argv.includes(name);
const label = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'now';
/** Made-up lines (nobody's words): what she performs, and when. */
export const SCENES: Record<string, { talkS: number; beats: TalkBeat[] }> = {
  laugh: { talkS: 7, beats: [{ at: 0.3, word: 'laugh' }] },
  content: { talkS: 7, beats: [{ at: 0.3, word: 'content' }] },
  sly: { talkS: 6, beats: [{ at: 0.3, word: 'sly' }] },
  warm: { talkS: 6, beats: [{ at: 0.3, word: 'smile-warm' }] },
  twice: { talkS: 9, beats: [{ at: 0.3, word: 'laugh' }, { at: 4.5, word: 'laugh' }] },
  mixed: { talkS: 22, beats: [{ at: 0.2, word: 'smile-warm' }, { at: 4, word: 'laugh' }, { at: 9, word: 'content' }, { at: 14, word: 'sly' }, { at: 17.5, word: 'laugh', how: 'once' }] },
};
const FPS = Number(arg('--fps', '60')), every = Number(arg('--every', '0.25')), out = path.join(root, '.local', 'talk-eyes', label);
mkdirSync(out, { recursive: true });
const DIR: Record<PoutModel, string | null> = { Gene: path.join(root, 'assets/bundled/mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/model'), Mumi: path.join(root, 'assets/bundled/mumi'), One: null };
const W = 300, H = 300;
function face(rig: PoutRig): Picture {
  rig.body.figure.mesh.updateMatrixWorld(true);
  const { unit, mouth } = view(rig), center = mouth.clone().add(new Vector3(0, unit * 0.26, 0));
  const camera = new PerspectiveCamera(2 * Math.atan(0.62 / 8) * 180 / Math.PI, W / H, unit, unit * 30);
  camera.position.copy(center).add(new Vector3(0, 0, unit * 8)); camera.lookAt(center); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  return renderMeshes(rig.drawn.filter(m => m.visible), camera, W, H, { modelDir: DIR[rig.model], background: [154, 160, 171], flat: true });
}
const table: Record<string, unknown>[] = [];
for (const model of arg('--models', 'Gene,Mumi,One').split(',') as PoutModel[]) for (const stage of arg('--stages', 'full,window').split(',') as TalkStage[]) for (const name of arg('--scenes', 'laugh,content,sly,warm,twice,mixed').split(',')) {
  const scene = SCENES[name], rig = await poutRig(model), dir = path.join(out, `${model}-${stage}-${name}`);
  await Promise.all(pending);
  if (has('--pictures')) mkdirSync(dir, { recursive: true });
  try {
    const step = Math.round(every * FPS), frames = await talkEyesRun(rig, FPS, { ...scene, stage, mood: arg('--mood', 'calm') as 'calm' | 'happy', after: 1.5,
      each: (t, k) => { if (has('--pictures') && k % step === 0) writeFileSync(path.join(dir, `${String(Math.round(t * 1000)).padStart(5, '0')}.png`), encodePng(face(rig))); } });
    const s = talkSummary(frames, FPS), round = (v: number) => +v.toFixed(3);
    table.push({ model, stage, scene: name, shut: `${Math.round(s.shut * 100)}%`, half: `${Math.round(s.half * 100)}%`, longestShutS: round(s.longestShutS), longestLowS: round(s.longestLowS) });
    writeFileSync(path.join(out, `${model}-${stage}-${name}.json`), JSON.stringify(frames.map(f => [round(f.t), round(f.closure), round(f.natural), ...Object.values(f.shapes).map(round)])));
  } finally { rig.close(); }
}
console.table(table);
writeFileSync(path.join(out, `summary-${arg('--models', 'all').replace(/,/gu, '-')}${arg('--mood', '') ? `-${arg('--mood', '')}` : ''}.json`), JSON.stringify(table, null, 1));
