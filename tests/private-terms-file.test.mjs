// scripts/lib/private-terms-file.mjs: the private word list is found from a git worktree too (C-465 item 3: the public export check skipped
// itself in every sub-agent's worktree, because the list lives only in the main checkout's .local). Built on a fake layout in a temp folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mainCheckoutOf, privateTermsFile } from '../scripts/lib/private-terms-file.mjs';

function layout() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-terms-'));
  const main = path.join(root, 'main'), tree = path.join(main, '.claude', 'worktrees', 'side'), gitdir = path.join(main, '.git', 'worktrees', 'side');
  fs.mkdirSync(gitdir, { recursive: true }); fs.mkdirSync(path.join(tree, '.local'), { recursive: true }); fs.mkdirSync(path.join(main, '.local'), { recursive: true });
  fs.writeFileSync(path.join(tree, '.git'), `gitdir: ${gitdir}\n`);
  fs.writeFileSync(path.join(gitdir, 'commondir'), '../..\n');
  return { root, main, tree, list: path.join(main, '.local', 'release-banned-terms.txt') };
}

function withoutEnv(run) {
  const saved = process.env.SOFT_HEARTS_BANNED_TERMS;
  delete process.env.SOFT_HEARTS_BANNED_TERMS;
  try { run(); } finally { if (saved !== undefined) process.env.SOFT_HEARTS_BANNED_TERMS = saved; }
}

test('a worktree reads the main checkout\'s list; its own list, when it has one, comes first; the main checkout reads its own', () => withoutEnv(() => {
  const { root, main, tree, list } = layout();
  try {
    assert.equal(mainCheckoutOf(tree), main, 'the worktree names its main checkout');
    assert.equal(mainCheckoutOf(main), null, 'the main checkout is not a worktree (its .git is a folder)');
    const own = path.join(tree, '.local', 'release-banned-terms.txt');
    assert.equal(privateTermsFile(tree), own, 'no list anywhere: this checkout\'s path (missing), so the checks skip and the export refuses as before');
    fs.writeFileSync(list, 'x\n');
    assert.equal(privateTermsFile(tree), list, 'the worktree finds the main checkout\'s list');
    assert.equal(privateTermsFile(main), list, 'the main checkout reads its own');
    fs.writeFileSync(own, 'y\n');
    assert.equal(privateTermsFile(tree), own, 'a list of the worktree\'s own wins');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}));

test('the environment\'s path wins everywhere, and a folder that is not a checkout gives its own path', () => {
  const { root, tree, list } = layout();
  const saved = process.env.SOFT_HEARTS_BANNED_TERMS;
  try {
    fs.writeFileSync(list, 'x\n');
    process.env.SOFT_HEARTS_BANNED_TERMS = path.join(root, 'elsewhere.txt');
    assert.equal(privateTermsFile(tree), path.join(root, 'elsewhere.txt'));
    delete process.env.SOFT_HEARTS_BANNED_TERMS;
    const plain = path.join(root, 'plain');
    fs.mkdirSync(plain);
    assert.equal(mainCheckoutOf(plain), null);
    assert.equal(privateTermsFile(plain), path.join(plain, '.local', 'release-banned-terms.txt'));
  } finally {
    if (saved !== undefined) process.env.SOFT_HEARTS_BANNED_TERMS = saved; else delete process.env.SOFT_HEARTS_BANNED_TERMS;
    fs.rmSync(root, { recursive: true, force: true });
  }
});
