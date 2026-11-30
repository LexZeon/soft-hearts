// soft hearts gem (I-246 step 5): the folder agy works in (electron/brain/chat-slot/antigravity/workspace.ts) and the files it reads: a
// path without the user's name, a base only this user can write, and a session folder that holds exactly the agent file, with both files
// unchanged right before agy starts. A planted or changed file refuses the start: no agy runs, nothing is left behind.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkWorkspace, daclIsPrivate, defaultWorkspaceBase, parseWhoamiSid, secureWorkspaceBase, sweepWorkspace, verifySessionFiles } from '../electron/brain/chat-slot/antigravity/workspace';
import { agyWorld } from './helpers/gem-agy-world';

const temp = (t: test.TestContext) => { const dir = mkdtempSync(path.join(tmpdir(), 'sh-gem-ws-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };
const SID = 'S-1-5-21-1-2-3-1001';

test('工作文件夹的路径：不带用户名、不在主目录；默认是公共文件夹', () => {
  const me = { username: 'one', home: 'D:\\homes\\one' };
  assert.doesNotThrow(() => checkWorkspace('C:\\Users\\Public\\soft-hearts-gem-chat', me));
  assert.throws(() => checkWorkspace('D:\\homes\\one\\x', me), /home/);
  assert.throws(() => checkWorkspace('D:\\work\\one-stuff', me), /names the user/);
  assert.throws(() => checkWorkspace('', me), /not set/);
  assert.equal(defaultWorkspaceBase({}, 'win32'), 'C:\\Users\\Public\\soft-hearts-gem-chat');
  assert.equal(defaultWorkspaceBase({ PUBLIC: 'D:\\Pub' }, 'win32'), 'D:\\Pub\\soft-hearts-gem-chat');
});

test('只有这个用户能写：读回来的权限里只有本人、SYSTEM、管理员，而且断开了继承', () => {
  assert.equal(parseWhoamiSid(`"host\\gene","${SID}"`), SID);
  assert.equal(daclIsPrivate(`D:PAI(A;OICI;FA;;;${SID})(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)`, SID), true);
  assert.equal(daclIsPrivate(`D:AI(A;OICI;FA;;;${SID})`, SID), false, 'inheritance not cut');
  assert.equal(daclIsPrivate(`D:P(A;OICI;FA;;;${SID})(A;OICI;0x1301bf;;;BU)`, SID), false, 'Users can still write');
  assert.equal(daclIsPrivate('D:P(A;OICI;FA;;;SY)', SID), false, 'not the user');
});

test('权限收不住就不起 agy', async t => {
  const base = path.join(temp(t), 'ws');
  const ok = async (stdout = '') => ({ code: 0, stdout });
  await assert.rejects(secureWorkspaceBase(base, { platform: 'win32', run: () => ok('') }), /identified/);
  await assert.rejects(secureWorkspaceBase(base, { platform: 'win32', run: async (file, args) => /whoami/i.test(file) ? ok(`"h\\g","${SID}"`) : args.includes('/setowner') ? { code: 5, stdout: '' } : ok() }), /made ours/);
  await assert.rejects(secureWorkspaceBase(base, { platform: 'win32', tmpdir: path.dirname(base), run: async (file, args) => {
    if (/whoami/i.test(file)) return ok(`"h\\g","${SID}"`);
    if (args.includes('/save')) writeFileSync(args[args.indexOf('/save') + 1], Buffer.from(`D:AI(A;OICI;FA;;;${SID})(A;OICI;FA;;;BU)`, 'utf16le'));
    return ok();
  } }), /still write/);
});

test('真的 whoami 和 icacls（经应用的启动线程）：临时文件夹收成只有本人能写（Windows）', { skip: process.platform !== 'win32' }, async t => {
  const base = path.join(temp(t), 'ws');
  await secureWorkspaceBase(base, {});
  await secureWorkspaceBase(base, {}); // a second time is a no-op
});

test('会话文件夹：多一个文件、被改过、有链接，都拒绝', t => {
  const dir = temp(t);
  const folder = path.join(dir, 's'), agent = path.join(folder, '.agents', 'agents', 'companion.md'), deny = path.join(dir, 'deny.json');
  mkdirSync(path.dirname(agent), { recursive: true });
  writeFileSync(agent, 'A'); writeFileSync(deny, 'D');
  const expected = new Map([['.agents/agents/companion.md', Buffer.from('A')]]), outside = new Map([[deny, Buffer.from('D')]]);
  assert.doesNotThrow(() => verifySessionFiles(folder, expected, outside));
  writeFileSync(path.join(folder, '.agents', 'mcp_config.json'), '{}');
  assert.throws(() => verifySessionFiles(folder, expected, outside), /exactly/);
  rmSync(path.join(folder, '.agents', 'mcp_config.json'));
  writeFileSync(deny, 'changed');
  assert.throws(() => verifySessionFiles(folder, expected, outside), /changed/);
  writeFileSync(deny, 'D');
  writeFileSync(agent, 'B');
  assert.throws(() => verifySessionFiles(folder, expected, outside), /changed/);
  writeFileSync(agent, 'A');
  try { symlinkSync(dir, path.join(folder, 'link'), 'junction'); } catch { return; }
  assert.throws(() => verifySessionFiles(folder, expected, outside), /link/);
});

test('写好之后被人塞了文件或改了拒绝表：不起 agy，文件都清掉', async () => {
  for (const [what, tamper] of [
    ['塞进一份 MCP 配置', (files: { folder: string; settingsFile: string }) => writeFileSync(path.join(files.folder, '.agents', 'mcp_config.json'), '{"mcpServers":{}}')],
    ['拒绝表被改松', (files: { folder: string; settingsFile: string }) => writeFileSync(files.settingsFile, '{"permissions":{"deny":[]}}')],
  ] as const) {
    const world = agyWorld({ afterWrite: tamper });
    try {
      const line = await world.slot.open({ model: '', systemPrompt: '你是 Gene。' });
      const ends: unknown[] = [];
      line.send({ text: '你好' }, { report() {}, answered() {}, delta() {}, toolWanted() {}, end: end => ends.push(end) }, new AbortController().signal);
      assert.equal(ends.length, 1, what);
      assert.equal((ends[0] as { ok: boolean }).ok, false, what);
      assert.equal(world.records().length, 0, `${what}: agy never started`);
      assert.deepEqual(readdirSync(path.join(world.base, 'ws')), [], `${what}: nothing left behind`);
    } finally { await world.dispose(); }
  }
});

test('清扫：只清已经不在的进程留下的会话文件，不碰正在跑的、不碰别的东西', t => {
  const base = temp(t);
  for (const name of ['s-111-abc', 's-222-def', 'deny-111-aa11.json', 'deny-222-bb22.json', 'keep-me.txt', `s-${process.pid}-own`]) {
    if (name.endsWith('.json') || name.endsWith('.txt')) writeFileSync(path.join(base, name), 'x'); else mkdirSync(path.join(base, name));
  }
  assert.equal(sweepWorkspace(base, pid => pid === 222), 2);
  assert.deepEqual(readdirSync(base).sort(), ['deny-222-bb22.json', 'keep-me.txt', 's-222-def', `s-${process.pid}-own`].sort());
  assert.equal(sweepWorkspace(path.join(base, 'missing')), 0);
  assert.ok(existsSync(path.join(base, 'keep-me.txt')));
});
