// Her calm face in numbers for the three centres (src/mood/mood-face/centred-reading.ts; docs/claude/2026-12-23-calm-face.md).
//   node node_modules/tsx/dist/cli.mjs scripts/dev/calm-face/numbers.ts                          the made-up temperaments of the page
//   node node_modules/tsx/dist/cli.mjs scripts/dev/calm-face/numbers.ts <mood-state.json copy> [<characters.json copy>]   saved cards: counts and sizes only, no ids and no names
import fs from 'node:fs';
import type { MoodView } from '../../../shared/mood/mood-runtime';
import { STATES, TEMPERAMENTS, stateView, type Five } from './cases';
import { CENTRES, settled, shares } from './settled';

const f = (n: number) => n.toFixed(2);

function row(name: string, baseline: Five, state: keyof typeof STATES, strength = 50): string {
  return `${name} ${STATES[state].name}  ` + CENTRES.map(centre => {
    const { weights, sliders } = settled(stateView(baseline, state, strength), centre), s = shares(weights);
    const most = Object.entries(weights).sort((a, b) => b[1] - a[1])[0];
    return `${centre}: calm ${f(s.calm)} glad ${f(s.glad)} down ${f(s.down)} (${most[0]} ${f(most[1])}) brow ${f(sliders.sad)} smile ${f(sliders.mouthSmile)} eyes ${f(sliders.smileEyes)}`;
  }).join(' | ');
}

const file = process.argv[2];
if (!file) for (const t of TEMPERAMENTS) for (const state of Object.keys(STATES) as (keyof typeof STATES)[]) console.log(row(t.name, t.baseline, state));
else {
  const saved = Object.values((JSON.parse(fs.readFileSync(file, 'utf8')) as { profiles: Record<string, { characterId: string; parameters: MoodView['parameters'] }> }).profiles);
  const ids = process.argv[3] ? new Set((JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) as { cards: { id: string }[] }).cards.map(card => card.id)) : null;
  const cards = saved.filter(p => !ids || ids.has(p.characterId));
  console.log(`profiles ${saved.length}, of them cards that still exist ${cards.length}`);
  const seen = new Map<string, number>();
  for (const card of cards) {
    const text = row('', card.parameters.baseline, 'calm', card.parameters.intensity.expression) + ` | intensity ${card.parameters.intensity.expression}`;
    seen.set(text, (seen.get(text) ?? 0) + 1);
  }
  for (const [text, n] of [...seen].sort()) console.log(`${n}x ${text}`);
}
