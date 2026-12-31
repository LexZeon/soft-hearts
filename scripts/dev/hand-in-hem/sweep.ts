/**
 * Hand in hem: before and after in one table, the worst over every run (docs/claude/2026-12-22-hand-in-hem.md). "Before" is this tree with the
 * joined hands left out.
 *   node scripts/dev/heavy.mjs --label hem -- node node_modules/tsx/dist/cli.mjs scripts/dev/hand-in-hem/sweep.ts [models] [characters] [seeds] [moods] [quiet seconds instead of a chat]
 * Her mood changes how she stands (../i292-standing/cases.ts): sad, her waist and chest bend most, so that is where her hands sink first.
 */
import { JoinedHands } from '../../../src/unbound/joined-hands';
import type { ListenModel } from '../../../tests/helpers/window-listen-run';
import { STAND_SCENES, chatIn, type CharacterId } from '../i292-standing/cases';
import { quantile, unexpected } from '../i292-standing/stats';
import { setStancePlay } from '../i292-standing/switch';
import { handsRun } from './run';

const [models = 'gene,mumi,one', who = 'neutral,lively,reserved', seeds = '0,1,2', moods = 'calm,sad,happy,close,distant', quiet] = process.argv.slice(2), of = JoinedHands.of;
for (const model of models.split(',') as ListenModel[]) for (const mood of moods.split(',')) for (const before of [true, false]) {
  const worst = { runs: 0, gap: 0, deep: 0, covered95: 0, step60: 0, step30: 0 };
  for (const character of who.split(',') as CharacterId[]) for (const on of [false, true]) for (const fps of quiet ? [60] : [60, 30]) for (const seed of seeds.split(',')) {
    setStancePlay(on); if (before) JoinedHands.of = () => null;
    const frames = await handsRun(model, fps, quiet ? { ...STAND_SCENES.quiet, mood: chatIn(mood).mood, seconds: Number(quiet) } : chatIn(mood), { character, seed: Number(seed) || undefined, every: 0.5 }); JoinedHands.of = of; setStancePlay(null);
    const h = frames.filter(f => f.hands && f.t > 2).map(f => f.hands!), step = fps === 60 ? 'step60' : 'step30';
    worst.runs++; worst.gap = Math.max(worst.gap, ...h.map(x => x.gap)); worst.deep = Math.max(worst.deep, ...h.map(x => Math.max(x.left.deep, x.right.deep)));
    worst.covered95 = Math.max(worst.covered95, quantile(h.map(x => 100 * Math.max(x.left.covered, x.right.covered)), 0.95)); worst[step] = Math.max(worst[step], unexpected(frames).worst);
  }
  console.log(model, mood, before ? 'before' : 'after ', Object.entries(worst).map(([k, v]) => `${k} ${Math.round(v * 1000) / 1000}`).join('  '));
}
process.exit(0);
