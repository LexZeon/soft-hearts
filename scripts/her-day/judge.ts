// I-287 step 0: the judge. Reads "result of one day" files (scripts/her-day/README.md) and prints the score table's rows.
//
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/judge.ts --result a.json [--result b.json ...]   rules only
//   ... --model --batch 名 --small-limit 0 --chat-limit 2   also ask the chat model once for the group (uses the user's quota; counted in the ledger under the batch)
//   ... --baseline-like 3.8          the 像她 score to stay at or above
//   ... --compare --result gene.json --result one.json --result mumi.json   the same scenario written by several cards (角色之间不一样)
//   ... --compare --blind --batch ...   plus one model call for blind recognition
//   ... --json                       the report as JSON
//   ... --card-file label=path       a card from a file, for a scenario that names {"fromFile": "label"}
// A result file's `scenario` must be an id in scripts/her-day/scenarios (or --scenarios <folder>).
// A real model call needs a batch (--batch, --small-limit, --chat-limit; lib/batch.ts): without one nothing is called.
import { readFileSync } from 'node:fs';
import { loadScenarios, scenarioById, SCENARIO_DIR } from './lib/load';
import { readResult } from './lib/result';
import { buildDistinctRow, buildReport, formatReport, type Day } from './lib/report';
import { buildBlindPrompt, BLIND_SYSTEM_PROMPT, judgeWithModel, parseBlind } from './lib/judge-model';
import { cardByLabel, resolveDayCards } from './lib/cards';
import { isFatalCallError, type Batch } from './lib/ledger';
import { parseBatch } from './lib/batch';
import { callModel } from './lib/call';
import type { ScenarioScript } from './lib/scenario';

const args = process.argv.slice(2);
const values = (flag: string) => args.flatMap((arg, i) => arg === flag && args[i + 1] ? [args[i + 1]] : []);
const has = (flag: string) => args.includes(flag);
const CHAT_MODEL = values('--chat-model')[0] ?? 'opus';

function readDays(files: readonly string[], scenarios: readonly ScenarioScript[]): Day[] {
  return files.map(file => {
    const { result, error, droppedBy } = readResult(JSON.parse(readFileSync(file, 'utf8')));
    if (!result) throw new Error(`${file}：${error}`);
    const scenario = scenarioById(scenarios, result.scenario);
    if (!scenario) throw new Error(`${file}：没有叫 ${result.scenario} 的剧本日。`);
    return { scenario, result, dropped: droppedBy };
  });
}

const { scenarios, errors } = loadScenarios(values('--scenarios')[0] ?? SCENARIO_DIR);
if (errors.length) { console.error(`剧本日本身有问题：\n- ${errors.join('\n- ')}`); process.exit(1); }
const files = values('--result');
if (!files.length) { console.error('要至少一个 --result 文件。'); process.exit(2); }
const asJson = has('--json');
const wantsModel = has('--model') || (has('--compare') && has('--blind'));
const parsedBatch = wantsModel ? parseBatch(args) : null;
if (parsedBatch && 'error' in parsedBatch) { console.error(parsedBatch.error); process.exit(2); }
const batch: Batch | null = parsedBatch ? parsedBatch.batch : null;

try {
  const days = readDays(files, scenarios);
  const cardFiles = Object.fromEntries(values('--card-file').map(spec => { const i = spec.indexOf('='); return [spec.slice(0, i), spec.slice(i + 1)]; }));
  if (has('--compare')) {
    if (new Set(days.map(d => d.scenario.id)).size !== 1) throw new Error('--compare 要的是同一个剧本日、不同卡写的几份结果。');
    const byCard: Record<string, string[]> = {};
    for (const { result } of days) byCard[result.card] = [...result.entries.map(e => e.text), ...result.chat.map(c => c.text)];
    let blind: { correct: number; total: number } | undefined;
    if (has('--blind')) {
      const ids = Object.keys(byCard), letters = ids.map((_, i) => String.fromCharCode(65 + i));
      const order = [...ids].sort((a, b) => (a < b ? 1 : -1)); // a fixed shuffle: reverse alphabetical, so a letter never follows the card id order
      const cards = await Promise.all(ids.map(async id => ({ id, persona: (await cardByLabel(id, cardFiles)).persona })));
      const answer = await callModel({ batch: batch!, kind: 'chat', label: 'blind', model: CHAT_MODEL, system: BLIND_SYSTEM_PROMPT, prompt: buildBlindPrompt(cards, order.map((id, i) => ({ letter: letters[i], lines: byCard[id] }))) });
      const map = parseBlind(answer.text, letters, ids);
      blind = { correct: map ? order.filter((id, i) => map[letters[i]] === id).length : 0, total: ids.length };
    }
    const row = buildDistinctRow(byCard, blind);
    console.log(asJson ? JSON.stringify(row, null, 2) : `${row.label}：${row.shown}（过关线：${row.line}；${row.pass === null ? '没判' : row.pass ? '过' : '不过'}）`);
  } else {
    let judgement = null;
    // The card behind each result is found by the result's own label, with or without a model: the mechanical row needs its language.
    const resolved = await resolveDayCards(days, cardFiles);
    if (has('--model')) {
      const personaByCard = Object.fromEntries(Object.entries(resolved.byLabel).map(([label, card]) => [label, { name: card.name, persona: card.persona }]));
      const outcome = await judgeWithModel(async request => (await callModel({ batch: batch!, kind: 'chat', label: 'judge', model: CHAT_MODEL, system: request.system, prompt: request.prompt })).text, { personaByCard, days });
      judgement = outcome.judgement;
      if (!judgement) console.error('模型的评分不是要求的 JSON，这一组按没问模型算（不重试）。');
      else if (outcome.unjudged.length) console.error(`模型漏评了 ${outcome.unjudged.length} 条：${outcome.unjudged.join('、')}`);
    }
    const baselineLike = values('--baseline-like')[0] ? Number(values('--baseline-like')[0]) : undefined;
    const report = buildReport(resolved.days, judgement, { ...(baselineLike !== undefined ? { baselineLike } : {}), modelAsked: has('--model') });
    console.log(asJson ? JSON.stringify(report, null, 2) : formatReport(report));
    process.exitCode = report.rows.some(row => row.pass === false) ? 1 : 0;
  }
} catch (error) {
  console.error(isFatalCallError(error) ? `额度或登录出了问题，已停止，没有重试：${String((error as Error).message).slice(0, 200)}` : String((error as Error).message));
  process.exit(2);
}
