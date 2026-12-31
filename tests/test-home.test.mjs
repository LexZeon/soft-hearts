// Our own test apps do not touch the user's real folders (docs/claude/2026-12-25-behind-testhome.md): every harness gives the app it starts
// a throw-away user folder, and the guard at the end fails for a script that starts the app without one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TEST_HOME_MARKER, TEST_HOME_VARIABLE, testHomeEnvironment, useTestHome, withTestHome } from '../scripts/lib/test-home.mjs';
import { childEnvironment } from '../scripts/lib/smoke-isolation.mjs';
import { createClaudeIsolation } from '../scripts/lib/claude-smoke-fixture.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Stands for the user's own variables, in the casings Windows hands them out in.
const USER = Object.freeze({ Path: 'bin', USERPROFILE: 'C:\\the-user', AppData: 'C:\\the-user\\AppData\\Roaming', LOCALAPPDATA: 'C:\\the-user\\AppData\\Local',
  HOMEDRIVE: 'C:', HomePath: '\\the-user', OneDrive: 'C:\\the-user\\OneDrive' });
const HOME = path.resolve('owned-home');
/** The variables of `env` that still name a folder of the user's. */
const leaks = env => Object.entries(env).filter(([, value]) => /the-user/i.test(String(value))).map(([key]) => key.toUpperCase()).sort();

test('the throw-away user folder replaces every variable that names the user\'s own', () => {
  const env = testHomeEnvironment(USER, HOME, { platform: 'win32' });
  assert.deepEqual(leaks(env), []);
  assert.equal(env.USERPROFILE, HOME);
  assert.equal(env.APPDATA, path.join(HOME, 'AppData', 'Roaming'));
  assert.equal(env.LOCALAPPDATA, path.join(HOME, 'AppData', 'Local'));
  assert.equal(env.HOMEDRIVE + env.HOMEPATH, HOME);
  assert.equal(env[TEST_HOME_VARIABLE], HOME);
  assert.equal(env.Path, 'bin');
  assert.equal(Object.keys(env).filter(key => key.toUpperCase() === 'APPDATA').length, 1, 'one spelling only');
});

test('a run with the real agent keeps only what that agent signs in from; the local app data is still the run\'s own', () => {
  const env = testHomeEnvironment(USER, HOME, { keepSignIn: true, platform: 'win32' });
  assert.deepEqual(leaks(env), ['APPDATA', 'HOMEPATH', 'ONEDRIVE', 'USERPROFILE']);
  assert.equal(env.LOCALAPPDATA, path.join(HOME, 'AppData', 'Local'));
  assert.equal(testHomeEnvironment(USER, HOME, { keepSignIn: true, keepPrograms: true, platform: 'win32' }).LOCALAPPDATA, USER.LOCALAPPDATA);
});

test('each way a harness builds the app\'s environment is away from the user\'s folders', async () => {
  const owned = { codexHome: 'a', sentinel: 'b', claudeHome: 'c', claudePlaceholder: 'd', profile: 'e', localAppData: path.resolve('own-local'), home: HOME };
  const child = childEnvironment(USER, owned);
  assert.deepEqual(leaks(child), []);
  assert.equal(child.LOCALAPPDATA, owned.localAppData, 'the smoke\'s own local app data stays');
  assert.equal(child.USERPROFILE, HOME);

  const isolation = await createClaudeIsolation();
  const smoke = isolation.environment({ ...USER });
  assert.deepEqual(leaks(smoke), []);
  assert.ok(existsSync(path.join(smoke[TEST_HOME_VARIABLE], TEST_HOME_MARKER)), 'the folder is there, with its mark');
  assert.ok(existsSync(path.join(smoke.USERPROFILE, 'Desktop')));
});

test('the app moves its own folders only into a folder that a harness made and marked', t => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'soft-hearts-test-home-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const moved = {};
  const app = { setPath: (name, folder) => { moved[name] = folder; } };
  assert.equal(useTestHome(app, {}), false);
  assert.equal(useTestHome(app, { [TEST_HOME_VARIABLE]: root }), false, 'no mark, nothing moves');
  assert.equal(useTestHome(app, { [TEST_HOME_VARIABLE]: 'relative' }), false);
  assert.deepEqual(moved, {});
  const env = withTestHome({}, path.join(root, 'home'));
  assert.equal(useTestHome(app, env), true);
  // Electron takes these from the system on Windows, not from the variables: the app has to move them itself.
  for (const name of ['home', 'desktop', 'documents', 'downloads', 'pictures', 'music', 'videos', 'appData'])
    assert.ok(moved[name]?.startsWith(path.join(root, 'home')), name);
  assert.ok(existsSync(moved.desktop) && existsSync(moved.documents));
});

test('the product\'s entry moves them before anything else of the app is loaded', () => {
  const entry = readFileSync(path.join(ROOT, 'electron', 'desktop-entry.ts'), 'utf8');
  const at = entry.indexOf('useTestHome(app);');
  assert.ok(at >= 0 && at < entry.indexOf('const installedChannel') && at < entry.indexOf("import('./main')"));
});

// ---------------------------------------------------------------------------------------------------------------
// The guard: a script that starts the app gets its environment from one of the helpers above.

const STARTS_APP = /\belectron\.launch\(|\bstartInspected\(|\bopenAppWindows\(/;
const HELPERS = /\.environment\(|\bchildEnvironment\(|\bwithTestHome\(|\bmakeTestHome\(|\brunEnvironment\(|\bprepareRun\(/;
/** The user's own shell variables handed to the launch as they are. */
const RAW = /\blaunch\([^\n]*\benv:\s*(?:process\.env\b|\{\s*\.\.\.process\.env)/;
/** The helper's answer laid over a copy of the user's variables: whatever it removed is still in the copy. */
const LAID_OVER = /Object\.assign\([^\n]*(?:\.environment|childEnvironment|withTestHome|testHomeEnvironment)\(/;
const NOT_A_LAUNCH = new Set(['scripts/lib/inspected-electron.mjs']); // defines startInspected; its callers are checked

export function unguarded(files) {
  return files.filter(([file, source]) => {
    if (NOT_A_LAUNCH.has(file) || !STARTS_APP.test(source)) return false;
    // A variable list that copies the user's folders over is safe only when it then goes through the helper.
    if (/'USERPROFILE',\s*'APPDATA'/.test(source) && file !== 'scripts/lib/smoke-isolation.mjs' && !/\bwithTestHome\(/.test(source)) return true;
    return !HELPERS.test(source) || RAW.test(source) || LAID_OVER.test(source);
  }).map(([file]) => file);
}

function scriptFiles(folder) {
  return readdirSync(path.join(ROOT, folder), { withFileTypes: true }).flatMap(entry => {
    const file = `${folder}/${entry.name}`;
    return entry.isDirectory() ? scriptFiles(file) : /\.(?:mjs|cjs|js|ts)$/.test(entry.name) ? [[file, readFileSync(path.join(ROOT, file), 'utf8')]] : [];
  });
}

test('the guard catches a script that starts the app on the user\'s own folders', () => {
  assert.deepEqual(unguarded([['a.mjs', 'await electron.launch({ args: [\'.\'] });'],
    ['b.mjs', 'const env = claude.environment({});\nawait electron.launch({ env: { ...process.env } });'],
    ['c.mjs', "const env = pick(['USERPROFILE', 'APPDATA']); claude.environment(); await electron.launch({ env });"],
    ['d.mjs', 'const env = claude.environment(process.env);\nawait electron.launch({ env });'],
    ['e.mjs', 'nothing to see'],
    ['f.mjs', 'const env = { ...process.env };\nObject.assign(env, claude.environment({}));\nawait electron.launch({ env });']]), ['a.mjs', 'b.mjs', 'c.mjs', 'f.mjs']);
});

test('no script of ours starts the app without a throw-away user folder', () => {
  const files = scriptFiles('scripts');
  assert.ok(files.filter(([, source]) => STARTS_APP.test(source)).length > 40, 'the launch sites are still found');
  assert.deepEqual(unguarded(files), []);
});
