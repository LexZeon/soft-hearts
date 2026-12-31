// Carry the main line into the edition branches at a big update (I-246). The logic lives here so a test can drive it with a fake
// `git` and fake checks; editions-sync.mjs is the command line around it.
//
// What it will never do (tests/editions-sync.test.ts guards each, scripts/dev/mutations/foundation.json breaks each):
//   - push anything (no `push` call exists in this file);
//   - touch main, or an edition branch that did not pass every check: a failed merge or a failed check ends in `merge --abort`;
//   - reset --hard, delete a branch or a work folder;
//   - change another session's work folder: one with uncommitted changes or a merge under way is skipped, left as it is.
// Without go it only reads (worktree list, status) and says what it would do.

/** Parse `git worktree list --porcelain` into [{ dir, branch, head, locked }]. */
export function parseWorktrees(text) {
  const out = [];
  let cur = null;
  for (const raw of String(text).split(/\r?\n/u)) {
    const line = raw.trimEnd();
    if (line.startsWith('worktree ')) { cur = { dir: line.slice(9), branch: null, head: null, locked: false }; out.push(cur); }
    else if (!cur) continue;
    else if (line.startsWith('HEAD ')) cur.head = line.slice(5);
    else if (line.startsWith('branch ')) cur.branch = line.slice(7).replace(/^refs\/heads\//u, '');
    else if (line === 'locked' || line.startsWith('locked ')) cur.locked = true;
  }
  return out;
}

const lines = (text) => String(text ?? '').split(/\r?\n/u).map((l) => l.trim()).filter(Boolean);

/**
 * deps = {
 *   git(cwd, args[]) -> { status, stdout, stderr }      the only way to touch git
 *   runChecks(dir, edition) -> [{ name, ok, detail }]   the quick checks (typecheck, sizes, layers, ...)
 *   runSuite(dir, edition) -> { ok, tests, pass, fail, failures[] }   the full suite
 *   runCandidate(dir, sha, edition) -> { ok, detail, dir }            only with candidate
 *   makeJunction(dir) (optional)                         give a worktree this run created its dependencies
 *   exists(path) -> bool, log(line)
 * }
 * options = { repoRoot, main, editions: [{ name, branch }], go, candidate, worktreeRoot(name) -> dir, signature }
 * Returns one result per edition: { name, branch, dir, state, ... }.
 */
export function syncEditions(options, deps) {
  const { repoRoot, main, editions, go, candidate, worktreeRoot, signature = '' } = options;
  const { git, runChecks, runSuite, runCandidate, makeJunction, exists, log = () => {} } = deps;
  const g = (cwd, ...args) => git(cwd, args);
  const results = [];

  const mainSha = g(repoRoot, 'rev-parse', main);
  if (mainSha.status !== 0) throw new Error(`找不到 ${main}：${mainSha.stderr}`);
  const mainShort = mainSha.stdout.trim().slice(0, 9);
  const trees = parseWorktrees(g(repoRoot, 'worktree', 'list', '--porcelain').stdout);

  for (const edition of editions) {
    const result = { name: edition.name, branch: edition.branch, dir: null, mainSha: mainShort, state: 'pending', note: '', checks: [], suite: null, candidate: null, commit: null, conflicts: [] };
    results.push(result);
    let merging = false;
    let workDir = null;
    try {
      const have = g(repoRoot, 'rev-parse', '--verify', '--quiet', `refs/heads/${edition.branch}`);
      if (have.status !== 0) { result.state = 'skipped'; result.note = `没有 ${edition.branch} 这条分支`; continue; }
      result.before = have.stdout.trim().slice(0, 9);

      const existing = trees.find((t) => t.branch === edition.branch);
      const dir = existing ? existing.dir : worktreeRoot(edition.name);
      result.dir = dir;
      result.dirKind = existing ? '别人的工作区（沿用）' : '固定工作区';

      if (existing) {
        const underway = g(dir, 'rev-parse', '-q', '--verify', 'MERGE_HEAD');
        if (underway.status === 0) { result.state = 'skipped'; result.note = `工作区 ${dir} 正在合并，没动`; continue; }
        const dirty = g(dir, 'status', '--porcelain');
        if (dirty.status !== 0) { result.state = 'skipped'; result.note = `读不了工作区状态：${dirty.stderr.trim()}`; continue; }
        if (dirty.stdout.trim()) { result.state = 'skipped'; result.note = `工作区 ${dir} 有未提交的改动，没动（${lines(dirty.stdout).length} 项）`; continue; }
        const head = g(dir, 'rev-parse', '--abbrev-ref', 'HEAD');
        if (head.stdout.trim() !== edition.branch) { result.state = 'skipped'; result.note = `工作区 ${dir} 当前不在 ${edition.branch} 上，没动`; continue; }
      }

      const already = g(repoRoot, 'merge-base', '--is-ancestor', main, edition.branch);
      if (already.status === 0) { result.state = 'current'; result.note = `已经包含 ${main}，不用合`; continue; }

      if (!go) { result.state = 'planned'; result.note = `会在 ${dir} 里合 ${main}（${existing ? '沿用已有工作区' : '先建工作区'}），检查全过才提交`; continue; }

      if (!existing) {
        if (exists(dir)) { result.state = 'skipped'; result.note = `${dir} 已存在但不是 ${edition.branch} 的工作区，没动`; continue; }
        const added = g(repoRoot, 'worktree', 'add', dir, edition.branch);
        if (added.status !== 0) { result.state = 'failed'; result.note = `建工作区失败：${added.stderr.trim()}`; continue; }
        if (makeJunction) makeJunction(dir);
      }
      workDir = dir;

      log(`${edition.name}：合并 ${main}`);
      merging = true;
      const merged = g(dir, 'merge', '--no-ff', '--no-commit', main);
      const stillMerging = g(dir, 'rev-parse', '-q', '--verify', 'MERGE_HEAD').status === 0;
      if (merged.status !== 0) {
        result.conflicts = lines(g(dir, 'diff', '--name-only', '--diff-filter=U').stdout);
        if (stillMerging) g(dir, 'merge', '--abort');
        merging = false;
        result.state = 'conflict';
        result.note = result.conflicts.length ? `冲突 ${result.conflicts.length} 个文件，已中止，分支没变` : `合并没成功，已中止：${merged.stderr.trim().split(/\r?\n/u)[0] ?? ''}`;
        continue;
      }
      if (!stillMerging) { merging = false; result.state = 'current'; result.note = '合并没有产生新内容'; continue; }

      log(`${edition.name}：跑检查`);
      result.checks = runChecks(dir, edition);
      const badCheck = result.checks.filter((c) => !c.ok);
      if (badCheck.length) {
        g(dir, 'merge', '--abort'); merging = false;
        result.state = 'check-failed';
        result.note = `没过：${badCheck.map((c) => c.name).join('、')}；已中止，分支没变（没跑全套）`;
        continue;
      }

      log(`${edition.name}：跑全套`);
      result.suite = runSuite(dir, edition);
      if (!result.suite.ok) {
        g(dir, 'merge', '--abort'); merging = false;
        result.state = 'suite-failed';
        result.note = `全套没过（失败 ${result.suite.fail}）：${(result.suite.failures ?? []).slice(0, 8).join('；')}；已中止，分支没变`;
        continue;
      }

      const s = result.suite;
      const message = [
        `Merge ${main} into ${edition.branch}`,
        '',
        `Main at ${mainShort}. Checks: ${result.checks.map((c) => c.name).join(', ')} all passed.`,
        `Full suite: ${s.tests} tests, ${s.pass} passed, ${s.fail} failed.`,
        ...(signature ? ['', signature] : []),
      ].join('\n');
      const committed = g(dir, 'commit', '-m', message);
      if (committed.status !== 0) {
        g(dir, 'merge', '--abort'); merging = false;
        result.state = 'failed'; result.note = `提交失败，已中止：${committed.stderr.trim().split(/\r?\n/u)[0] ?? ''}`;
        continue;
      }
      merging = false;
      result.commit = g(dir, 'rev-parse', 'HEAD').stdout.trim().slice(0, 9);
      result.state = 'merged';
      result.note = `已提交合并 ${result.commit}`;

      if (candidate) {
        log(`${edition.name}：打候选`);
        result.candidate = runCandidate(dir, result.commit, edition);
      }
    } catch (error) {
      result.state = 'failed';
      result.note = `出错：${error instanceof Error ? error.message : String(error)}`;
    } finally {
      if (merging && workDir) { try { g(workDir, 'merge', '--abort'); } catch { /* nothing more to do */ } }
    }
  }
  return results;
}

const STATE_TEXT = {
  merged: '已合并并提交', conflict: '有冲突，没合', 'check-failed': '检查没过，没合', 'suite-failed': '全套没过，没合',
  skipped: '跳过', current: '已是最新', planned: '（只打印，没动）', failed: '出错，没合', pending: '没做',
};

/** The Chinese table printed and saved: one row per edition, then the notes. */
export function renderReport(results, { when, go, candidate, main }) {
  const out = [`# 专属版同步 ${when}`, '', `${go ? '真跑' : '只打印，没改任何东西'}；主线 ${results[0]?.mainSha ?? ''}（${main}）；${candidate ? '带候选' : '不打候选'}。`, ''];
  out.push('| 版本 | 合并结果 | 检查 | 全套 | 候选 |', '|---|---|---|---|---|');
  for (const r of results) {
    const checks = r.checks.length ? (r.checks.every((c) => c.ok) ? `${r.checks.length} 项全过` : `没过：${r.checks.filter((c) => !c.ok).map((c) => c.name).join('、')}`) : '—';
    const suite = r.suite ? `${r.suite.tests} 项，失败 ${r.suite.fail}` : '—';
    const cand = r.candidate ? (r.candidate.ok ? `过${r.candidate.dir ? `（${r.candidate.dir}）` : ''}` : `没过：${r.candidate.detail ?? ''}`) : '—';
    out.push(`| ${r.name} | ${STATE_TEXT[r.state] ?? r.state}${r.commit ? ` ${r.commit}` : ''} | ${checks} | ${suite} | ${cand} |`);
  }
  out.push('');
  for (const r of results) {
    out.push(`- ${r.name}（${r.branch}${r.dir ? `，${r.dir}，${r.dirKind}` : ''}）：${r.note || STATE_TEXT[r.state]}`);
    if (r.conflicts.length) out.push(`  - 冲突文件：${r.conflicts.join('、')}`);
    for (const c of r.checks.filter((x) => !x.ok)) out.push(`  - ${c.name}：${String(c.detail ?? '').split(/\r?\n/u).slice(-6).join(' / ')}`);
    if (r.suite && !r.suite.ok) for (const f of r.suite.failures ?? []) out.push(`  - 失败的测试：${f}`);
  }
  out.push('', '没有推送任何东西；推送要用户说"上传"。');
  return out.join('\n');
}

/** The full suite's result: a run that counted no test is not a passed suite. */
export function suiteVerdict(status, output) {
  const parsed = parseSuiteOutput(output);
  return { ok: status === 0 && parsed.fail === 0 && parsed.tests > 0, ...parsed }; // no test counted is not a passed suite
}

/** Pull the numbers and the failing test names out of the node test runner's text output. */
export function parseSuiteOutput(text) {
  const num = (key) => { const m = new RegExp(`[ℹ#]\\s*${key}\\s+(\\d+)`, 'u').exec(text); return m ? Number(m[1]) : 0; };
  const failures = [...new Set([...String(text).matchAll(/^\s*✖\s+(.+?)(?:\s+\(\d[\d.]*ms\))?\s*$/gmu)].map((m) => m[1]))].slice(0, 30);
  return { tests: num('tests'), pass: num('pass'), fail: num('fail'), failures };
}
