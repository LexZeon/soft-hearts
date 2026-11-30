#!/usr/bin/env node
// I-246 step 4 (the plan's step 4): every golden of the repository re-recorded by one command. An edition branch changes the names
// the app says (shared/foundation/edition.json), so the goldens that hold those names have to be recorded again there; the others
// only change when the code they picture changes. This script lists them, says which hold edition names, and re-records them.
//
//   node scripts/dev/rerecord-goldens.mjs                 list every golden, what writes it, whether it holds edition names
//   node scripts/dev/rerecord-goldens.mjs --go            re-record the goldens that hold edition names (what an edition branch needs)
//   node scripts/dev/rerecord-goldens.mjs --go --all      re-record every golden
//   node scripts/dev/rerecord-goldens.mjs --go --only edition-words,app-tools
//
// Re-record only for an intended change, then read each diff (`git diff --stat` and the files) and say why in the commit. On the
// Claude edition (main) the names never change: re-recording `edition-words` there is not allowed (docs/claude/
// 2026-11-27-i246-step1-edition-file.md: it pins every sentence the Claude edition shows); the script refuses it unless --main-too.
// Runs one recorder at a time in this process's own priority; the heavy ones go through scripts/dev/heavy.mjs.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TSX = 'node_modules/tsx/dist/cli.mjs';

/**
 * Every golden: id, the file it writes, the command (node arguments, from the repository root), whether it holds edition names
 * (product name, folders, the agent's names), whether it is heavy (through heavy.mjs), and what test compares it.
 */
export const GOLDENS = Object.freeze([
  { id: 'edition-words', file: 'tests/fixtures/edition-words-golden.json', args: [TSX, 'tests/helpers/edition-words.ts', '--write'], names: true, heavy: true, test: 'tests/edition-words.test.ts' },
  { id: 'app-tools', file: 'tests/fixtures/app-tools-golden.json', args: [TSX, 'scripts/dev/app-tools-golden.ts', '--write'], names: true, heavy: false, test: 'tests/app-tools-golden.test.ts' },
  { id: 'claude-names', file: 'scripts/dev/claude-names-allowlist.json', args: ['scripts/dev/claude-names-scan.mjs', '--write'], names: true, heavy: false, test: 'tests/claude-names.test.mjs' },
  { id: 'wiring', file: 'tests/fixtures/wiring-golden.json', args: ['scripts/dev/wiring-golden.mjs', '--write'], names: false, heavy: false, test: 'tests/wiring-golden.test.mjs' },
  { id: 'renderer', file: 'tests/fixtures/renderer-golden.json', args: ['scripts/dev/renderer-golden.mjs', '--write'], names: false, heavy: false, test: 'tests/renderer-golden.test.mjs' },
  { id: 'contracts-surface', file: 'tests/fixtures/contracts-surface.json', args: ['scripts/dev/contracts-surface.mjs', '--write'], names: false, heavy: false, test: 'tests/contracts-surface.test.mjs' },
  { id: 'journal-surface', file: 'tests/fixtures/journal-surface.json', args: ['scripts/dev/journal-surface.mjs', '--write'], names: false, heavy: false, test: 'tests/journal-surface.test.mjs' },
  { id: 'journal-behaviour', file: 'tests/fixtures/journal-behaviour.json', args: [TSX, 'scripts/dev/journal-behaviour.ts', '--write'], names: false, heavy: true, test: 'tests/journal-behaviour.test.ts' },
  { id: 'test-parts', file: 'scripts/dev/test-parts.json', args: ['scripts/dev/test-parts.mjs', '--write'], names: false, heavy: false, test: 'tests/test-parts.test.mjs' },
]);

/** Which goldens a run re-records (pure: tests/rerecord-goldens.test.ts). Throws on an unknown id or on edition-words for main. */
export function pickGoldens({ all = false, only = null, editionId = 'claude', mainToo = false } = {}) {
  let picked = only ? only.map(id => { const found = GOLDENS.find(golden => golden.id === id); if (!found) throw new Error(`没有这份金样：${id}`); return found; })
    : all ? [...GOLDENS] : GOLDENS.filter(golden => golden.names);
  if (editionId === 'claude' && !mainToo && picked.some(golden => golden.id === 'edition-words')) {
    if (only) throw new Error('这是 Claude 版（主线）：edition-words 钉着它显示的每一句话，不许重录（真要重录加 --main-too，并在提交里写原因）。');
    picked = picked.filter(golden => golden.id !== 'edition-words');
  }
  return picked;
}

function main(argv) {
  const go = argv.includes('--go'), all = argv.includes('--all'), mainToo = argv.includes('--main-too');
  const onlyAt = argv.indexOf('--only');
  const only = onlyAt >= 0 ? String(argv[onlyAt + 1] ?? '').split(',').filter(Boolean) : null;
  const editionId = JSON.parse(spawnSync(process.execPath, ['-e', "import('./shared/foundation/edition.mjs').then(m => process.stdout.write(JSON.stringify(m.EDITION.id)))"], { cwd: ROOT, encoding: 'utf8' }).stdout || '"claude"');
  if (!go) {
    console.log(`金样一览（这一版：${editionId}）。--go 重录带版本名字的那几份，--go --all 全部重录。`);
    for (const golden of GOLDENS) console.log(`  ${golden.names ? '名字' : '    '}  ${golden.id.padEnd(18)} ${golden.file}  ←  node ${golden.args.join(' ')}  （对照：${golden.test}）`);
    return 0;
  }
  const picked = pickGoldens({ all, only, editionId, mainToo });
  for (const golden of picked) {
    const command = golden.heavy ? ['scripts/dev/heavy.mjs', '--label', `golden-${golden.id}`, '--', process.execPath, ...golden.args] : golden.args;
    console.log(`重录 ${golden.id}：node ${command.join(' ')}`);
    const run = spawnSync(process.execPath, command, { cwd: ROOT, stdio: 'inherit' });
    if (run.status !== 0) { console.error(`${golden.id} 没录成（退出码 ${run.status}）。`); return 1; }
  }
  console.log(`录完 ${picked.length} 份。逐份看 diff：git diff --stat -- ${picked.map(golden => golden.file).join(' ')}`);
  return 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) process.exit(main(process.argv.slice(2)));
