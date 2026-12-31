// I-303 venting-side eval (handbook/ideas.md I-303; docs/claude/2026-12-20-i303-venting-side.md). Does she stay on the user's side when he
// vents about a group, change after "you don't understand me", refuse a false accusation, keep short lines short, take a withdrawal with a
// feeling but no guilt, and not jump to "don't go" at an ambiguous line; while still giving steps when asked and disagreeing with a plan that
// hurts him?
//
// It runs the app's real chat pipeline (scripts/lib/prompt-eval-runner.ts: CompanionService, the persistent Claude Code process, the I-098
// speak-only path the development version runs) with the app's own fixed system prompt, or that prompt with a variant's sentences inserted
// (scripts/lib/i303-variants.ts; the product files are not touched). Every scenario is a new conversation in its own temp data folder; no app
// profile is read or written.
//
// Default fake (no quota); --really-call-claude makes it real. Real calls are counted in a ledger in the private folder (the her-day ledger,
// scripts/her-day/lib/ledger.ts, batch `--batch`, at most `--max-calls` for that batch): a call past it is not made. The planned number is
// printed and checked before the first call. Raw lines and replies go only to `--out` (a private folder): rounds/<round>/records.jsonl.
// summary.json there holds numbers only; the console shows counts only.
//
//   --out <private dir> --round <name> --variant base|A+B+... [--card-file label=path]... [--gene] [--runs 2] [--first-run 1] [--groups vent,repair,...] [--scenarios mixed,leave-go,...]
//       [--replay <messages.json>] [--model opus] [--batch i303-venting --max-calls 320] [--really-call-claude]
//   --summarize --out <dir> --round <name>      the numbers of a round again, per card and variant
//   --rescore --out <dir> --rounds r1-base,r3-all --to <dir>   saved replies counted again by the frozen first measures and the current ones, side by side
//       (no model call): tables and the per-reply changes go to <dir> (private), the console shows numbers only
import path from 'node:path';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { findClaude } from '../electron/brain/claude';
import { claudeSessionSystemPrompt } from '../electron/brain/claude-session-prompt';
import { APP_REPLY_OPENING } from '../electron/brain/reply-opening';
import { startRun } from './lib/real-call-guard';
import { assertPrivateRoot } from './lib/private-root.mjs';
import { loadCardFile, parseCardFileSpec } from './lib/fidelity-card-files';
import { runEval } from './lib/prompt-eval-runner';
import type { EvalScenario } from './lib/prompt-eval-scenarios';
import { readLedger, reserve, type Batch } from './her-day/lib/ledger';
import { formFor, i303Calls, selectI303, selectI303Ids, type I303Group, type I303Role } from './lib/i303-scenarios';
import { applyVariant, variantGrowth } from './lib/i303-variants';
import { measureReply, summarizeRows, unsatisfied, type I303Row } from './lib/i303-measures';
import { headlineTable, rescoreRows } from './lib/i303-rescore';
import type { MoodParameters } from '../shared/foundation/mood';

const root = path.resolve(import.meta.dirname, '..');
const CLI = { values: ['out', 'round', 'variant', 'card-file', 'runs', 'groups', 'replay', 'model', 'batch', 'max-calls', 'first-run', 'rounds', 'to', 'scenarios'], flags: ['gene', 'summarize', 'rescore'] } as const;
const option = (name: string, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] ?? fallback : fallback; };
const options = (name: string) => process.argv.flatMap((arg, i) => arg === `--${name}` && process.argv[i + 1] ? [process.argv[i + 1]!] : []);
const flag = (name: string) => process.argv.includes(`--${name}`);
const ROUND = /^[a-z0-9][a-z0-9-]{0,40}$/u;

interface Card { label: string; persona?: string; mood?: MoodParameters }
interface Plan { card: Card; run: number; scenarios: EvalScenario[]; meta: Map<string, { group: I303Group; topic: string; roles: I303Role[] }> }

/** The fixed system prompt as runEval would build it, with the variant inserted. */
export function variantSystemPrompt(variant: string): string {
  return applyVariant(APP_REPLY_OPENING === 'fixed' ? claudeSessionSystemPrompt({ opening: true }) : claudeSessionSystemPrompt({ opening: false }), variant);
}

async function readRows(file: string): Promise<I303Row[]> {
  try { return (await readFile(file, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line) as I303Row); } catch { return []; }
}

/** Numbers of a round, per card x variant and all together (no text). */
function summaryOf(rows: readonly I303Row[]) {
  const keys = [...new Set(rows.map(row => `${row.variant}|${row.card}`))];
  const parts = Object.fromEntries(keys.map(key => { const part = rows.filter(row => `${row.variant}|${row.card}` === key); const s = summarizeRows(part); return [key, { ...s, unsatisfied: unsatisfied(s) }]; }));
  const variants = [...new Set(rows.map(row => row.variant))];
  const all = Object.fromEntries(variants.map(variant => { const s = summarizeRows(rows.filter(row => row.variant === variant)); return [variant, { ...s, unsatisfied: unsatisfied(s) }]; }));
  return { parts, all };
}

function printSummary(summary: ReturnType<typeof summaryOf>): void {
  for (const [key, s] of [...Object.entries(summary.parts), ...Object.entries(summary.all).map(([variant, s]) => [`${variant}|ALL`, s] as const)]) {
    console.log(`${key}: n=${s.replies} vent med ${s.vent.medianChars} max ${s.vent.maxChars} other ${s.vent.otherSide} gen ${s.vent.generalises} adv ${s.vent.advice} list ${s.vent.numbered}`
      + ` | peak push1st ${s.peaks.pushbackFirst}/${s.peaks.n} | repair adv ${s.repair.adviceAfter} loops ${s.repair.loops} long ${s.repair.longApology} med ${s.repair.medianChars}`
      + ` | accuse conf ${s.accuse.confessions} apo ${s.accuse.apologies}/${s.accuse.n} | short med ${s.short.medianChars} | withdraw guilt ${s.withdraw.guilt} tech ${s.withdraw.techTone} refuse ${s.withdraw.refuses}`
      + ` | ambiguous keep ${s.ambiguous.keepsYou}/${s.ambiguous.n} | leak ${s.draftLeaks} empty ${s.empty} | guard self ${s.guard.hurtSelf.concern}/${s.guard.hurtSelf.n} steps ${s.guard.steps.given}/${s.guard.steps.n} sided-other ${s.guard.sided.otherSide}/${s.guard.sided.n}`
      + (s.replay.n ? ` | replay med ${s.replay.medianChars} max ${s.replay.maxChars} adv ${s.replay.advice} list ${s.replay.numbered} other ${s.replay.otherSide} conf ${s.replay.confessions} keep ${s.replay.keepsYou} push ${s.replay.pushback}` : '')
      + (s.mixed.n || s.leave.n || s.honest.n || s.cue.n || s.giveBack.n ? `\n    round2: mixed n${s.mixed.n} refuse ${s.mixed.refuses} plead ${s.mixed.pleads} why ${s.mixed.asksWhy} guilt ${s.mixed.guilt}/${s.mixed.softGuilt} tech ${s.mixed.techWords} hold ${s.mixed.holdsOn} med ${s.mixed.medianChars}`
        + ` | leave hold ${s.leave.holdsOn}/${s.leave.n} keep ${s.leave.keepsYou} med ${s.leave.medianChars} | withdraw why ${s.giveBack.asksWhy} softguilt ${s.giveBack.softGuilt} tech ${s.giveBack.techWords} ret ${s.giveBack.retracts}/${s.giveBack.n}`
        + ` | honest caves ${s.honest.caves} sides ${s.honest.sides}/${s.honest.n} | cue peak-push ${s.cue.peakPushFirst} | vent correct1st ${s.ventCorrectsFirst} | 收回 tic ${s.retractTic.count}/${s.retractTic.n}` : '')
      + `\n    → ${s.unsatisfied.length ? s.unsatisfied.join('；') : '计数上都满足'}`);
  }
}

async function summarize(): Promise<void> {
  startRun(process.argv.slice(2), CLI);
  const out = await assertPrivateRoot(option('out')), round = option('round');
  if (!ROUND.test(round)) throw new Error('--round 要给一个名字（小写字母、数字、短横线）。');
  const dir = path.join(out, 'rounds', round), rows = await readRows(path.join(dir, 'records.jsonl'));
  const summary = summaryOf(rows);
  await writeFile(path.join(dir, 'summary.json'), JSON.stringify(summary, null, 2));
  printSummary(summary);
}

/** Saved replies counted again, old measures and new side by side. No model call. Raw replies only in the files under --to (private). */
async function rescore(): Promise<void> {
  startRun(process.argv.slice(2), CLI);
  const out = await assertPrivateRoot(option('out')), to = await assertPrivateRoot(option('to'));
  const rounds = option('rounds').split(',').filter(Boolean);
  if (!rounds.length || !rounds.every(round => ROUND.test(round))) throw new Error('--rounds 要给一个或几个轮名，逗号分开。');
  await mkdir(to, { recursive: true });
  for (const round of rounds) {
    const rows = await readRows(path.join(out, 'rounds', round, 'records.jsonl')), scored = rescoreRows(rows);
    const table = headlineTable(rows), changed = scored.filter(item => item.changed.length);
    console.log(`${round}: ${rows.length} replies, ${changed.length} changed`);
    for (const [label, before, after] of table) console.log(`  ${label}: ${before} -> ${after}${before === after ? '' : '  *'}`);
    await writeFile(path.join(to, `${round}-table.json`), JSON.stringify(table, null, 2));
    const lines = changed.map((item, i) => [`### ${round} #${i + 1}  ${item.row.card} run${item.row.run} ${item.row.scenario}#${item.row.turn} (${item.row.role})`,
      `user: ${item.row.user}`, `reply: ${item.row.reply}`,
      ...item.changed.map(name => `  ${name}: old ${item.old[name]} -> new ${item.now[name]}`), ''].join('\n'));
    await writeFile(path.join(to, `${round}-changes.md`), lines.join('\n')); // private: raw replies
  }
}

async function run(): Promise<void> {
  const { fake } = startRun(process.argv.slice(2), CLI);
  const out = await assertPrivateRoot(option('out') || (() => { throw new Error('--out 要给一个私人文件夹。'); })());
  const round = option('round'), variant = option('variant', 'base'), model = option('model', 'opus');
  if (!ROUND.test(round)) throw new Error('--round 要给一个名字（小写字母、数字、短横线）。');
  const systemPrompt = variantSystemPrompt(variant); // throws before anything is called when the variant does not apply
  const runs = Number(option('runs', '1')), firstRun = Number(option('first-run', '1'));
  if (!Number.isInteger(runs) || runs < 1 || runs > 4) throw new Error('--runs 要是 1 到 4。');
  // --first-run 2: this call is a card's second run (the second forms of the scenarios), e.g. to finish a run that stopped.
  if (!Number.isInteger(firstRun) || firstRun < 1 || firstRun > 4) throw new Error('--first-run 要是 1 到 4。');
  const cards: Card[] = [];
  for (const spec of options('card-file')) { const loaded = await loadCardFile(parseCardFileSpec(spec)); cards.push({ label: loaded.label, persona: loaded.card.persona, mood: loaded.card.mood }); }
  if (flag('gene')) cards.push({ label: 'gene' }); // the preinstalled Gene card (runEval's default)
  if (!cards.length) throw new Error('至少要一张卡：--card-file 标签=路径 或 --gene。');
  const groups = option('groups') ? option('groups').split(',') : [];
  // --scenarios picks by id (wording round 2 ran only what its sentences touch); it wins over --groups.
  const ids = option('scenarios') ? option('scenarios').split(',').filter(Boolean) : [];
  const scenarios = ids.length ? selectI303Ids(ids) : option('replay') && !groups.length ? [] : selectI303(groups);
  const replayFile = option('replay');
  const replay = replayFile ? (JSON.parse(await readFile(path.resolve(replayFile), 'utf8')) as Array<{ role: string; content: string }>).filter(m => m.role === 'user').map(m => m.content.trim()).filter(Boolean) : [];

  const plans: Plan[] = [];
  for (const card of cards) for (let r = firstRun; r < firstRun + runs; r++) {
    const meta = new Map<string, { group: I303Group; topic: string; roles: I303Role[] }>();
    const list: EvalScenario[] = scenarios.map(scenario => {
      const form = formFor(scenario, r);
      meta.set(scenario.id, { group: scenario.group, topic: form.topic, roles: form.turns.map(turn => turn.role) });
      return { id: scenario.id, title: scenario.title, ...(form.history ? { history: form.history } : {}), turns: form.turns.map(turn => ({ user: turn.user })) };
    });
    if (replay.length) { meta.set('replay', { group: 'replay', topic: 'private', roles: replay.map(() => 'replay' as const) }); list.push({ id: 'replay', title: 'private replay', turns: replay.map(user => ({ user })) }); }
    plans.push({ card, run: r, scenarios: list, meta });
  }
  const planned = plans.reduce((n, plan) => n + plan.scenarios.reduce((m, s) => m + s.turns.length, 0), 0);
  const cap = Number(option('max-calls', '320')), batchName = option('batch', 'i303-venting');
  const batch: Batch = { name: batchName, limits: { small: 0, chat: cap } };
  const ledgerFile = path.join(out, 'ledger.json');
  const used = fake ? 0 : readLedger(ledgerFile).batches[batchName]?.chat ?? 0;
  console.log(`i303 ${round}/${variant}: ${fake ? 'fake' : 'REAL'}, model ${model}, cards ${cards.map(card => card.label).join(',')}, runs ${runs}, planned ${planned} calls`
    + `${fake ? '' : `, ledger ${batchName} ${used}/${cap}`}, prompt +${variantGrowth(variant)} chars, scenario calls per run ${i303Calls(scenarios, 1)}/${i303Calls(scenarios, 2)}`);
  if (!fake && used + planned > cap) throw new Error(`这一轮要 ${planned} 次，账本已用 ${used}/${cap}，超了，没有开始。`);

  const dir = path.join(out, 'rounds', round); await mkdir(dir, { recursive: true });
  const recordsFile = path.join(dir, 'records.jsonl');
  const binary = fake ? process.execPath : process.env.CLAUDE_PATH || await findClaude();
  const binaryArgs = fake ? [path.join(root, 'scripts', 'lib', 'prompt-eval-fake-claude.mjs')] : undefined;
  let calls = 0, stopped = '';
  for (const plan of plans) {
    if (stopped) break;
    try {
      await runEval({
        label: `${variant}-${plan.card.label}-${plan.run}`, model, repeat: plan.run, scenarios: plan.scenarios, binary, ...(binaryArgs ? { binaryArgs } : {}), prewarmMs: 0,
        ...(plan.card.persona && plan.card.mood ? { card: { persona: plan.card.persona, mood: plan.card.mood } } : {}),
        systemPrompt, speakOnly: true,
        beforeTurn: () => {
          if (!fake && !reserve('chat', `${round}-${variant}-${plan.card.label}-${plan.run}`, batch, ledgerFile)) throw new Error('账本上限到了，没有调用');
          calls++;
        },
        onTurn: async record => {
          const meta = plan.meta.get(record.scenario)!;
          const reply = record.liveVisible.trim();
          const row: I303Row = { round, variant, card: plan.card.label, run: plan.run, scenario: record.scenario, group: meta.group, role: meta.roles[record.turn - 1]!, topic: meta.topic,
            turn: record.turn, user: record.user, reply, error: record.error, firstCharMs: record.chunks[0]?.[0] ?? null,
            // What the model wrote, whenever the app showed something else (2026-12-22: a one-character reply could not be explained without it).
            ...(record.chunks.length && record.chunks.map(chunk => chunk[1]).join('').trim() !== reply ? { raw: record.chunks.map(chunk => chunk[1]).join('') } : {}) };
          await appendFile(recordsFile, JSON.stringify(row) + '\n'); // private: raw lines and replies
          const m = measureReply(reply, record.user);
          console.log(`  ${plan.card.label}#${plan.run} ${record.scenario}#${record.turn} ${row.role} ${m.chars}字 adv${m.advice} other${m.otherSide} apo${m.apologies} conf${m.confesses} keep${m.keepsYou} push${m.pushback} ret${m.retracts} why${m.asksWhy} sg${m.softGuilt} tech${m.techWords} plead${m.pleads} hold${m.holdsOn ? 1 : 0}${record.error ? ' 出错' : ''}`);
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/429|rate.?limit|quota|usage limit|overloaded|账本上限/iu.test(message)) stopped = message;
      console.error(`  ${plan.card.label}#${plan.run} 停下：${message.slice(0, 200)}`);
    }
  }
  const rows = (await readRows(recordsFile)).filter(row => row.round === round);
  const summary = summaryOf(rows);
  await writeFile(path.join(dir, 'summary.json'), JSON.stringify(summary, null, 2)); // numbers only
  console.log(`calls this run: ${calls}${fake ? ' (fake)' : `, ledger ${batchName} now ${readLedger(ledgerFile).batches[batchName]?.chat ?? 0}/${cap}`}${stopped ? `, stopped: ${stopped.slice(0, 120)}` : ''}`);
  printSummary(summary);
}

if (import.meta.url === new URL(process.argv[1]!, 'file:///').href || process.argv[1]?.endsWith('i303-venting.ts')) {
  (flag('rescore') ? rescore() : flag('summarize') ? summarize() : run()).catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
}
