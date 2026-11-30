// soft hearts open (I-246 step 7): the internal channel and the user's Codex, the 'install' shape (electron/safety/agent-channel/
// clients/codex.ts on link-slot.ts installedChannelLink). At run time the app only looks (`codex mcp list --json`, read-only) and offers
// the commands to copy; it never runs `codex mcp add` or `remove`, never writes a file, whatever it is asked (重新接上 included).
import assert from 'node:assert/strict';
import test from 'node:test';
import { channelLinkFor, installedChannelLink, type ChannelLinkRequest } from '../electron/safety/agent-channel/link-slot';
import { CODEX_INSTALLED_CLIENT, codexConfigSnippet, codexListNames, codexRegistrationArguments, codexRemoveLine, codexSetupLine } from '../electron/safety/agent-channel/clients/codex';
import type { ShimLaunch } from '../electron/safety/agent-channel/setup-text';
import { EDITION, SLOT_AGENTS } from '../shared/foundation/edition.mjs';

const APP_DATA = 'D:\\homes\\one\\AppData\\Roaming';
const PROFILE = `${APP_DATA}\\${EDITION.product.profileFolders.stable}`;
const NAME = EDITION.product.channelServers.stable;
const LAUNCH: ShimLaunch = { command: 'C:\\apps\\open\\soft hearts open.exe', args: ['C:\\apps\\open\\resources\\soft-hearts-mcp.mjs', '--profile', PROFILE], env: { ELECTRON_RUN_AS_NODE: '1' } };
const WARNING = 'WARNING: proceeding, even though we could not create PATH aliases: Refusing to create helper binaries under temporary dir "C:\\x" (codex_home: AbsolutePathBuf("C:\\x"))';
/** `codex mcp list --json` of codex-cli 0.167.0-alpha.3.2 (its real shape, measured locally in an empty CODEX_HOME). */
const listOutput = (servers: { name: string; enabled?: boolean }[]) => JSON.stringify(servers.map(server => ({ name: server.name, enabled: server.enabled ?? true, disabled_reason: null,
  transport: { type: 'stdio', command: 'node', args: ['x.mjs'], env: { SECRET_TOKEN: 'do-not-keep' }, env_vars: [], cwd: null }, startup_timeout_sec: null, tool_timeout_sec: null, auth_status: 'unsupported' })), null, 2);

function request(runner: ChannelLinkRequest['runner'], extra: Partial<ChannelLinkRequest> = {}): ChannelLinkRequest {
  return { name: NAME, launch: LAUNCH, profileDirectory: PROFILE, appDataDirectory: APP_DATA, force: false, registeredBefore: false, repointPending: false,
    journal: async () => true, runner, env: {}, ...extra };
}

test('这一版的通道插口接的是 Codex，形状是"安装时登记"', () => {
  assert.equal(SLOT_AGENTS.channel.id, 'codex');
  const link = channelLinkFor();
  assert.equal(link.mode, 'install');
  assert.equal(link.setup(LAUNCH, NAME).claudeCode, codexSetupLine(LAUNCH, NAME), 'the Codex entry, not the generic one');
});

test('运行期只看不写：不管是第一次、重新接上、以前登记过还是改指向没做完，只跑那一条只读的 codex mcp list --json', async () => {
  for (const extra of [{}, { force: true }, { registeredBefore: true }, { repointPending: true }, { force: true, registeredBefore: true, repointPending: true }] as Partial<ChannelLinkRequest>[]) {
    for (const state of [[], [{ name: NAME }], [{ name: NAME, enabled: false }], [{ name: 'github' }]] as { name: string; enabled?: boolean }[][]) {
      const ran: string[][] = [];
      const files = { readFile: async () => { throw new Error('no file is read'); } };
      const result = await installedChannelLink(CODEX_INSTALLED_CLIENT, files).link(request(async args => { ran.push([...args]); return { code: 0, stdout: listOutput(state), stderr: WARNING }; }, extra));
      assert.deepEqual(ran, [['mcp', 'list', '--json']], JSON.stringify(extra));
      assert.equal(result.registers, 'install');
      assert.equal(result.state, state.some(server => server.name === NAME && server.enabled !== false) ? 'linked' : 'removed', JSON.stringify(state));
      assert.doesNotMatch(result.message, /do-not-keep/);
    }
  }
});

test('看不出、找不到、测试配置：照实说，不去改', async () => {
  const link = installedChannelLink(CODEX_INSTALLED_CLIENT);
  assert.equal((await link.link(request(async () => ({ code: 0, stdout: 'Usage: codex mcp ...', stderr: '' })))).state, 'unverified');
  assert.equal((await link.link(request(async () => ({ code: 1, stdout: '', stderr: 'Error: config' })))).state, 'unverified');
  assert.equal((await link.link(request(null))).state, 'missing');
  assert.equal((await link.link(request(async () => { throw new Error('ran'); }, { profileDirectory: 'C:\\temp\\test-profile' }))).state, 'skipped');
});

test('读列表：只认名字（警告行夹在前后也读得出），停用的不算接上；别的条目里的内容不留', () => {
  assert.equal(codexListNames(`${WARNING}\n${listOutput([{ name: NAME }])}`, NAME), true);
  assert.equal(codexListNames(`${listOutput([{ name: 'github' }])}\n${WARNING} [x]`, NAME), false);
  assert.equal(codexListNames(listOutput([{ name: NAME, enabled: false }]), NAME), false);
  assert.equal(codexListNames('[]', NAME), false);
  assert.equal(codexListNames('no list here', NAME), null);
  assert.equal(codexListNames('[1, 2]', NAME), null);
});

test('给复制的条目：codex mcp add 的一行、config.toml 的一段，都写着怎么断开', () => {
  assert.deepEqual(codexRegistrationArguments(LAUNCH, NAME), ['mcp', 'add', '--env', 'ELECTRON_RUN_AS_NODE=1', NAME, '--', LAUNCH.command, ...LAUNCH.args]);
  assert.match(codexSetupLine(LAUNCH, NAME), /^codex mcp add --env ELECTRON_RUN_AS_NODE=1 soft-hearts-open -- "C:\\apps\\open\\soft hearts open.exe" /);
  assert.equal(codexRemoveLine(NAME), `codex mcp remove ${NAME}`);
  const snippet = codexConfigSnippet(LAUNCH, NAME);
  assert.match(snippet, /断开：codex mcp remove soft-hearts-open/);
  assert.match(snippet, /^\[mcp_servers\."soft-hearts-open"\]$/m);
  assert.match(snippet, /^env = \{ "ELECTRON_RUN_AS_NODE" = "1" \}$/m);
});
