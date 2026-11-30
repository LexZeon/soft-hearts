// soft hearts gem (I-246 step 5): the internal channel on the user's own Antigravity CLI, registered at install time (I-242) by the agy
// that installed the app. At run time the app only looks (`agy mcp list`) and says what it saw; it never runs `agy mcp add` or `remove`,
// whatever it is asked (重新接上 included), and never touches someone else's same-named entry. The stand-in agy here COULD add, change
// and remove entries; the test says it never does (electron/safety/agent-channel/clients/antigravity.ts, plugged in by clients/edition-clients.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { AGY_INSTALLED_CLIENT, AGY_LIST_ARGS, agyListed, agyRegistrationArguments } from '../electron/safety/agent-channel/clients/antigravity';
import { channelClients } from '../electron/safety/agent-channel/clients';
import { channelLinkFor, installedChannelLink, type ChannelLinkRequest } from '../electron/safety/agent-channel/link-slot';
import type { ShimLaunch } from '../electron/safety/agent-channel/setup-text';
import { EDITION } from '../shared/foundation/edition.mjs';

const PRODUCT = EDITION.product;
const APP_DATA = 'D:\\homes\\one\\AppData\\Roaming';
const PROFILE = `${APP_DATA}\\${PRODUCT.profileFolders.stable}`;
const NAME = PRODUCT.channelServers.stable;
const LAUNCH: ShimLaunch = { command: `C:\\apps\\stable\\0.3.0\\${PRODUCT.name}.exe`, args: ['C:\\apps\\stable\\0.3.0\\resources\\agent-channel\\soft-hearts-mcp.mjs', '--profile', PROFILE], env: { ELECTRON_RUN_AS_NODE: '1' } };
const OTHERS = { github: 'npx -y @modelcontextprotocol/server-github' };

/** A stand-in agy that keeps its servers in memory and really adds or removes when asked to. */
function fakeAgy(servers: Record<string, string>) {
  const state = { servers: { ...servers }, calls: [] as string[][] };
  const runner = async (args: readonly string[]) => {
    state.calls.push([...args]);
    if (args[0] === 'mcp' && args[1] === 'list') {
      const lines = Object.entries(state.servers).map(([name, command]) => `${name}: ${command}`);
      return { code: 0, stdout: lines.length ? `Configured MCP servers:\n${lines.join('\n')}\n` : 'No MCP servers configured.\n', stderr: '' };
    }
    if (args[0] === 'mcp' && args[1] === 'add') { const at = args.indexOf('--'); state.servers[args[at - 1]] = args.slice(at + 1).join(' '); return { code: 0, stdout: '', stderr: '' }; }
    if (args[0] === 'mcp' && args[1] === 'remove') { delete state.servers[args[2]]; return { code: 0, stdout: '', stderr: '' }; }
    return { code: 1, stdout: '', stderr: 'unknown command' };
  };
  return { state, runner };
}

function request(runner: ChannelLinkRequest['runner'], extra: Partial<ChannelLinkRequest> = {}): ChannelLinkRequest {
  return { name: NAME, launch: LAUNCH, profileDirectory: PROFILE, appDataDirectory: APP_DATA, force: false, registeredBefore: false, repointPending: false,
    journal: async () => true, runner, env: {}, ...extra };
}

const link = () => installedChannelLink(AGY_INSTALLED_CLIENT);

test('运行期只看不写：不管有没有、是不是旧版本、是不是别人的、点没点"重新接上"，只跑 agy mcp list，agy 的配置原样', async () => {
  const theirs = 'C:\\tools\\my-own-wrapper.exe --stdio';
  for (const servers of [{ ...OTHERS }, { ...OTHERS, [NAME]: 'C:\\old\\soft-hearts-mcp.mjs' }, { ...OTHERS, [NAME]: theirs }, { [`${NAME}-dev`]: 'x' }])
    for (const force of [false, true]) for (const registeredBefore of [false, true]) for (const repointPending of [false, true]) {
      const agy = fakeAgy(servers);
      const result = await link().link(request(agy.runner, { force, registeredBefore, repointPending }));
      const what = `${Object.keys(servers).join('+')} force ${force} before ${registeredBefore} pending ${repointPending}`;
      assert.deepEqual(agy.state.calls, [['mcp', 'list']], `${what}: only the read-only look`);
      assert.deepEqual(agy.state.servers, servers, `${what}: agy's configuration is as it was`);
      assert.equal(result.registers, 'install');
    }
  assert.deepEqual(AGY_LIST_ARGS, ['mcp', 'list']);
});

test('面板照实说接没接上；接上了就说怎么断开（用户自己运行 agy mcp remove）', async () => {
  const there = await link().link(request(fakeAgy({ ...OTHERS, [NAME]: 'x' }).runner));
  assert.equal(there.state, 'linked');
  assert.match(there.message, new RegExp(`agy mcp remove ${NAME}`));
  const gone = await link().link(request(fakeAgy({ ...OTHERS, [`${NAME}-dev`]: 'x' }).runner));
  assert.equal(gone.state, 'removed', 'the development entry is not this one');
  assert.doesNotMatch(gone.message, /mcp remove/);
  const missing = await link().link(request(null));
  assert.equal(missing.state, 'missing');
  const failed = await link().link(request(async () => ({ code: 1, stdout: '', stderr: 'error: unknown command "list"' })));
  assert.equal(failed.state, 'unverified');
  const testProfile = await link().link(request(fakeAgy({ [NAME]: 'x' }).runner, { profileDirectory: 'C:\\Temp\\sh-test-profile' }));
  assert.equal(testProfile.state, 'skipped', 'a test profile never looks at the user\'s agy');
});

test('复制用的条目：agy mcp add 的写法（--env 在名字前，-- 隔开启动命令），和同样内容的 JSON', () => {
  assert.deepEqual(agyRegistrationArguments(LAUNCH, NAME), ['mcp', 'add', '--env', 'ELECTRON_RUN_AS_NODE=1', NAME, '--', LAUNCH.command, ...LAUNCH.args]);
  const setup = AGY_INSTALLED_CLIENT.setup(LAUNCH, NAME);
  assert.ok(setup.claudeCode.startsWith(`agy mcp add --env ELECTRON_RUN_AS_NODE=1 ${NAME} -- "`));
  assert.deepEqual(JSON.parse(setup.desktopConfig), { mcpServers: { [NAME]: { command: LAUNCH.command, args: LAUNCH.args, env: LAUNCH.env } } });
});

test('读 agy mcp list：文字和 JSON 都认；名字要整个词、在行首；出错是"不知道"', () => {
  assert.equal(agyListed(`Configured MCP servers:\n  ${NAME}: C:\\x\\soft-hearts-mcp.mjs\n`, NAME), true);
  assert.equal(agyListed(`✓ ${NAME} (stdio)`, NAME), true);
  assert.equal(agyListed(`${NAME}-dev: x`, NAME), false);
  assert.equal(agyListed(`other: D:\\homes\\one\\AppData\\Roaming\\${NAME}\\x`, NAME), false, 'the name inside a path is not a row');
  assert.equal(agyListed('No MCP servers configured.', NAME), false);
  assert.equal(agyListed('', NAME), false);
  assert.equal(agyListed(JSON.stringify({ mcpServers: { [NAME]: {} } }), NAME), true);
  assert.equal(agyListed(JSON.stringify({ servers: [{ name: 'other' }] }), NAME), false);
  assert.equal(agyListed('error: something failed', NAME), null);
});

test('这一版接哪种：Antigravity 是"安装时接好"的形状，用的就是 agy 这一块', async () => {
  const chosen = channelLinkFor({ id: 'antigravity', program: 'Antigravity 命令行' });
  assert.equal(chosen.mode, 'install');
  const agy = fakeAgy({ [NAME]: 'x' });
  const seen = await chosen.link(request(agy.runner));
  assert.deepEqual(agy.state.calls, [['mcp', 'list']]);
  assert.equal(seen.state, 'linked');
  if (EDITION.id === 'gem') assert.equal(channelLinkFor().mode, 'install');
  const entry = channelClients().find(item => item.agent === 'antigravity');
  assert.ok(entry && 'installed' in entry && entry.installed === AGY_INSTALLED_CLIENT, 'registered in the clients table, not hooked into link-slot.ts');
  const linkedViaTable = await channelLinkFor({ id: 'antigravity', program: 'agy' }).link(request(fakeAgy({ [NAME]: 'x' }).runner));
  assert.match(linkedViaTable.message, new RegExp(`agy mcp remove ${NAME}`), 'the disconnect note comes through linkedNote');
});
