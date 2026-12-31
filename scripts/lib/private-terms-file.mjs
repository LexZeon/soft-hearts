// Where the maintainer's private word list is (the one the public export scans for; never in the repository): SOFT_HEARTS_BANNED_TERMS,
// else .local/release-banned-terms.txt in this checkout, else, in a git worktree, the same file in the main checkout. A worktree has
// its own .local with only the runtime linked in, so without the last step every check that reads the list skipped itself in a
// sub-agent's worktree (C-465 item 3, 12-05: the public export check passed there and failed on main after the merge).
import fs from 'node:fs';
import path from 'node:path';

const RELATIVE = path.join('.local', 'release-banned-terms.txt');

/** The main checkout of a git worktree (its .git is a file naming <main>/.git/worktrees/<name>, whose commondir names <main>/.git); null otherwise. */
export function mainCheckoutOf(repo) {
  try {
    const dotGit = path.join(repo, '.git');
    if (!fs.statSync(dotGit).isFile()) return null;
    const named = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(dotGit, 'utf8'));
    if (!named) return null;
    const gitdir = path.resolve(repo, named[1].trim());
    const common = path.resolve(gitdir, fs.readFileSync(path.join(gitdir, 'commondir'), 'utf8').trim());
    return path.basename(common) === '.git' ? path.dirname(common) : null;
  } catch { return null; }
}

/** The list's path: the environment's, else the first that exists of this checkout's and the main checkout's; else this checkout's (missing). */
export function privateTermsFile(repo) {
  const fromEnv = process.env.SOFT_HEARTS_BANNED_TERMS;
  if (fromEnv !== undefined) return fromEnv;
  const own = path.join(repo, RELATIVE), main = mainCheckoutOf(repo);
  if (fs.existsSync(own) || !main) return own;
  const shared = path.join(main, RELATIVE);
  return fs.existsSync(shared) ? shared : own;
}
