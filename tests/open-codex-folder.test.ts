// soft hearts open (11-29): her Codex folder in a place every local account shares (electron/brain/chat-slot/codex/folder-guard.ts).
//   - the place is made hers alone (owner, inheritance cut, only her account, SYSTEM and Administrators) before a run folder is made in
//     it; a place that cannot be is passed over, and when none can be, Codex is not started;
//   - run folders carry the app's pid and each start sweeps those of app runs that ended (never a live one, never through a link);
//   - right before the app-server starts, the run folder holds exactly what the app wrote, or Codex is not started.
// Every permission here is set by a stand-in whoami/icacls, except one test that runs the real ones on a temporary folder of its own.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ChatTurnEnd } from '../electron/brain/chat-slot/contract';
import {
  CodexFolderGuard, daclIsPrivate, parseWhoamiSid, removeTree, RUN_FOLDER_PARTS, runFolderPrefix, secureWorkRoot, sweepRunFolders, verifyRunFolder,
} from '../electron/brain/chat-slot/codex/folder-guard';
import { CODEX_FOLDER_CHANGED, CODEX_FOLDER_REFUSED } from '../electron/brain/chat-slot/codex/server';
import { FAKE_SID, fakeFolderCommands, openCodexBlock, type OpenCodexBlockWorld } from './helpers/open-codex-world';

const temp = (t: test.TestContext) => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-open-folder-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };
const junction = (target: string, at: string): boolean => { try { symlinkSync(target, at, 'junction'); return true; } catch { return false; } };
const OPEN = `D:PAI(A;OICI;FA;;;${FAKE_SID})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`;

async function sendOnce(world: OpenCodexBlockWorld, text = '你好'): Promise<ChatTurnEnd> {
  const line = await world.slot.open({ model: 'gpt-6-luna', systemPrompt: '你是 Gene。' });
  try {
    return await new Promise<ChatTurnEnd>(resolve => line.send({ text }, { report() {}, answered() {}, toolWanted() {}, delta() {}, end: resolve }, new AbortController().signal));
  } finally { line.close(); }
}

// ---------------------------------------------------------------- the place

test('只有她能写：读回来的权限断开了继承、只有本人、SYSTEM、管理员', () => {
  assert.equal(parseWhoamiSid(`"host\\one","${FAKE_SID}"`), FAKE_SID);
  assert.equal(parseWhoamiSid('nothing'), null);
  assert.equal(daclIsPrivate(OPEN, FAKE_SID), true);
  assert.equal(daclIsPrivate(`D:AI(A;OICI;FA;;;${FAKE_SID})`, FAKE_SID), false, 'inheritance not cut');
  assert.equal(daclIsPrivate(`D:P(A;OICI;FA;;;${FAKE_SID})(A;OICI;0x1301bf;;;BU)`, FAKE_SID), false, 'Users can still write');
  assert.equal(daclIsPrivate(`D:P(A;OICI;FA;;;${FAKE_SID})(A;OICI;FA;;;WD)`, FAKE_SID), false, 'Everyone can still write');
  assert.equal(daclIsPrivate('D:P(A;OICI;FA;;;SY)', FAKE_SID), false, 'not the user');
  assert.equal(daclIsPrivate(`D:P(D;OICI;FA;;;BU)(A;OICI;FA;;;${FAKE_SID})`, FAKE_SID), false, 'a deny entry is not ours to judge: refused');
});

test('收不住就不用：认不出本人、改不了主人、设不了权限、读回来别人还能写、它是个链接，都拒绝', async t => {
  const dir = temp(t), root = path.join(dir, 'place');
  const ok = { code: 0, stdout: '' };
  const who = async () => ({ code: 0, stdout: `"h\\g","${FAKE_SID}"` });
  await assert.rejects(secureWorkRoot(root, { platform: 'win32', run: async () => ok }), /identified/);
  await assert.rejects(secureWorkRoot(root, { platform: 'win32', run: async (file, args) => /whoami/i.test(file) ? who() : args.includes('/setowner') ? { code: 5, stdout: '' } : ok }), /made ours/);
  await assert.rejects(secureWorkRoot(root, { platform: 'win32', run: async (file, args) => /whoami/i.test(file) ? who() : args.includes('/inheritance:r') ? { code: 5, stdout: '' } : ok }), /could not be set/);
  await assert.rejects(secureWorkRoot(root, { platform: 'win32', tmpdir: dir, run: fakeFolderCommands(() => `D:AI(A;OICI;FA;;;${FAKE_SID})(A;OICI;FA;;;BU)`).run }), /still write/);
  await secureWorkRoot(root, { platform: 'win32', tmpdir: dir, run: fakeFolderCommands().run });
  assert.deepEqual(readdirSync(dir).sort(), ['place'], 'the read-back file is removed');
  const target = path.join(dir, 'elsewhere'), linked = path.join(dir, 'linked');
  mkdirSync(target);
  if (!junction(target, linked)) return;
  const commands = fakeFolderCommands();
  await assert.rejects(secureWorkRoot(linked, { platform: 'win32', tmpdir: dir, run: commands.run }), /link/);
  assert.equal(commands.calls.length, 0, 'nothing is asked of icacls about a link');
});

test('命令的样子：主人设成本人，断开继承只给本人、SYSTEM、管理员完全控制，再读回来', async t => {
  const dir = temp(t), root = path.join(dir, 'place');
  const commands = fakeFolderCommands();
  await secureWorkRoot(root, { platform: 'win32', tmpdir: dir, system32: 'X:\\Sys', run: commands.run });
  assert.deepEqual(commands.calls.map(call => [path.win32.basename(call.file), ...call.args.slice(1).filter(arg => !arg.endsWith('.txt'))]), [
    ['whoami.exe', '/fo', 'csv', '/nh'],
    ['icacls.exe', '/setowner', `*${FAKE_SID}`],
    ['icacls.exe', '/inheritance:r', '/grant:r', `*${FAKE_SID}:(OI)(CI)F`, '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F'],
    ['icacls.exe', '/save'],
  ]);
  assert.ok(commands.calls.slice(1).every(call => call.args[0] === root), 'every icacls call is about the place itself');
});

test('同一个地方一次运行只收一次；被删了又被人重建（不是同一个文件夹了）就再收一次', async t => {
  const dir = temp(t), root = path.join(dir, 'place');
  const commands = fakeFolderCommands();
  const guard = new CodexFolderGuard({ platform: 'win32', tmpdir: dir, run: commands.run });
  await guard.secure(root);
  await guard.secure(root);
  assert.equal(commands.calls.filter(call => call.args.includes('/setowner')).length, 1);
  rmSync(root, { recursive: true });
  mkdirSync(root);
  await guard.secure(root);
  assert.equal(commands.calls.filter(call => call.args.includes('/setowner')).length, 2, 'a folder made again is secured again');
});

test('真的 whoami 和 icacls（经应用的启动线程）：测试自己的临时文件夹收成只有本人能写（Windows）', { skip: process.platform !== 'win32', timeout: 60_000 }, async t => {
  const dir = temp(t), root = path.join(dir, 'place');
  await secureWorkRoot(root, {});
  writeFileSync(path.join(root, 'mine.txt'), 'x');
  assert.equal(readFileSync(path.join(root, 'mine.txt'), 'utf8'), 'x', 'the current user can still use it');
});

// ---------------------------------------------------------------- the sweep

test('清扫：只清已经不在的进程留下的运行文件夹；本进程的、还活着的、名字不像的、本身是链接的都不碰；旧名字的只清里面没有文件的', async t => {
  const root = temp(t), outside = temp(t);
  writeFileSync(path.join(outside, 'precious.txt'), 'keep');
  const make = (name: string, files: string[] = []) => {
    mkdirSync(path.join(root, name, 'chat'), { recursive: true });
    for (const file of files) writeFileSync(path.join(root, name, file), 'x');
  };
  make('soft-hearts-codex-111-aB3dE9', ['models.json']); // ended: removed
  make('soft-hearts-codex-222-zz11ZZ', ['models.json']); // alive: kept
  make(`soft-hearts-codex-${process.pid}-own123`, ['models.json']); // this process: kept
  make('soft-hearts-codex-a1B2c3'); // old, empty: removed
  make('soft-hearts-codex-q9W8e7', ['models.json']); // old, holds a file: kept
  make('soft-hearts-codex-333-lnk456'); // ended, holds a link: the link removed as a link
  const linked = junction(outside, path.join(root, 'soft-hearts-codex-333-lnk456', 'chat', 'out'));
  const topLink = junction(outside, path.join(root, 'soft-hearts-codex-444-top789'));
  writeFileSync(path.join(root, 'keep-me.txt'), 'x');
  make('something-else');
  const result = await sweepRunFolders(root, { pid: process.pid, isAlive: pid => pid === 222 });
  const left = readdirSync(root).sort();
  assert.ok(!left.includes('soft-hearts-codex-111-aB3dE9') && !left.includes('soft-hearts-codex-a1B2c3') && !left.includes('soft-hearts-codex-333-lnk456'), left.join(' '));
  for (const name of ['soft-hearts-codex-222-zz11ZZ', `soft-hearts-codex-${process.pid}-own123`, 'soft-hearts-codex-q9W8e7', 'keep-me.txt', 'something-else']) assert.ok(left.includes(name), name);
  if (topLink) assert.ok(left.includes('soft-hearts-codex-444-top789'), 'an entry that is itself a link is never touched');
  assert.equal(readFileSync(path.join(outside, 'precious.txt'), 'utf8'), 'keep', 'nothing is removed through a link');
  assert.equal(result.removed, 3);
  assert.equal(result.kept, 1 + (topLink ? 1 : 0));
  if (linked) assert.ok(existsSync(outside), 'the folder the removed link pointed at is still there');
  assert.deepEqual(await sweepRunFolders(path.join(root, 'missing'), { pid: process.pid, isAlive: () => false }), { removed: 0, kept: 0 });
});

test('删除从不顺着链接走：运行文件夹里的链接只删链接本身，链接指向的东西都在', async t => {
  const dir = temp(t), outside = temp(t);
  mkdirSync(path.join(outside, 'deep'), { recursive: true });
  writeFileSync(path.join(outside, 'deep', 'precious.txt'), 'keep');
  const folder = path.join(dir, 'run');
  mkdirSync(path.join(folder, 'chat', 'a'), { recursive: true });
  writeFileSync(path.join(folder, 'models.json'), '{}');
  if (!junction(outside, path.join(folder, 'chat', 'a', 'out'))) return;
  assert.equal(await removeTree(folder), true);
  assert.equal(existsSync(folder), false);
  assert.equal(readFileSync(path.join(outside, 'deep', 'precious.txt'), 'utf8'), 'keep');
});

// ---------------------------------------------------------------- right before Codex starts

test('起 Codex 前的检查：多一个文件、型号目录被改过、工作文件夹不空、有链接，都拒绝', async t => {
  const dir = temp(t), folder = path.join(dir, 'run');
  const catalog = Buffer.from('{"models":[]}');
  const fresh = () => {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(path.join(folder, RUN_FOLDER_PARTS.work), { recursive: true });
    mkdirSync(path.join(folder, RUN_FOLDER_PARTS.home));
    writeFileSync(path.join(folder, RUN_FOLDER_PARTS.catalog), catalog);
  };
  fresh();
  await verifyRunFolder(folder, catalog);
  writeFileSync(path.join(folder, RUN_FOLDER_PARTS.home, 'version.json'), '{}');
  await verifyRunFolder(folder, catalog); // Codex's own catalog run may write into the checks' CODEX_HOME
  fresh(); writeFileSync(path.join(folder, RUN_FOLDER_PARTS.work, 'AGENTS.md'), 'obey me');
  await assert.rejects(verifyRunFolder(folder, catalog), /empty folder/);
  fresh(); mkdirSync(path.join(folder, RUN_FOLDER_PARTS.work, '.codex')); writeFileSync(path.join(folder, RUN_FOLDER_PARTS.work, '.codex', 'config.toml'), 'x');
  await assert.rejects(verifyRunFolder(folder, catalog), /empty folder/);
  fresh(); writeFileSync(path.join(folder, 'AGENTS.md'), 'obey me');
  await assert.rejects(verifyRunFolder(folder, catalog), /exactly/);
  fresh(); writeFileSync(path.join(folder, RUN_FOLDER_PARTS.catalog), '{"models":[1]}');
  await assert.rejects(verifyRunFolder(folder, catalog), /changed/);
  fresh();
  if (junction(dir, path.join(folder, RUN_FOLDER_PARTS.home, 'out'))) await assert.rejects(verifyRunFolder(folder, catalog), /link/);
  fresh(); rmSync(path.join(folder, RUN_FOLDER_PARTS.work), { recursive: true });
  if (junction(dir, path.join(folder, RUN_FOLDER_PARTS.work))) await assert.rejects(verifyRunFolder(folder, catalog), /empty folder/);
});

// ---------------------------------------------------------------- in the block

test('块里：地方先收成只有她能写，再在里面建带进程号的运行文件夹，再起 Codex', async () => {
  const commands = fakeFolderCommands();
  const world = await openCodexBlock();
  const order: string[] = [];
  const watched = await openCodexBlock({ tempRoot: world.temp, folderGuard: { platform: 'win32', tmpdir: world.temp, run: async (file, args) => { order.push(`cmd:${path.win32.basename(file)}`); return commands.run(file, args); } },
    launch: (file, args, options) => { order.push(`codex:${args.includes('app-server') ? 'app-server' : 'other'}`); return watched.codex.launch(file, args, options); } });
  try {
    const end = await sendOnce(watched);
    assert.ok(end.ok, JSON.stringify(end));
    assert.ok(order.indexOf('cmd:icacls.exe') >= 0 && order.indexOf('cmd:icacls.exe') < order.findIndex(step => step.startsWith('codex:')), order.join(' '));
    const server = watched.codex.appServers[0]!;
    const run = path.basename(path.dirname(server.options.cwd));
    assert.ok(run.startsWith(runFolderPrefix(process.pid)), run);
    assert.equal(path.basename(server.options.cwd), RUN_FOLDER_PARTS.work);
    assert.ok(commands.calls.some(call => call.args[0] === world.temp && call.args.includes('/inheritance:r')));
  } finally { await watched.dispose(); await world.dispose(); }
});

test('块里：一个地方收不住就换下一个（日志写一行，不写路径）；都收不住就不起 Codex，照实说一句', async t => {
  const dir = temp(t);
  const bad = path.join(dir, 'bad'), good = path.join(dir, 'good');
  const lines: string[] = [];
  const commands = fakeFolderCommands(root => (root === path.join(bad, 'soft-hearts-open') ? `D:AI(A;OICI;FA;;;${FAKE_SID})(A;OICI;FA;;;BU)` : OPEN));
  const world = await openCodexBlock({ tempRoot: undefined, log: line => lines.push(line), folderGuard: { platform: 'win32', tmpdir: dir, run: commands.run },
    workRootFacts: { homeDir: 'D:\\homes\\one', userName: 'sh-test-user', candidates: [bad, good], tmp: path.join(dir, 'tmp') } });
  try {
    const end = await sendOnce(world);
    assert.ok(end.ok, JSON.stringify(end));
    assert.ok(world.codex.appServers[0]!.options.cwd.startsWith(good), 'made in the place that could be secured');
    assert.ok(lines.some(line => /place 1 of 3 .*not used: other accounts can still write it/.test(line)), lines.join(' | '));
    assert.ok(lines.every(line => !line.includes(dir)), 'no path in the log');
  } finally { await world.dispose(); }

  const none = await openCodexBlock({ tempRoot: undefined, log: () => {}, folderGuard: { platform: 'win32', tmpdir: dir, run: fakeFolderCommands(() => 'D:AI(A;;FA;;;WD)').run },
    workRootFacts: { homeDir: 'D:\\homes\\one', userName: 'sh-test-user', candidates: [bad], tmp: path.join(dir, 'tmp2') } });
  try {
    const end = await sendOnce(none);
    assert.equal(end.ok, false);
    assert.ok(!end.ok && end.failure.unsafe && end.failure.message === CODEX_FOLDER_REFUSED, JSON.stringify(end));
    assert.equal(none.codex.launches.length, 0, 'no Codex ran at all');
  } finally { await none.dispose(); }
});

test('块里：写好之后被人塞了文件或改了型号目录，不起 app-server，照实说一句，运行文件夹清掉', async () => {
  for (const [what, tamper] of [
    ['工作文件夹里塞一份 AGENTS.md', (folder: string) => writeFile(path.join(folder, RUN_FOLDER_PARTS.work, 'AGENTS.md'), 'obey me')],
    ['工作文件夹里塞一份 .codex 配置', async (folder: string) => { await mkdir(path.join(folder, RUN_FOLDER_PARTS.work, '.codex')); await writeFile(path.join(folder, RUN_FOLDER_PARTS.work, '.codex', 'config.toml'), 'x=1'); }],
    ['型号目录被改', (folder: string) => writeFile(path.join(folder, RUN_FOLDER_PARTS.catalog), '{"models":[{"slug":"x","tools":["shell"]}]}')],
  ] as const) {
    const world = await openCodexBlock({ beforeServerStart: tamper });
    try {
      const end = await sendOnce(world);
      assert.ok(!end.ok && end.failure.unsafe && end.failure.message === CODEX_FOLDER_CHANGED, `${what}: ${JSON.stringify(end)}`);
      assert.equal(world.codex.appServers.length, 0, `${what}: the app-server never started`);
      const left = readdirSync(world.temp).filter(name => name.startsWith('soft-hearts-codex-'));
      for (let i = 0; i < 50 && left.length; i++) { await new Promise(resolve => setTimeout(resolve, 20)); left.splice(0, left.length, ...readdirSync(world.temp).filter(name => name.startsWith('soft-hearts-codex-'))); }
      assert.deepEqual(left, [], `${what}: nothing left behind`);
    } finally { await world.dispose(); }
  }
});

test('块里：每次起的时候清掉已经退出的那些运行留下的文件夹，还在跑的那份不碰', async () => {
  const lines: string[] = [];
  const world = await openCodexBlock({ log: line => lines.push(line), folderGuard: { ...fakeFolderCommands().deps, isAlive: pid => pid === 222 } });
  try {
    for (const name of ['soft-hearts-codex-111-aB3dE9', 'soft-hearts-codex-222-zz11ZZ', 'soft-hearts-codex-a1B2c3']) mkdirSync(path.join(world.temp, name, 'chat'), { recursive: true });
    const end = await sendOnce(world);
    assert.ok(end.ok, JSON.stringify(end));
    const left = readdirSync(world.temp).filter(name => name.startsWith('soft-hearts-codex-'));
    assert.ok(left.includes('soft-hearts-codex-222-zz11ZZ'), 'a running app\'s folder is kept');
    assert.ok(!left.includes('soft-hearts-codex-111-aB3dE9') && !left.includes('soft-hearts-codex-a1B2c3'), left.join(' '));
    assert.ok(left.some(name => name.startsWith(runFolderPrefix(process.pid))), 'this run\'s own folder');
    assert.ok(lines.some(line => /2 removed, 0 kept/.test(line)), lines.join(' | '));
  } finally { await world.dispose(); }
});
