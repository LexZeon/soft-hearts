// Sends the PRESENT state of main (one commit, no history) to the branch `cloud` of the person's own private repository, so that cloud
// sessions can start from it. The history stays on this computer: old versions of a few files hold private fragments (2026-12-22 scan,
// docs/claude/2026-12-22-cloud-snapshot.md). Never pushes main, tags or any other branch.
//   node scripts/dev/cloud-snapshot.mjs            look only: what would go, and what stops it
//   node scripts/dev/cloud-snapshot.mjs --go       make the commit and push it (only when the person has said so)
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CLOUD_BRANCH = 'cloud';
const MB = 1024 * 1024;
/** Kinds of text that must not leave this computer. Made-up values in tests are allowed by file: tests hold fakes on purpose. */
export const FORBIDDEN = Object.freeze({
  'a private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----\s+[A-Za-z0-9+/]{40}/,
  'an Anthropic key': /sk-ant-[A-Za-z0-9_-]{20,}/,
  'an OpenAI key': /\bsk-(?:proj-)?[A-Za-z0-9]{32,}/,
  'a Google key': /\bAIza[0-9A-Za-z_-]{35}/,
  'a GitHub token': /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/,
  'a DPAPI blob': /AQAAANCMnd8BFdERjHo[A]wE/, // (written so that this file does not match itself)
  'a mail address': /[A-Za-z0-9._%+-]+@(?:gmail|outlook|hotmail|qq|163|126|icloud)\.com/i,
});
const TESTS = /^tests\//, LICENSES = /(?:licen[cs]es?\/|LICENSE|NOTICE|ThirdPartyNotices)/i;

/** What stops a snapshot: `files` are { file, size, text } (text null for a binary). Never returns the text it found, only where and what. */
export function stops(files) {
  const found = [];
  for (const { file, size, text } of files) {
    if (size > 50 * MB) found.push({ file, what: `${Math.round(size / MB)} MB, GitHub refuses large files` });
    if (text === null || TESTS.test(file)) continue;
    for (const [what, pattern] of Object.entries(FORBIDDEN)) if (pattern.test(text) && !(what === 'a mail address' && LICENSES.test(file))) found.push({ file, what });
  }
  return found;
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 30 }).trim();
function presentFiles() {
  const rows = git('ls-tree', '-r', '-l', '-z', 'main').split('\0').filter(Boolean).map(row => { const [meta, file] = row.split('\t'), [, , id, size] = meta.split(/\s+/); return { file, id, size: Number(size) }; });
  const raw = execFileSync('git', ['cat-file', '--batch'], { input: rows.map(row => row.id).join('\n') + '\n', maxBuffer: 2 ** 31 - 1 });
  let at = 0;
  return rows.map(row => {
    const line = raw.indexOf(10, at), body = raw.subarray(line + 1, line + 1 + row.size); at = line + 1 + row.size + 1;
    return { ...row, text: body.subarray(0, 8000).includes(0) ? null : body.toString('utf8') };
  });
}

async function visibleToStrangers(url) {
  const [, owner, name] = /github\.com[/:]([^/]+)\/([^/.]+)/.exec(url) ?? [];
  if (!owner) return true;
  return (await fetch(`https://api.github.com/repos/${owner}/${name}`, { headers: { 'user-agent': 'node' } })).status !== 404;
}

async function main() {
  const go = process.argv.includes('--go'), url = git('remote', 'get-url', 'origin');
  const files = presentFiles(), found = stops(files);
  console.log(`${files.length} files, ${Math.round(files.reduce((sum, f) => sum + f.size, 0) / MB)} MB, from main ${git('rev-parse', '--short', 'main')}`);
  if (found.length) { for (const { file, what } of found) console.log(`stops: ${file}: ${what}`); process.exitCode = 1; return; }
  if (await visibleToStrangers(url)) { console.log('stops: the repository answers without a login, so it may be public'); process.exitCode = 1; return; }
  console.log('nothing stops it: no keys, no addresses, no large files, and the repository answers 404 without a login');
  if (!go) return;
  git('fetch', '--no-tags', 'origin');
  let parent = 'origin/main'; try { git('rev-parse', '--verify', '--quiet', `origin/${CLOUD_BRANCH}`); parent = `origin/${CLOUD_BRANCH}`; } catch { /* the first time */ }
  if (git('rev-parse', `${parent}^{tree}`) === git('rev-parse', 'main^{tree}')) { console.log(`${parent} already has this state`); return; }
  const commit = git('commit-tree', 'main^{tree}', '-p', parent, '-m', `State of main ${git('rev-parse', '--short', 'main')} for cloud sessions (one commit, the history stays local)`);
  git('push', 'origin', `${commit}:refs/heads/${CLOUD_BRANCH}`);
  git('fetch', '--no-tags', 'origin', CLOUD_BRANCH);
  const same = git('rev-parse', `origin/${CLOUD_BRANCH}^{tree}`) === git('rev-parse', 'main^{tree}');
  console.log(same ? `pushed: ${CLOUD_BRANCH} = ${commit.slice(0, 9)}, the same files as main` : 'pushed, but the branch does not hold the same files: look');
  if (!same) process.exitCode = 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
