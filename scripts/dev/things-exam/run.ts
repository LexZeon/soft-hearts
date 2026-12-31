// How right "你生活里的人和事" is: the made-up chats in cases.json go to the app's own small model with the app's own note prompt,
// and what the page would list from the note is compared with the answers written beforehand. Every chat here is invented.
//
//   tsx scripts/dev/things-exam/run.ts --out <rows.jsonl> [--cases cases.json,more.json] [--runs 2] [--system <prompt.txt>] [--cap 60] [--lanes 4] [--really-call-claude]
//   tsx scripts/dev/things-exam/run.ts --score <rows.jsonl>          (no call: scores what was saved)
//
// Record: docs/claude/2026-12-30-notes-things.md.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { quickLineWithClaude } from '../../../electron/initiative/inner-loop/model';
import { MEMORY_NOTE_SYSTEM_PROMPT, faithfulNote, memoryNotePrompt, pageNames, parseMemoryNote } from '../../../shared/memory/memory-notes/note';
import { startRun } from '../../lib/real-call-guard';

interface Case { id: string; lang: string; messages: { role: 'user' | 'assistant'; content: string }[]; want: string[][]; ok: string[] }
interface Row { id: string; run: number; raw: string }
const load = (name: string) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8')) as Case[];
const cases = ['cases.json', 'more.json', 'long.json'].flatMap(load);
const squash = (s: string) => s.normalize('NFKC').toLocaleLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
const same = (a: string, b: string) => { const x = squash(a), y = squash(b); return x === y || (y.length >= 2 && x.includes(y)) || (x.length >= 2 && y.includes(x)); };

/** The names the page would list from one answer of the note-taker; null when the answer is no note. */
function listed(c: Case, raw: string): string[] | null {
  const parsed = parseMemoryNote(raw);
  if (!parsed) return null;
  const note = faithfulNote(parsed, c.messages);
  const names = pageNames(note);
  return [...new Set([...names.people, ...names.things])];
}

function score(rows: readonly Row[]): void {
  let shown = 0, wrong = 0, wanted = 0, kept = 0, notes = 0, invalid = 0;
  const errors: string[] = [];
  for (const row of rows) {
    const c = cases.find(x => x.id === row.id)!;
    const items = listed(c, row.raw);
    if (!items) { invalid++; errors.push(`${row.id}#${row.run} 不是笔记`); continue; }
    notes++;
    const fine = [...c.want.flat(), ...c.ok];
    const bad = items.filter(item => !fine.some(name => same(item, name)));
    const missed = c.want.filter(names => !items.some(item => names.some(name => same(item, name))));
    shown += items.length; wrong += bad.length; wanted += c.want.length; kept += c.want.length - missed.length;
    if (bad.length) errors.push(`${row.id}#${row.run} 漏进：${bad.join('、')}`);
    if (missed.length) errors.push(`${row.id}#${row.run} 丢了：${missed.map(m => m[0]).join('、')}`);
  }
  console.log(errors.join('\n'));
  const pct = (a: number, b: number) => `${a}/${b} = ${b ? (100 * a / b).toFixed(1) : '-'}%`;
  console.log(`笔记 ${notes}（不合格式 ${invalid}）\n页上列出的里不该进的：${pct(wrong, shown)}\n该进的留住：${pct(kept, wanted)}`);
}

const read = (file: string) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as Row);
const argv = process.argv.slice(2);
const value = (name: string) => { const i = argv.indexOf(`--${name}`); return i < 0 ? undefined : argv[i + 1]; };
const { fake } = startRun(argv, { values: ['out', 'cases', 'runs', 'system', 'cap', 'lanes', 'score'], flags: [] });
if (value('score')) score(read(value('score')!));
else {
  const out = value('out');
  if (!out) throw new Error('要给 --out。');
  const done = new Set((existsSync(out) ? read(out) : []).map(row => `${row.id}#${row.run}`));
  const asked = (value('cases') ?? 'cases.json').split(',').flatMap(load), system = value('system') ? readFileSync(value('system')!, 'utf8') : MEMORY_NOTE_SYSTEM_PROMPT;
  const todo = Array.from({ length: Number(value('runs') ?? 2) }, (_, run) => run).flatMap(run => asked.map(c => ({ c, run }))).filter(x => !done.has(`${x.c.id}#${x.run}`)).slice(0, Number(value('cap') ?? 60));
  if (fake) { console.log(`假跑：会问 ${todo.length} 次。`); process.exit(0); }
  let next = 0, calls = 0;
  await Promise.all(Array.from({ length: Number(value('lanes') ?? 4) }, async () => {
    while (next < todo.length) {
      const { c, run } = todo[next++]!;
      calls++;
      try {
        const { text } = await quickLineWithClaude(memoryNotePrompt(c.messages), system, AbortSignal.timeout(60_000));
        appendFileSync(out, JSON.stringify({ id: c.id, run, raw: text }) + '\n');
      } catch (error) { console.log(`${c.id}#${run} 没问成：${String(error).slice(0, 200)}`); }
    }
  }));
  console.log(`这一批调用 ${calls} 次。`);
  process.exit(0);
}
