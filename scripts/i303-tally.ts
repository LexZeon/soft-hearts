// Counts a saved I-303 round (scripts/i303-venting.ts --out): numbers only on the console, no reply text, no model call.
//   node node_modules/tsx/dist/cli.mjs scripts/i303-tally.ts <private>/rounds/<round>/records.jsonl... [--start 开头]... [--has 片段]...
import { readFileSync } from 'node:fs';
import { tallyRows } from './lib/i303-tally';

const args = process.argv.slice(2);
const starts: string[] = [], has: string[] = [], files: string[] = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--start') starts.push(args[++i]!);
  else if (args[i] === '--has') has.push(args[++i]!);
  else files.push(args[i]!);
}
for (const file of files) {
  const rows = readFileSync(file, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as { scenario: string; reply: string; raw?: string });
  console.log(rows[0]?.scenario ?? '(空)', JSON.stringify(tallyRows(rows, { starts, has })));
}
