// A script that launches Electron through Playwright must close it with a bound. A bare `app.close()` waits forever when the app's main
// process is blocked (a dialog, a hang); the outer timeout then kills node and the test app stays on the user's desktop
// (docs/claude/2026-11-30-no-leftover-test-windows.md). Allowed: scripts/lib/electron-cleanup.mjs closeElectron, or a Promise.race on the same line.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** script -> why a bare close is fine there. */
const EXCEPTIONS: Record<string, string> = {
  'scripts/lib/electron-cleanup.mjs': 'the helper itself: closeElectron wraps instance.close() in the race',
  'scripts/test-env/launch.mjs': 'its app.close() is the wrapper launchTestApp returns, which calls closeElectron inside',
};

function scripts(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : scripts(full);
    return /\.mjs$/.test(entry.name) ? [full] : [];
  });
}

/** Lines of a script that close an Electron application it launched itself without a bound. */
function bareCloses(source: string): string[] {
  if (!/\blaunch\(/.test(source) || !/_electron|electron\.launch/.test(source)) return [];
  // The variables that hold a launched application: `x = await electron.launch(`, and `current = ...` inside helpers named launch*.
  const names = new Set<string>();
  for (const match of source.matchAll(/\b(\w+)\s*=\s*await\s+(?:electron|_electron)\.launch\(/g)) names.add(match[1]);
  for (const match of source.matchAll(/\b(\w+)\s*=\s*await\s+launch\w*\(/g)) names.add(match[1]);
  const lines = source.split(/\r?\n/);
  const found: string[] = [];
  lines.forEach((line, index) => {
    for (const name of names) {
      if (!new RegExp(`\\b${name}\\??\\.close\\(\\)`).test(line)) continue;
      if (/Promise\.race|closeElectron|bounded\(/.test(line)) continue;
      found.push(`${index + 1}: ${line.trim().slice(0, 120)}`);
    }
  });
  return found;
}

test('the guard sees a bare close and lets a bounded one through', () => {
  assert.equal(bareCloses("const app = await electron.launch({}); await app.close();").length, 1);
  assert.equal(bareCloses("const app = await electron.launch({}); await app?.close().catch(() => {});").length, 1);
  assert.equal(bareCloses("const app = await electron.launch({}); await closeElectron(app);").length, 0);
  assert.equal(bareCloses("const app = await electron.launch({}); await Promise.race([app.close(), wait()]);").length, 0);
  assert.equal(bareCloses("const claude = createFake(); await claude.close();").length, 0, 'a fake Claude is not an application');
});

test('no script closes the Electron app it launched without a bound', () => {
  const offenders: string[] = [];
  for (const file of scripts(path.join(ROOT, 'scripts'))) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (EXCEPTIONS[rel]) continue;
    const hits = bareCloses(readFileSync(file, 'utf8'));
    if (hits.length) offenders.push(`${rel}\n    ${hits.join('\n    ')}`);
  }
  assert.deepEqual(offenders, [], 'use closeElectron(app) from scripts/lib/electron-cleanup.mjs (10 s bound, ends its own process tree on timeout)');
});
