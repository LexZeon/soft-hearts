// I-287 step 1d: puts scenario days through the app's own logic (the real her-day host, the real inner-loop source and call, a fake clock, a temporary folder
// that is deleted afterwards), writes what the app kept as result files and hands them to judge.ts. How it works: scripts/her-day/README.md, lib/run-day.ts.
//
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/run-day.ts --scenario s07-closed-overnight[,s06-three-days-closed] --dry [--judge]
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/run-day.ts --series exam-week --batch 名 --small-limit 30 --chat-limit 0 [--label 名] [--returns-only] [--max-calls 20] [--judge [--model]]
// --dry: the answers come from a fixture (lib/fixture-answers.ts), nothing is asked of a model (the prompts are the real ones and are written down).
// A real run needs a batch (lib/batch.ts); every real call is counted first in .local/her-day/ledger.json; a 429, a quota or a login failure stops the run, no retry.
// --world file.json: the hand-written world page of the card (default scripts/her-day/fixtures/world-<card>.json; a card from a file needs --world).
// --judge: then runs judge.ts on the result files (--model asks the chat model once as well, with the same batch: give --chat-limit for it).
// Results: .local/her-day/<batch|dry>/<label>/<scenario>.result.json, calls.json (every prompt, answer, decision, tokens, time, what the filter threw away), summary.json.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { decideWithClaude } from '../../electron/initiative/inner-loop/model';
import { parseBatch } from './lib/batch';
import { cardFor } from './lib/cards';
import { fixtureAnswer } from './lib/fixture-answers';
import { isFatalCallError, reserve, type Batch } from './lib/ledger';
import { loadScenarios, SCENARIO_DIR } from './lib/load';
import { RunStop, runDays } from './lib/run-day';

const args = process.argv.slice(2);
const value = (flag: string) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const has = (flag: string) => args.includes(flag);
const dry = has('--dry');

const { scenarios: all, errors } = loadScenarios(value('--scenarios') ?? SCENARIO_DIR);
if (errors.length) { console.error(`剧本日本身有问题：\n- ${errors.join('\n- ')}`); process.exit(1); }
const names = (value('--scenario') ?? '').split(',').filter(Boolean);
const series = value('--series');
const picked = series ? all.filter(s => s.series?.id === series).sort((a, b) => a.series!.day - b.series!.day) : names.map(name => all.find(s => s.id === name));
if (!picked.length || picked.some(s => !s)) { console.error('要 --scenario 剧本编号（逗号隔开）或 --series 一组连着的剧本；编号对不上。'); process.exit(2); }
const scenarios = picked as NonNullable<typeof picked[number]>[];
const cardKeys = new Set(scenarios.map(s => JSON.stringify(s.card)));
if (cardKeys.size !== 1) { console.error('一次只能放同一张卡的剧本日（不同卡分开跑）。'); process.exit(2); }

const batchArg = dry ? null : parseBatch(args);
if (batchArg && 'error' in batchArg) { console.error(batchArg.error); process.exit(2); }
const batch: Batch | null = batchArg && 'batch' in batchArg ? batchArg.batch : null;

const card = await cardFor(scenarios[0].card);
const worldFile = value('--world') ?? ('preset' in scenarios[0].card ? path.join(import.meta.dirname, 'fixtures', `world-${scenarios[0].card.preset}-${scenarios[0].card.language}.json`) : '');
if (!worldFile || !existsSync(worldFile)) { console.error(`没有这张卡的世界页文件（${worldFile || '没给'}）：用 --world 给一个手写的。`); process.exit(2); }
const world = JSON.parse(readFileSync(worldFile, 'utf8'));
const label = value('--label') ?? (dry ? 'dry' : batch?.name ?? 'dry');
const outDir = path.resolve(import.meta.dirname, '..', '..', '.local', 'her-day', dry ? 'dry' : (batch?.name ?? 'dry'), label);
mkdirSync(outDir, { recursive: true });

let salt = 0;
const output = await runDays({
  progress: line => console.error(line), scenarios, card, world, returnsOnly: has('--returns-only'), maxCalls: value('--max-calls') ? Number(value('--max-calls')) : undefined,
  answer: async (prompt, call) => {
    if (dry || !batch) return fixtureAnswer(prompt, call.language, salt++);
    if (!reserve('small', `run-day-${call.tag}`, batch)) throw new RunStop('批次的小模型调用次数用完了，停下。');
    try { return await decideWithClaude(prompt, call.signal); }
    catch (error) { if (isFatalCallError(error)) throw new RunStop(`额度、限流或登录出了问题，停下，不重试：${String((error as Error).message).slice(0, 160)}`); throw error; }
  },
});

const files: string[] = [];
for (const result of output.results) { const file = path.join(outDir, `${result.scenario}.result.json`); writeFileSync(file, JSON.stringify(result, null, 1)); files.push(file); }
writeFileSync(path.join(outDir, 'calls.json'), JSON.stringify(output.calls, null, 1));
const summary = { scenarios: scenarios.map(s => s.id), card: card.id, calls: output.calls.length, kept: output.kept, dropped: output.dropped, stopped: output.stopped, entriesByScenario: Object.fromEntries(output.results.map(r => [r.scenario, r.entries.length])) };
writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 1));
console.log(`${dry ? '（干跑）' : ''}${scenarios.map(s => s.id).join('、')}：调用 ${output.calls.length} 次，存下 ${output.kept} 条，筛掉 ${JSON.stringify(output.dropped)}${output.stopped ? `；停下：${output.stopped}` : ''}`);
for (const result of output.results) for (const e of result.entries) console.log(`  ${result.scenario} ${e.at} ${e.blockKey || '-'} [${e.source}] ${e.text}`);
for (const call of output.calls) console.log(`  调用 ${call.scenario} ${call.at} ${call.kind}：决定 ${call.decision}/${call.result}，存 ${call.kept}，筛 ${JSON.stringify(call.dropped)}${call.usage ? `，in ${call.usage.inputTokens} out ${call.usage.outputTokens} ${call.ms}ms` : ''}${call.error ? ` ${call.error}` : ''}`);
console.log(`结果在 ${outDir}`);

if (has('--judge')) {
  const judgeArgs = ['node_modules/tsx/dist/cli.mjs', 'scripts/her-day/judge.ts', ...files.flatMap(file => ['--result', file])];
  if (has('--model') && batch) judgeArgs.push('--model', '--batch', batch.name, '--small-limit', String(batch.limits.small), '--chat-limit', String(batch.limits.chat));
  const done = spawnSync(process.execPath, judgeArgs, { cwd: path.resolve(import.meta.dirname, '..', '..'), stdio: 'inherit' });
  process.exitCode = done.status ?? 1;
}
