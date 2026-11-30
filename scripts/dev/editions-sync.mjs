#!/usr/bin/env node
// At a big update (the second version number changes, e.g. 0.3.0, 0.4.0, as it goes into the stable version; privacy and security
// fixes any time; 0.2.x quick fixes not) carry the main line into every edition branch in scripts/dev/editions.json:
//
//   node scripts/dev/editions-sync.mjs              say what it would do; changes nothing
//   node scripts/dev/editions-sync.mjs --go         do it
//   node scripts/dev/editions-sync.mjs --go --candidate   and build a candidate from each merge commit
//   node scripts/dev/editions-sync.mjs --only gem,deep    just these editions
//
// Per edition, one after the other: find (or make) its work folder, `merge --no-ff --no-commit main`, run the checks and the full
// suite, commit only when everything passed; otherwise `merge --abort` and the branch is as it was. Never pushes. The report goes to
// the screen and to .local/editions-sync/<time>.md. See docs/claude/2026-11-28-editions-sync.md.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSuiteOutput, renderReport, syncEditions } from './editions-sync-core.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NODE = process.execPath;
const realGit = (cwd, args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? (r.error?.message ?? '') };
};

/** The merge commit carries the same co-author lines as main's newest commit (none written here: the model changes, and the
 *  public export keeps this file). */
function signatureOf(main) {
  const r = realGit(REPO, ['log', '-1', '--format=%(trailers:key=Co-Authored-By)', main]);
  return r.status === 0 ? r.stdout.trim() : '';
}

const run = (cwd, args, extra = {}) => {
  const r = spawnSync(NODE, args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...extra });
  return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};

/** The quick checks; each is [name, node arguments]. The same list the overhaul plan names. */
const CHECKS = [
  ['typecheck', ['--max-old-space-size=4096', 'node_modules/typescript/bin/tsc', '--noEmit']],
  ['sizes', ['scripts/dev/size-check.mjs']],
  ['layers', ['scripts/dev/structure-inventory.mjs', '--check-layers']],
  ['test-parts', ['scripts/dev/test-parts.mjs', '--check']],
  ['knobs', ['scripts/list-knobs.mjs', '--check']],
  ['mutations', ['scripts/dev/mutate.mjs', '--check']],
  ['edition-thin', ['scripts/dev/edition-thin.mjs', '--check']],
];

function realChecks(dir) {
  return CHECKS.map(([name, args]) => {
    const r = run(dir, args);
    return { name, ok: r.status === 0, detail: r.status === 0 ? '' : r.out.trim().split(/\r?\n/u).slice(-12).join('\n') };
  });
}

function realSuite(dir) {
  const r = run(dir, ['scripts/dev/test-all.mjs']);
  const parsed = parseSuiteOutput(r.out);
  return { ok: r.status === 0 && parsed.fail === 0, ...parsed };
}

function realCandidate(dir, sha) {
  const r = run(dir, ['scripts/dev/ops.mjs', 'candidate', sha]);
  const where = /(\.local[\\/][^\s"']*candidate[^\s"']*)/iu.exec(r.out)?.[1] ?? '';
  return { ok: r.status === 0, detail: r.out.trim().split(/\r?\n/u).slice(-4).join(' / '), dir: where };
}

function main() {
  const argv = process.argv.slice(2);
  const go = argv.includes('--go');
  const candidate = argv.includes('--candidate');
  const onlyAt = argv.indexOf('--only');
  const only = onlyAt >= 0 ? String(argv[onlyAt + 1] ?? '').split(',').filter(Boolean) : null;
  const config = JSON.parse(fs.readFileSync(path.join(REPO, 'scripts', 'dev', 'editions.json'), 'utf8'));
  const editions = config.editions.filter((e) => !only || only.includes(e.name));

  const options = {
    repoRoot: REPO, main: config.main ?? 'main', editions, go, candidate, signature: signatureOf(config.main ?? 'main'),
    worktreeRoot: (name) => path.join(REPO, '.claude', 'worktrees', `edition-${name}`),
  };
  const deps = {
    git: realGit,
    runChecks: realChecks,
    runSuite: realSuite,
    runCandidate: realCandidate,
    makeJunction: (dir) => {
      const target = path.join(REPO, 'node_modules');
      const link = path.join(dir, 'node_modules');
      if (fs.existsSync(target) && !fs.existsSync(link)) fs.symlinkSync(target, link, 'junction');
    },
    exists: (p) => fs.existsSync(p),
    log: (line) => console.log(line),
  };
  const results = syncEditions(options, deps);
  const when = new Date().toISOString().replace(/[:T]/gu, '-').slice(0, 19);
  const report = renderReport(results, { when, go, candidate, main: options.main });
  console.log(`\n${report}`);
  if (go) {
    const dir = path.join(REPO, '.local', 'editions-sync');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${when}.md`), `${report}\n`);
    console.log(`\n报告存在 ${path.join('.local', 'editions-sync', `${when}.md`)}`);
  }
  process.exit(results.some((r) => ['conflict', 'check-failed', 'suite-failed', 'failed'].includes(r.state)) ? 1 : 0);
}

main();
