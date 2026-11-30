// A guard for dev scripts that empty a folder before building into it (docs/claude/2026-11-26-dev-script-guards.md).
// `--build-dir .` / `--out-build ..` used to be passed straight to a recursive delete. This refuses anything that is not plainly a
// build output, and leaves a marker file after the build so the next run knows the folder is the script's own.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const BUILD_MARKER = '.soft-hearts-build-output';

const same = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
/** True when `ancestor` is `dir` itself or one of its parents. */
const isSelfOrAncestor = (ancestor, dir) => {
  const rel = path.relative(ancestor, dir);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/**
 * Whether `dir` may be deleted and rebuilt. Returns { ok: true } or { ok: false, reason } (a plain sentence).
 * Never allowed: the repository, any parent of the repository, the home folder or a parent of it, a drive / file system root,
 * a folder that holds a .git. Otherwise allowed only when the folder does not exist yet, is empty, or carries the marker
 * (or a main.cjs, which is what older runs of these scripts left and nothing else writes).
 * `env` is injectable for tests: { repoRoot, home, exists, readdir }.
 */
export function checkBuildDirDeletable(dir, { repoRoot, home = os.homedir(), fsImpl = fs } = {}) {
  if (!dir || typeof dir !== 'string') return { ok: false, reason: '没有给出构建输出目录。' };
  const target = path.resolve(dir);
  const bad = (reason) => ({ ok: false, reason: `不会删除 ${target}：${reason}` });
  if (same(path.parse(target).root, target)) return bad('这是磁盘根目录。');
  if (repoRoot && isSelfOrAncestor(target, path.resolve(repoRoot))) return bad('这是仓库目录或它的上级目录。');
  if (home && isSelfOrAncestor(target, path.resolve(home))) return bad('这是你的主目录或它的上级目录。');
  let entries;
  try { entries = fsImpl.readdirSync(target); } catch (error) {
    if (error?.code === 'ENOENT') return { ok: true }; // nothing there: nothing to delete
    return bad(`读不了这个目录（${error?.code ?? error}）。`);
  }
  if (entries.includes('.git')) return bad('里面有 .git，它是一个代码仓库。');
  if (entries.length === 0 || entries.includes(BUILD_MARKER) || entries.includes('main.cjs')) return { ok: true };
  return bad(`里面有别的东西，看起来不是这个脚本留下的构建输出（没有 ${BUILD_MARKER}）。换一个空目录或新目录名；确实要用它，请先自己清空。`);
}

/** Delete the folder when allowed; otherwise print the reason and exit with code 2 (a script's own guard, nothing is touched). */
export function clearBuildDir(dir, options = {}) {
  const verdict = checkBuildDirDeletable(dir, options);
  if (!verdict.ok) { console.error(verdict.reason); process.exit(2); }
  fs.rmSync(path.resolve(dir), { recursive: true, force: true });
}

/** Leave the marker (call after the build: a bundler that empties its output folder would remove it earlier). */
export function markBuildDir(dir) {
  try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, BUILD_MARKER), 'Made by a soft hearts dev script; safe to delete and rebuild.\n'); } catch { /* the next run accepts main.cjs too */ }
}
