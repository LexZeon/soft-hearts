// I-287 step 1d: a table out of the results of inner-loop-real.ts (one folder per label under .local/her-day/<batch>/): per case, how many of the calls with her day on
// wrote something in "away" (and how many entries the app kept), what the app's filter threw away, how long the call took and how many input tokens it had, and the rule half
// of the judge's "和现实分开" row. `--off <folder>` adds the control (the same case with the switch off) for the extra input tokens and time.
//
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/summarize-runs.ts .local/her-day/i287-1d-a/before [--off .local/her-day/i287-1d-a/before-off] [--texts]
// "没人看见式" counts entries that carry the user's side of the story as her own situation ("没人发现", "nobody saw"); "原因回声" counts entries that repeat the reason ("软件关着", "her window was hidden"). Rough word counts, only for
// this comparison (nothing in the app does this); `--texts` prints every entry so it can be read.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { realityFindings } from './lib/rules';

const args = process.argv.slice(2);
const dir = args.find(arg => !arg.startsWith('--') && args[args.indexOf(arg) - 1] !== '--off');
const offDir = args[args.indexOf('--off') + 1];
if (!dir) { console.error('用法：summarize-runs.ts <结果文件夹> [--off <对照文件夹>] [--texts]'); process.exit(2); }

interface Row { case: string; switch: string; promptChars: number; answer: string; usage: { inputTokens: number | null; outputTokens: number | null } | null; ms: number | null; kept: { id: string; source: string; text: string }[]; dropped: Record<string, number>; error: string | null }
const read = (folder: string): Row[] => readdirSync(folder).filter(file => file.endsWith('.json')).sort().map(file => JSON.parse(readFileSync(path.join(folder, file), 'utf8')) as Row);
const NOBODY = /没人(?:看见|看到|发现|在看|理)|没被(?:人)?(?:看见|发现)|没让人看见|不被看见|nobody (?:saw|was watching|could see|noticed)|no ?one (?:saw|was watching|could see|noticed)|unseen|out of sight/iu;
const ECHO = /软件关|关着|关机|窗口在用户屏幕上被|桌宠窗口被|屏幕锁|电脑在睡眠|app (?:was )?closed|window was hidden|screen was locked|computer was asleep|hid (?:from|in your)|hidden (?:on|from|in) your/iu;
const mean = (values: number[]) => (values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null);

const rows = read(dir);
const off = offDir ? read(offDir) : [];
const cases = [...new Set(rows.map(row => row.case))];
console.log(['case', '次数', '写了', '条目', '给了away', '筛掉', '现实', '没人看见式', '原因回声', '输入词元', '多出', '耗时ms', '多出ms'].join('\t'));
for (const name of cases) {
  const mine = rows.filter(row => row.case === name);
  const control = off.filter(row => row.case === name);
  const entries = mine.flatMap(row => row.kept.filter(e => e.source === 'return' || e.source === 'inner-loop'));
  const wrote = mine.filter(row => row.kept.length > 0).length;
  const hasAway = mine.filter(row => /"away"\s*:\s*\[/u.test(row.answer)).length;
  const dropped: Record<string, number> = {};
  for (const row of mine) for (const [reason, count] of Object.entries(row.dropped)) dropped[reason] = (dropped[reason] ?? 0) + count;
  const reality = realityFindings(entries.map(e => ({ id: e.id, text: e.text }))).length;
  const nobody = entries.filter(e => NOBODY.test(e.text)).length, echo = entries.filter(e => ECHO.test(e.text)).length;
  const tokens = mean(mine.flatMap(row => (row.usage?.inputTokens != null ? [row.usage.inputTokens] : []))), ms = mean(mine.flatMap(row => (row.ms != null ? [row.ms] : [])));
  const offTokens = mean(control.flatMap(row => (row.usage?.inputTokens != null ? [row.usage.inputTokens] : []))), offMs = mean(control.flatMap(row => (row.ms != null ? [row.ms] : [])));
  console.log([name, mine.length, `${wrote}/${mine.length}`, entries.length, `${hasAway}/${mine.length}`, JSON.stringify(dropped), reality, nobody, echo, tokens ?? '-', tokens != null && offTokens != null ? `+${tokens - offTokens}` : '-', ms ?? '-', ms != null && offMs != null ? `+${ms - offMs}` : '-'].join('\t'));
  if (args.includes('--texts')) for (const row of mine) for (const e of row.kept) console.log(`    [${e.source}] ${e.text}`);
}
