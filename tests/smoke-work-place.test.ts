// I-246 fifth shared batch: an edition's block that works in a folder of its own (open's thread folder, which the product makes under
// %PUBLIC%) declares the variable it reads for it in its stand-in (workPlaceVariable); the packaging smoke and the pretrial point it at a
// folder inside their own throw-away folder, so a run (or a run killed halfway) leaves nothing in a shared place. The Claude edition
// declares none and its environment is exactly what it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { CLAUDE_CODE_STAND_IN, checkStandIn } from '../scripts/lib/smoke-stand-in.mjs';
const windowsOnly = { skip: process.platform !== 'win32' && 'Windows only: the pretrial work folder is checked as a Windows absolute path (D:\\ strings)' };

const load = (relative: string) => import(new URL(relative, import.meta.url).href) as Promise<any>;
const helper = await load('../scripts/lib/smoke-isolation.mjs');
const { pretrialEnvironment, pretrialWorkPlace } = await load('../scripts/pretrial/edition-fake.mjs');

const owned = { codexHome: 'owned-home', sentinel: 'owned-missing', claudeHome: 'owned-claude-home', claudePlaceholder: 'owned-placeholder', profile: 'owned-profile', localAppData: 'owned-local', home: 'owned-home-folder' };
const readLogs = () => ({ spawns: [], turns: [] });
const OPEN_LIKE = { agent: 'codex-like', script: 'scripts/editions/x/fake.mjs', marker: '--soft-hearts-fake-codex', reply: ['你好'], readLogs,
  process: 'whole-run', programVariable: 'MUMI_PATH', workPlaceVariable: 'MUMI_WORK_ROOT', pretrial: { script: 'scripts/editions/x/pretrial-fake.mjs', marker: '--soft-hearts-relay-codex' } };

test('the variable\'s name: <NAME>_WORK_ROOT or _WORK_DIR, never one Node, Electron, the app, Codex or Claude reads, never credential-shaped', () => {
  for (const good of ['MUMI_WORK_ROOT', 'OPEN_WORK_DIR', 'A1_WORK_ROOT']) assert.equal(helper.checkedWorkPlaceVariable(good), good);
  for (const bad of ['PATH', 'TEMP', 'PUBLIC', 'USERPROFILE', 'LOCALAPPDATA', 'MUMI_PATH', 'NODE_WORK_ROOT', 'ELECTRON_WORK_ROOT', 'SOFT_WORK_ROOT', 'MMD_WORK_ROOT',
    'CODEX_WORK_ROOT', 'CLAUDE_WORK_ROOT', 'TOKEN_WORK_ROOT', 'MYKEY_WORK_ROOT', 'PROXY_WORK_DIR', 'mumi_work_root', 'X_WORK_ROOT', '', 'A'.repeat(30) + '_WORK_ROOT'])
    assert.throws(() => helper.checkedWorkPlaceVariable(bad), /workPlaceVariable 不行/, bad);
});

test('the smoke\'s child environment: the declared variable names the owned work folder; none declared, the same environment as before', () => {
  const before = helper.childEnvironment({ Path: 'bin' }, owned);
  assert.deepEqual(helper.childEnvironment({ Path: 'bin' }, owned, 'CLAUDE_PATH', null), before, 'the Claude edition: unchanged');
  assert.equal(Object.keys(before).some(key => /_WORK_(?:ROOT|DIR)$/.test(key)), false);
  const child = helper.childEnvironment({ Path: 'bin', MUMI_WORK_ROOT: 'C:\\Users\\Public\\x' }, { ...owned, workPlace: 'owned-work' }, 'MUMI_PATH', 'MUMI_WORK_ROOT');
  assert.equal(child.MUMI_WORK_ROOT, 'owned-work', 'the owned folder, never the caller\'s value');
  assert.equal(child.MUMI_PATH, 'owned-placeholder');
  assert.throws(() => helper.childEnvironment({}, owned, 'MUMI_PATH', 'MUMI_WORK_ROOT'), /Owned child path required: workPlace/);
  assert.throws(() => helper.childEnvironment({}, { ...owned, workPlace: 'w' }, 'MUMI_PATH', 'PUBLIC'), /workPlaceVariable 不行/);
});

test('the stand-in field: checked, carried to the interposer\'s expectations; the Claude Code stand-in has none', () => {
  assert.equal(CLAUDE_CODE_STAND_IN.workPlaceVariable, null);
  assert.equal(checkStandIn(OPEN_LIKE, 'open').workPlaceVariable, 'MUMI_WORK_ROOT');
  assert.equal(checkStandIn({ ...OPEN_LIKE, workPlaceVariable: undefined }, 'open').workPlaceVariable, null);
  for (const bad of ['PUBLIC', 'CODEX_WORK_ROOT', 'NODE_WORK_ROOT', 'SECRET_WORK_ROOT', 42]) assert.throws(() => checkStandIn({ ...OPEN_LIKE, workPlaceVariable: bad }, 'x'), /冒烟用的假程序/, String(bad));
  assert.equal(helper.standInExpectations(checkStandIn(OPEN_LIKE, 'open')).workPlaceVariable, 'MUMI_WORK_ROOT');
  assert.equal('workPlaceVariable' in helper.standInExpectations(null), false);
});

test('the pretrial: the work folder inside the run\'s own folder; the Claude edition\'s environment is the same object', windowsOnly, () => {
  const env = { PATH: 'x', CLAUDE_PATH: 'p' };
  assert.equal(pretrialEnvironment(env, null, 'p'), env);
  assert.equal(pretrialWorkPlace(null, 'D:\\homes\\one\\run'), null);
  const standIn = checkStandIn(OPEN_LIKE, 'open');
  const place = pretrialWorkPlace(standIn, 'D:\\homes\\one\\run');
  assert.equal(place, path.join('D:\\homes\\one\\run', 'work-place'));
  const app = pretrialEnvironment(env, standIn, 'p', place);
  assert.equal(app.MUMI_WORK_ROOT, place);
  assert.equal(app.MUMI_PATH, 'p');
  assert.throws(() => pretrialEnvironment(env, standIn, 'p', null), /工作文件夹/);
  assert.throws(() => pretrialEnvironment(env, standIn, 'p', 'relative\\folder'), /工作文件夹/);
});
