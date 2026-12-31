// scripts/lib/look-launch.mjs: a look script pointed at a packaged program opens the throw-away profile and nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { EXECUTABLE_NAME, STABLE_PROFILE_FOLDER } from '../scripts/lib/app-identity.mjs';
import { assertOnProfile, importModelFile, lookLaunch } from '../scripts/lib/look-launch.mjs';

const root = path.resolve(import.meta.dirname, '..');
const env = { MMD_DESK_USER_DATA: 'C:\\t\\profile' }, profile = 'C:\\t\\profile';
const packaged = `C:\\cand\\win-arm64-unpacked\\${EXECUTABLE_NAME}`; // the edition's own names are read, not written (tests/edition-literals.test.ts)

test('from source: the folder itself, the profile through the environment as before', () => {
  assert.deepEqual(lookLaunch({ exe: null, root: 'C:\\repo', env, profile }), { args: ['.'], cwd: 'C:\\repo', env });
  assert.deepEqual(lookLaunch({ root: 'C:\\repo', env }), { args: ['.'], cwd: 'C:\\repo', env });
});

test('a packaged program is given the throw-away profile on its command line (without it, it opens the stable profile)', () => {
  const options = lookLaunch({ exe: packaged, root: 'C:\\repo', env, profile });
  assert.equal(options.executablePath, path.resolve(packaged));
  assert.equal(options.args[0], `--user-data-dir=${profile}`);
  assert.equal(options.cwd, path.dirname(options.executablePath));
  assert.equal(options.env, env);
  assert.ok(!options.args.some(a => /soft-hearts-channel/.test(a)), 'never as an installed channel');
  assert.throws(() => lookLaunch({ exe: 'C:\\cand\\x.exe', root: 'C:\\repo', env }), /throw-away profile/u);
  assert.throws(() => lookLaunch({ exe: 'C:\\cand\\x.exe', root: 'C:\\repo', env, profile: '' }), /throw-away profile/u);
});

test('an installed build is never started: a look takes a candidate\'s program only', () => {
  const id = 'a1'.repeat(32);
  for (const channel of ['stable', 'development'])
    assert.throws(() => lookLaunch({ exe: `C:\\repo\\release\\${channel}\\${id}\\win-arm64-unpacked\\${EXECUTABLE_NAME}`, root: 'C:\\repo', env, profile }), /never an installed build/u, channel);
  // A candidate has a release folder of its own, with no channel and no version id in it.
  lookLaunch({ exe: `C:\\repo\\.local\\desktop-updates\\2026-12-05T01-02-22-489Z\\source\\release\\win-arm64-unpacked\\${EXECUTABLE_NAME}`, root: 'C:\\repo', env, profile });
});

test('after the launch: on the throw-away profile or it stops', async () => {
  const appAt = folder => ({ evaluate: async fn => fn({ app: { getPath: name => (name === 'userData' ? folder : null) } }) });
  await assertOnProfile(appAt('c:\\T\\Profile'), profile); // the same folder, as Windows spells it
  await assert.rejects(assertOnProfile(appAt(`C:\\Users\\someone\\AppData\\Roaming\\${STABLE_PROFILE_FOLDER}`), profile), /not on the throw-away profile/u);
  await assert.rejects(assertOnProfile(appAt('C:\\t\\profile-2'), profile), /not on the throw-away profile/u);
});

test('--model-file: this app\'s file picker answers once with the file and is itself again; true when the page has the model, false when it never does', async () => {
  const dialog = { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) }, real = dialog.showOpenDialog;
  const app = { evaluate: async (fn, value) => fn({ dialog }, value) };
  // The page: whether its button is wired yet; a press of a wired button asks the app's picker and (from its `takesFrom`-th press on) takes
  // what it answers, an earlier press is lost; asked for its model, it says whether it is the expected file.
  const pageThat = ({ wiredFrom = 1, takesFrom = 1 } = {}) => { const seen = { asked: 0, clicks: 0, model: null }; return { seen, evaluate: async (fn, expected) => {
    const what = String(fn);
    if (what.includes('onclick')) return ++seen.asked >= wiredFrom;
    if (what.includes('.click()')) { if (++seen.clicks >= takesFrom) { const answer = await dialog.showOpenDialog(); if (!answer.canceled) seen.model = answer.filePaths[0]; } return undefined; }
    return seen.model === expected;
  } }; };
  const file = path.resolve('C:\\models\\other.pmx');
  const page = pageThat();
  assert.equal(await importModelFile(app, page, 'C:\\models\\other.pmx'), true);
  assert.deepEqual([page.seen.clicks, page.seen.model], [1, file], 'the page\'s own button, once, and the whole path');
  assert.equal(dialog.showOpenDialog, real, 'the picker is the app\'s own again after its one answer');

  // 12-04: right after a start the button is not wired yet, or the page is busy with its first model and the press is lost.
  const late = pageThat({ wiredFrom: 3 });
  assert.equal(await importModelFile(app, late, 'C:\\models\\other.pmx', 3000), true, 'it waits for the button to be wired');
  assert.deepEqual([late.seen.clicks, late.seen.model], [1, file], 'and presses it once, then');
  const busy = pageThat({ takesFrom: 2 });
  assert.equal(await importModelFile(app, busy, 'C:\\models\\other.pmx', 30), true, 'a press that was lost is made again');
  assert.deepEqual([busy.seen.clicks, busy.seen.model], [2, file]);
  assert.equal(dialog.showOpenDialog, real, 'one answer was waiting, not two: the picker is the app\'s own again');

  const never = pageThat({ takesFrom: Infinity });
  assert.equal(await importModelFile(app, never, 'C:\\models\\other.pmx', 30), false, 'never loaded: said, not waited for ever');
  assert.equal(never.seen.clicks, 3, 'three presses');
  assert.equal(dialog.showOpenDialog, real, 'and no answer is left waiting for the user\'s own press');
});

test('the soft layer\'s look scripts start through it and check the profile before anything else', () => {
  for (const name of ['sway', 'eyes', 'press', 'page']) {
    const source = readFileSync(path.join(root, 'scripts', 'dev', `deform-${name}-look.mjs`), 'utf8');
    assert.match(source, /app = await electron\.launch\(lookLaunch\(\{ exe: arg\('--exe', null\), root, env, profile \}\)\);[^\n]*\n\s*await assertOnProfile\(app, profile\);/u, name);
    assert.doesNotMatch(source, /electron\.launch\(\{/u, `${name}: no second way to start`);
  }
  const burst = readFileSync(path.join(root, 'scripts', 'dev', 'deform-burst-look.mjs'), 'utf8'); // the sheet of twelve: its own argument reading, the same start
  assert.match(burst, /const launch = lookLaunch\(\{ exe, root, env, profile \}\);/u);
  assert.match(burst, /app = await electron\.launch\(launch\);\s*\n\s*await assertOnProfile\(app, profile\);/u);
  assert.doesNotMatch(burst, /electron\.launch\(\{/u, 'burst: no second way to start');
});
