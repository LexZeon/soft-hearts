#!/usr/bin/env node
// I-246 step 4 (the plan's step 4): is an edition branch thin? It lists the shared files an edition branch changed outside what an
// edition may change (scripts/dev/edition-thin.json `allowed`: its edition file, its own blocks, its own tests, the goldens that hold
// names, the documents). That number may only go down: the baseline per edition id is in the same file. The Claude edition is the
// shared code itself (main and its working branches), so it always reports 0.
//
//   node scripts/dev/edition-thin.mjs                     the count and the files, against `main` (an edition branch); 0 on the Claude edition
//   node scripts/dev/edition-thin.mjs --base <ref>        against another ref
//   node scripts/dev/edition-thin.mjs --check             fail when the count is above this edition's baseline
//   node scripts/dev/edition-thin.mjs --repin <id> --reason "why"   set an edition's baseline to its count now (deliberate; an
//                                                         edition's goes to scripts/editions/<id>/edition-thin-baseline.json, its own folder)
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const THIN_FILE = 'scripts/dev/edition-thin.json';
export const MAIN_EDITION = 'claude';

/** A pattern ('*' one path part, '**' any number of parts) as a regular expression over a repository path. */
export function patternRegex(pattern) {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') { out += '.*'; i++; if (pattern[i + 1] === '/') i++; }
    else if (c === '*') out += '[^/]*';
    else out += /[.+?^${}()|[\]\\]/.test(c) ? `\\${c}` : c;
  }
  return new RegExp(`^${out}$`);
}

/** The allowed patterns for one edition: {edition} its id, {agent} each of its agents (one pattern per agent). */
export function allowedFor(patterns, edition) {
  const agents = Object.keys(edition.agents ?? {});
  return patterns.flatMap(pattern => {
    const named = pattern.replaceAll('{edition}', edition.id);
    return named.includes('{agent}') ? agents.map(agent => named.replaceAll('{agent}', agent)) : [named];
  }).map(patternRegex);
}

/**
 * The shared files changed outside what the edition may change (sorted). The Claude edition is the shared code: nothing it changes
 * is outside, so its list is always empty.
 */
export function outsideFiles(changed, patterns, edition) {
  if (edition.id === MAIN_EDITION) return [];
  const allowed = allowedFor(patterns, edition);
  // The Claude Code block is shared code: an edition that edits it is changing the main edition's implementation.
  return [...new Set(changed)].filter(file => !allowed.some(re => re.test(file)) || file.startsWith('electron/brain/chat-slot/claude-code/')).sort();
}

/**
 * Where an edition's baseline lives (I-246 fifth shared batch): in its own folder, so repinning it changes no shared file (the edition
 * branch used to count this very file among its shared changes). The Claude edition's stays in THIN_FILE (always 0).
 */
export function baselineFile(id) {
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(id)) throw new Error('not an edition id: ' + String(id).slice(0, 40));
  return id === MAIN_EDITION ? THIN_FILE : `scripts/editions/${id}/edition-thin-baseline.json`;
}

/** An edition's baseline: its own file when it has one, else the entry in THIN_FILE (an edition branch from before the fifth batch). */
export function baselineOf(config, id, read = file => (fs.existsSync(path.join(ROOT, file)) ? JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')) : null)) {
  const file = baselineFile(id);
  if (file !== THIN_FILE) { const own = read(file); if (own && typeof own.count === 'number') return own; }
  return config.baseline?.[id];
}

/** The verdict: the count, the baseline, whether it grew (pure). */
export function thinVerdict(outside, baseline) {
  const was = typeof baseline?.count === 'number' ? baseline.count : 0;
  return { count: outside.length, baseline: was, grew: outside.length > was };
}

function git(args) {
  const run = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`git ${args.join(' ')}：${(run.stderr || '').trim()}`);
  return run.stdout;
}

async function main(argv) {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, THIN_FILE), 'utf8'));
  const { EDITION } = await import(pathToFileURL(path.join(ROOT, 'shared/foundation/edition.mjs')).href);
  const baseAt = argv.indexOf('--base');
  const base = baseAt >= 0 ? argv[baseAt + 1] : 'main';
  let changed = [];
  if (EDITION.id !== MAIN_EDITION) {
    const from = git(['merge-base', base, 'HEAD']).trim();
    changed = git(['diff', '--name-only', `${from}...HEAD`]).split(/\r?\n/).filter(Boolean);
  }
  const outside = outsideFiles(changed, config.allowed, EDITION);
  const repinAt = argv.indexOf('--repin');
  if (repinAt >= 0) {
    const id = argv[repinAt + 1], reasonAt = argv.indexOf('--reason');
    if (!id || reasonAt < 0 || !argv[reasonAt + 1]) { console.error('--repin <版本 id> --reason "为什么"'); return 1; }
    if (id !== EDITION.id) { console.error(`这个分支的版本是 ${EDITION.id}，不是 ${id}。`); return 1; }
    const file = baselineFile(id), entry = { count: outside.length, reason: argv[reasonAt + 1] };
    if (file === THIN_FILE) { config.baseline[id] = entry; fs.writeFileSync(path.join(ROOT, THIN_FILE), JSON.stringify(config, null, 1) + '\n'); }
    else { fs.mkdirSync(path.dirname(path.join(ROOT, file)), { recursive: true }); fs.writeFileSync(path.join(ROOT, file), JSON.stringify(entry, null, 1) + '\n'); }
    console.log(`${id} 的基线改成 ${outside.length}。`);
    return 0;
  }
  const verdict = thinVerdict(outside, baselineOf(config, EDITION.id));
  console.log(EDITION.id === MAIN_EDITION ? '这是 Claude 版（共用代码本身）：允许范围外改动的共用文件 0 个。'
    : `版本 ${EDITION.id}（对照 ${base}）：允许范围外改了 ${verdict.count} 个共用文件，基线 ${verdict.baseline}。`);
  for (const file of outside) console.log(`  ${file}`);
  if (argv.includes('--check') && verdict.grew) { console.error(`比基线多了 ${verdict.count - verdict.baseline} 个：先收进这一版自己的文件夹，或在主线开口子。`); return 1; }
  return 0;
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) main(process.argv.slice(2)).then(code => process.exit(code));
