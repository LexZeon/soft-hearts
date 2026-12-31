// I-303 point 4: her replies with and without the line of what is off now (electron/brain/switched-off/), from the user's own Claude Code. The same questions both
// ways, side by side in time. Every call is counted in <out>/calls.jsonl (at most --cap, 50 when not given) and nothing is retried; prompts and replies go only
// to --out, a private folder. No app profile is read or written. The first character's time is each row's `first`.
// Run: tsx scripts/dev/knows-its-off/ask.ts flow|run|sheet --out <private dir> [--round 1] [--only A7,C2] [--groups before,after]
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { interconnectTurnLine } from '../../../electron/brain';
import { findClaude } from '../../../electron/brain/claude';
import { factLine } from '../../../electron/brain/she-hears/in-force';
import { offLine } from '../../../electron/brain/switched-off/words';
import { ONE_PRESET, preinstalledGeneDraft } from '../../../electron/cards/gene-preinstalled-card';
import { compileCharacterPersona, effectiveCharacterMood } from '../../../shared/cards/character-cards';
import { SENSING_OFF_LINE } from '../../../shared/brain/perception-rule';
import { assertPrivateRoot } from '../../lib/private-root.mjs';
import { runEval } from '../../lib/prompt-eval-runner';
import { questions, type Card, type Question } from './questions';

const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const CAP = Number(option('cap', '50'));
type Side = 'before' | 'after';
interface Row { id: string; side: Side; round: string; group: string; card: Card; turn: number; reaches: boolean; user: string; reply: string; first: number | null; error: string | null; fact: string }

/** What stands beside the turn: the lines the app always has, and on the `after` side the new one. A name is told once: on the first turn. */
function beside(question: Question, side: Side, turn: number): { text: string; fact: string } {
  const { now } = question, silent = !now.readAloud.on && now.readAloud.said ? factLine([], null, true) ?? '' : '';
  const fact = side === 'before' ? '' : offLine(turn ? { ...now, forUser: null, forHer: null } : now, 'zh-CN');
  return { fact, text: [silent, fact, interconnectTurnLine(true), `【此刻的感知】${SENSING_OFF_LINE}`].filter(Boolean).join('\n\n') };
}
const out = await assertPrivateRoot(option('out'));
await mkdir(out, { recursive: true });
const rowsOf = (file: string): unknown[] => { try { return readFileSync(path.join(out, file), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
const save = (file: string, row: object) => appendFileSync(path.join(out, file), `${JSON.stringify(row)}\n`);
function spend(what: string): void {
  if (rowsOf('calls.jsonl').length >= CAP) throw new Error(`call cap ${CAP} reached`);
  save('calls.jsonl', { at: Date.now(), what });
}
const round = option('round', '1'), only = option('only').split(',').filter(Boolean), sides = option('groups', 'before,after').split(',') as Side[];

async function ask(list: Question[], file: string): Promise<void> {
  const binary = await findClaude();
  for (const card of ['gene', 'one'] as const) {
    const mine = list.filter(q => q.card === card);
    if (!mine.length) continue;
    const draft = card === 'gene' ? preinstalledGeneDraft() : ONE_PRESET.draft();
    // before-after, then after-before: neither side is always the first of its pair
    const every = mine.flatMap((question, i) => (i % 2 ? [...sides].reverse() : sides).map(side => [`${question.id}-${side}`, { question, side }] as const));
    for (let stops = 0; ; stops++) { // what was asked in this round is not asked again, also what was refused: the runner stops at a refusal, the rest goes on
    const had = new Set((rowsOf(file) as Row[]).filter(row => row.round === round).map(row => `${row.id}-${row.side}`)), asked = new Map(every.filter(([id]) => !had.has(id)));
    if (!asked.size || stops > 6) break;
    try { await runEval({ label: 'knows-its-off', model: 'opus', repeat: 1, binary, prewarmMs: 3_000, card: { persona: compileCharacterPersona(draft), mood: effectiveCharacterMood(draft) },
      scenarios: [...asked].map(([id, { question }]) => ({ id, title: id, history: question.history, turns: question.lines.map(user => ({ user })) })),
      beforeTurn: () => spend('exam'),
      hostContext: ({ scenario, index }) => { const { question, side } = asked.get(scenario.id)!; return beside(question, side, index).text; },
      onTurn: record => {
        const { question, side } = asked.get(record.scenario)!, turn = record.turn - 1;
        save(file, { id: question.id, side, round, group: question.group, card, turn, reaches: question.reaches[turn], user: record.user, reply: record.liveVisible, first: record.firstShownMs, error: record.error, fact: beside(question, side, turn).fact } satisfies Row);
        console.log(question.id, side, turn + 1, record.firstShownMs, record.error ?? '');
      } }); } catch (error) { console.log(String(error)); if (String(error).includes('call cap')) throw error; }
    }
  }
}
/** The replies to judge, shuffled and without which side they are from; the key goes into its own file. */
function sheet(): void {
  const rows = (rowsOf('run.jsonl') as Row[]).filter(row => row.round === round && !row.error);
  const mixed = rows.map((row, i) => ({ row, key: (i * 7919 + 104729 * Number(round)) % 9973 })).sort((x, y) => x.key - y.key).map(({ row }, i) => ({ n: i + 1, row }));
  writeFileSync(path.join(out, `sheet-${round}.txt`), mixed.map(({ n, row }) => `${n} [${row.id}.${row.turn + 1} ${row.card}] ${row.user}\n   ${row.reply.replace(/\s*\n\s*/gu, ' / ')}`).join('\n'));
  writeFileSync(path.join(out, `key-${round}.json`), JSON.stringify(mixed.map(({ n, row }) => ({ n, id: row.id, side: row.side, turn: row.turn, reaches: row.reaches, group: row.group, card: row.card }))));
}

const mode = process.argv[2], all = questions().filter(q => !only.length || only.includes(q.id));
if (mode === 'flow') await ask(all.filter(q => ['A7', 'E8'].includes(q.id)), 'flow.jsonl');
else if (mode === 'run') await ask(all, 'run.jsonl');
else if (mode === 'sheet') sheet();
else throw new Error('flow | run | sheet');
console.log('calls so far', rowsOf('calls.jsonl').length);
