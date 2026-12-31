// scripts/dev/editions-sync-core.mjs: carrying main into the edition branches. Real git in a throw-away repository (main plus a few
// fake edition branches); the checks and the full suite are fake commands handed in. Every git call is recorded so the "never pushes,
// never resets or deletes, reads only without go" promises are checked on what was actually run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
// @ts-expect-error plain .mjs tool without types
import { parseSuiteOutput, parseWorktrees, renderReport, syncEditions } from '../scripts/dev/editions-sync-core.mjs';

type Call = { cwd: string; args: string[] };

const ENV = { ...process.env, GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.invalid', GIT_CONFIG_NOSYSTEM: '1' };

function rawGit(cwd: string, args: string[]) {
  // The repo and each worktree are direct children of this test’s root.
  const env = { ...ENV, GIT_CONFIG_GLOBAL: path.join(path.dirname(cwd), 'gitconfig') };
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env });
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function sh(cwd: string, ...args: string[]) {
  const r = rawGit(cwd, args);
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
}

function write(dir: string, file: string, text: string) { fs.writeFileSync(path.join(dir, file), text); }

function makeWorld(t: TestContext) {
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'editions-sync-')); // macOS: git reports /private/var, not the /var symlink
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'gitconfig'), '');
  const repo = path.join(root, 'repo');
  fs.mkdirSync(repo);
  sh(repo, 'init', '-q', '-b', 'main');
  write(repo, 'shared.txt', 'one\n');
  sh(repo, 'add', '.');
  sh(repo, 'commit', '-q', '-m', 'base');
  for (const name of ['a', 'b', 'c', 'd']) sh(repo, 'branch', `edition/${name}`);
  // Each edition has its own commit on top of the base.
  const own = (name: string, file: string, text: string) => {
    const dir = path.join(root, `own-${name}`);
    sh(repo, 'worktree', 'add', '-q', dir, `edition/${name}`);
    write(dir, file, text);
    sh(dir, 'add', '.');
    sh(dir, 'commit', '-q', '-m', `edition ${name}`);
    return dir;
  };
  own('a', 'a.txt', 'a\n');
  const bDir = own('b', 'shared.txt', 'edition b line\n');
  own('c', 'c.txt', 'c\n');
  own('d', 'd.txt', 'd\n');
  // Free the branches again except d, which stays checked out as "someone else's" work folder.
  for (const name of ['a', 'b', 'c']) sh(repo, 'worktree', 'remove', '--force', path.join(root, `own-${name}`));
  void bDir;
  // Main moves on: a new file plus a change to shared.txt that edition b cannot merge cleanly.
  write(repo, 'main-new.txt', 'new\n');
  write(repo, 'shared.txt', 'main line\n');
  sh(repo, 'add', '.');
  sh(repo, 'commit', '-q', '-m', 'main moves');
  return { root, repo, dDir: path.join(root, 'own-d') };
}

function harness(world: ReturnType<typeof makeWorld>, over: { checks?: (dir: string, e: { name: string }) => { name: string; ok: boolean; detail?: string }[]; suite?: (dir: string, e: { name: string }) => unknown; go?: boolean; names?: string[] } = {}) {
  const calls: Call[] = [];
  const git = (cwd: string, args: string[]) => { calls.push({ cwd, args }); return rawGit(cwd, args); };
  const logs: string[] = [];
  const editions = (over.names ?? ['a', 'b', 'c', 'd']).map((n) => ({ name: n, branch: `edition/${n}` }));
  const results = syncEditions(
    { repoRoot: world.repo, main: 'main', editions, go: over.go ?? true, candidate: false, signature: 'Co-Authored-By: Test <t@example.invalid>', worktreeRoot: (n: string) => path.join(world.root, `edition-${n}`) },
    {
      git,
      runChecks: over.checks ?? (() => [{ name: 'typecheck', ok: true }, { name: 'sizes', ok: true }]),
      runSuite: over.suite ?? (() => ({ ok: true, tests: 100, pass: 100, fail: 0, failures: [] })),
      runCandidate: () => ({ ok: true }),
      exists: (p: string) => fs.existsSync(p),
      log: (l: string) => logs.push(l),
    },
  );
  return { calls, results, logs, by: (n: string) => results.find((r: { name: string }) => r.name === n) };
}

const head = (world: ReturnType<typeof makeWorld>, name: string) => sh(world.repo, 'rev-parse', `edition/${name}`);
const verbs = (calls: Call[]) => calls.map((c) => c.args[0] === '-C' ? c.args[2] : c.args[0]);

test('a clean merge whose checks all pass becomes a merge commit with the numbers in its message', t => {
  const w = makeWorld(t);
  const before = head(w, 'a');
  const h = harness(w, { names: ['a'] });
  const r = h.by('a');
  assert.equal(r.state, 'merged');
  const after = head(w, 'a');
  assert.notEqual(after, before);
  assert.equal(sh(w.repo, 'rev-list', '--parents', '-n', '1', after).split(' ').length, 3, 'two parents');
  assert.equal(sh(w.repo, 'rev-parse', 'main'), sh(w.repo, 'merge-base', 'main', after), 'main is now inside the branch');
  const message = sh(w.repo, 'log', '-1', '--format=%B', after);
  assert.match(message, /^Merge main into edition\/a/);
  assert.match(message, /100 tests, 100 passed, 0 failed/);
  assert.match(message, /Co-Authored-By: Test/);
  assert.ok(fs.existsSync(path.join(w.root, 'edition-a', 'main-new.txt')), 'the fixed work folder was created from the branch');
});

test('a conflict aborts the merge, leaves the branch where it was, lists the files, and the next edition is still done', t => {
  const w = makeWorld(t);
  const bBefore = head(w, 'b');
  const cBefore = head(w, 'c');
  const h = harness(w, { names: ['b', 'c'] });
  const b = h.by('b');
  assert.equal(b.state, 'conflict');
  assert.deepEqual(b.conflicts, ['shared.txt']);
  assert.equal(head(w, 'b'), bBefore);
  const bDir = path.join(w.root, 'edition-b');
  assert.equal(rawGit(bDir, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']).status, 1, 'no merge left half-done');
  assert.equal(sh(bDir, 'status', '--porcelain'), '');
  assert.equal(h.by('c').state, 'merged');
  assert.notEqual(head(w, 'c'), cBefore);
  assert.match(renderReport(h.results, { when: 't', go: true, candidate: false, main: 'main' }), /shared\.txt/);
});

test('a failed check aborts, the branch is unchanged, and the full suite is not run', t => {
  const w = makeWorld(t);
  const before = head(w, 'c');
  let suiteRuns = 0;
  const h = harness(w, {
    names: ['c'],
    checks: () => [{ name: 'typecheck', ok: true }, { name: 'sizes', ok: false, detail: 'too big' }],
    suite: () => { suiteRuns++; return { ok: true, tests: 1, pass: 1, fail: 0, failures: [] }; },
  });
  assert.equal(h.by('c').state, 'check-failed');
  assert.match(h.by('c').note, /sizes/);
  assert.equal(head(w, 'c'), before);
  assert.equal(suiteRuns, 0);
  const dir = path.join(w.root, 'edition-c');
  assert.equal(rawGit(dir, ['rev-parse', '-q', '--verify', 'MERGE_HEAD']).status, 1);
  assert.equal(sh(dir, 'status', '--porcelain'), '');
});

test('a failed full suite aborts and names the failing tests', t => {
  const w = makeWorld(t);
  const before = head(w, 'c');
  const h = harness(w, { names: ['c'], suite: () => ({ ok: false, tests: 10, pass: 9, fail: 1, failures: ['the thing breaks'] }) });
  assert.equal(h.by('c').state, 'suite-failed');
  assert.match(h.by('c').note, /the thing breaks/);
  assert.equal(head(w, 'c'), before);
});

test("someone else's work folder with uncommitted changes is skipped and left exactly as it is", t => {
  const w = makeWorld(t);
  write(w.dDir, 'wip.txt', 'half done\n');
  write(w.dDir, 'd.txt', 'edited, not committed\n');
  const before = head(w, 'd');
  const h = harness(w, { names: ['d'] });
  assert.equal(h.by('d').state, 'skipped');
  assert.match(h.by('d').note, /未提交/);
  assert.equal(path.resolve(h.by('d').dir), path.resolve(w.dDir), 'it used the existing folder rather than making its own');
  assert.equal(head(w, 'd'), before);
  assert.equal(fs.readFileSync(path.join(w.dDir, 'wip.txt'), 'utf8'), 'half done\n');
  assert.equal(fs.readFileSync(path.join(w.dDir, 'd.txt'), 'utf8'), 'edited, not committed\n');
  assert.ok(!verbs(h.calls).includes('merge'), 'no merge was even tried');
});

test("someone else's clean work folder is used as it is (no second folder is made)", t => {
  const w = makeWorld(t);
  const h = harness(w, { names: ['d'] });
  assert.equal(h.by('d').state, 'merged');
  assert.equal(path.resolve(h.by('d').dir), path.resolve(w.dDir));
  assert.ok(!fs.existsSync(path.join(w.root, 'edition-d')));
  assert.ok(fs.existsSync(path.join(w.dDir, 'main-new.txt')));
});

test('a folder in the middle of a merge is skipped', t => {
  const w = makeWorld(t);
  const g = (...a: string[]) => rawGit(w.dDir, a);
  g('merge', '--no-ff', '--no-commit', 'main');
  assert.equal(g('rev-parse', '-q', '--verify', 'MERGE_HEAD').status, 0);
  const h = harness(w, { names: ['d'] });
  assert.equal(h.by('d').state, 'skipped');
  assert.match(h.by('d').note, /正在合并/);
  assert.equal(g('rev-parse', '-q', '--verify', 'MERGE_HEAD').status, 0, 'its merge is still there');
});

test('over a whole run nothing is pushed, reset, deleted or checked out away', t => {
  const w = makeWorld(t);
  const mainBefore = sh(w.repo, 'rev-parse', 'main');
  const h = harness(w, { checks: (dir, e) => [{ name: 'typecheck', ok: e.name !== 'c' }] });
  assert.ok(h.calls.length > 10);
  const seen = new Set(verbs(h.calls));
  for (const bad of ['push', 'reset', 'checkout', 'switch', 'clean', 'stash', 'rebase', 'fetch', 'pull']) assert.ok(!seen.has(bad), `no git ${bad}`);
  for (const c of h.calls) {
    assert.ok(!(c.args[0] === 'branch' && c.args.some((a) => /^-[dD]$|--delete/.test(a))), 'no branch deletion');
    assert.ok(!(c.args[0] === 'worktree' && ['remove', 'prune'].includes(c.args[1])), 'no folder removal');
    assert.ok(!(c.args[0] === 'merge' && c.args[1] !== '--abort' && !c.args.includes('--no-commit')), 'merges never commit on their own');
    if (c.args[0] === 'merge' && c.args[1] !== '--abort') assert.equal(c.args.at(-1), 'main');
  }
  assert.equal(sh(w.repo, 'rev-parse', 'main'), mainBefore, 'main is not touched');
});

test('without go nothing changes and only reading git commands run', t => {
  const w = makeWorld(t);
  const before = ['a', 'b', 'c', 'd'].map((n) => head(w, n));
  const folders = fs.readdirSync(w.root).sort();
  const h = harness(w, { go: false });
  assert.deepEqual(['a', 'b', 'c', 'd'].map((n) => head(w, n)), before);
  assert.deepEqual(fs.readdirSync(w.root).sort(), folders, 'no work folder made');
  const readOnly = new Set(['rev-parse', 'worktree', 'status', 'merge-base']);
  for (const c of h.calls) {
    assert.ok(readOnly.has(c.args[0]), `read-only: git ${c.args.join(' ')}`);
    if (c.args[0] === 'worktree') assert.equal(c.args[1], 'list');
  }
  assert.ok(h.results.every((r: { state: string }) => r.state === 'planned'));
});

test('an edition that already has main is left alone; a missing branch is reported, not fatal', t => {
  const w = makeWorld(t);
  sh(w.repo, 'branch', 'edition/e', 'main');
  const h = harness(w, { names: ['e'] });
  assert.equal(h.by('e').state, 'current');
  const missing = syncEditions({ repoRoot: w.repo, main: 'main', editions: [{ name: 'zz', branch: 'edition/zz' }, { name: 'a', branch: 'edition/a' }], go: false, worktreeRoot: (n: string) => path.join(w.root, n) },
    { git: rawGit, runChecks: () => [], runSuite: () => ({}), exists: () => false });
  assert.equal(missing[0].state, 'skipped');
  assert.equal(missing[1].state, 'planned');
});

test('parsers: the worktree list (locked ones too) and the test runner summary', () => {
  const trees = parseWorktrees('worktree D:\\homes\\one\nHEAD abc\nbranch refs/heads/main\n\nworktree D:\\homes\\two\nHEAD def\nbranch refs/heads/edition/gem\nlocked\n\nworktree D:\\homes\\three\nHEAD 123\ndetached\n');
  assert.deepEqual(trees.map((t: { branch: string | null }) => t.branch), ['main', 'edition/gem', null]);
  assert.equal(trees[1].locked, true);
  const s = parseSuiteOutput('ℹ tests 7878\nℹ pass 7876\nℹ fail 2\n✖ first broken (12.5ms)\n✖ second broken\n✖ first broken (3ms)\n');
  assert.deepEqual([s.tests, s.pass, s.fail], [7878, 7876, 2]);
  assert.deepEqual(s.failures, ['first broken', 'second broken']);
});
