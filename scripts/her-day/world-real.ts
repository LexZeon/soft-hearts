// I-287 step 1f: does the real chat model write 「她的世界」 and the list of what the card says she does not say? For each card the app's own prompt (worldPrompt) goes through the
// same small-call socket the diary uses (callModel: the user's own Claude Code, tool-less, an empty temporary folder), the answer is read by the app's own reader (readWorldAnswer),
// and what was kept and dropped is written down. Nothing of an app profile is read or written; only the preinstalled cards (and card files given with --card-file) are used.
// Every real call is counted first in .local/her-day/ledger.json under the batch named on the command line (lib/batch.ts); a 429, a quota or a login failure stops the run.
//
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/world-real.ts --dry                                  the prompts, no calls
//   node node_modules/tsx/dist/cli.mjs scripts/her-day/world-real.ts --batch i287-1f --small-limit 0 --chat-limit 8 [--cards gene-zh,one-en] [--model opus] [--card-file label=path,...]
// Results: .local/her-day/i287-1f/<label>.json (the answer, what was read, the numbers) and a table on the screen.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { HER_DAY_KNOBS } from '../../shared/behaviors/her-day/knobs';
import { worldPrompt } from '../../shared/memory/her-day/prompts';
import { readWorldAnswer } from '../../shared/memory/her-day/world';
import { parseBatch } from './lib/batch';
import { callModel } from './lib/call';
import { cardFor, presetCard, type DayCard } from './lib/cards';
import { isFatalCallError } from './lib/ledger';

const args = process.argv.slice(2);
const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dry = args.includes('--dry');
const model = flag('--model') ?? 'opus';
const files: Record<string, string> = {};
for (const pair of (flag('--card-file') ?? '').split(',').filter(Boolean)) { const at = pair.indexOf('='); files[pair.slice(0, at)] = pair.slice(at + 1); }
const labels = (flag('--cards') ?? 'gene-zh,gene-en,one-zh,one-en,mumi-zh,mumi-en').split(',').filter(Boolean);
const batchArg = dry ? null : parseBatch(args);
if (batchArg && 'error' in batchArg) { console.error(batchArg.error); process.exit(2); }
const batch = batchArg && 'batch' in batchArg ? batchArg.batch : null;
const OUT = path.resolve(import.meta.dirname, '..', '..', '.local', 'her-day', 'i287-1f');

async function cardOf(label: string): Promise<DayCard> {
  const preset = /^(gene|one|mumi)-(zh|en)$/u.exec(label);
  return preset ? presetCard(preset[1] as 'gene' | 'one' | 'mumi', preset[2] as 'zh' | 'en') : cardFor({ fromFile: label }, files);
}

mkdirSync(OUT, { recursive: true });
const rows: string[] = [];
for (const label of labels) {
  const card = await cardOf(label);
  const prompt = worldPrompt({ language: card.language === 'en' ? 'en' : 'zh-CN', cardText: card.persona }, HER_DAY_KNOBS);
  if (dry || !batch) { console.log(`--- ${label} (${prompt.length} chars)\n${prompt}\n`); continue; }
  try {
    const result = await callModel({ batch, kind: 'chat', label: `world-${label}`, model, prompt });
    const read = readWorldAnswer(result.text, '2026-12-10', HER_DAY_KNOBS);
    const summary = { label, model, ms: result.ms, usage: result.usage, why: read.why ?? null, dropped: read.dropped, banned: read.banned, bannedDropped: read.bannedDropped,
      counts: read.page ? Object.fromEntries(['home', 'place', 'being', 'habit', 'like'].map(kind => [kind, read.page!.items.filter(i => i.kind === kind).length])) : null };
    writeFileSync(path.join(OUT, `${label}.json`), JSON.stringify({ ...summary, answer: result.text, page: read.page }, null, 1));
    rows.push(`${label}\t${summary.why ?? 'ok'}\t${JSON.stringify(summary.counts)}\tdropped ${read.dropped}\tbanned ${read.banned} (dropped ${read.bannedDropped})\t${result.ms}ms\tin ${result.usage?.inputTokens ?? '?'} out ${result.usage?.outputTokens ?? '?'} $${result.usage?.costUsd ?? '?'}`);
  } catch (error) {
    rows.push(`${label}\tERROR\t${(error as Error).message}`);
    if (isFatalCallError(error)) { console.error('stopped: a quota, login or rate-limit failure is never retried'); break; }
  }
}
console.log(rows.join('\n'));
