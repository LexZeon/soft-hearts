// I-246 step 3: the channel's link slot (electron/safety/agent-channel/link-slot.ts) and its contract, run against each shape:
//   'self'     the Claude edition's own block (claude-code-link.ts: registers once while 三方互通 is on, re-points its own entry);
//   'install'  an agent that registered the channel when it installed the app (I-242): the app only looks, never writes.
// The agent is a fake `claude` that reads and writes one temporary JSON file (tests/fixtures/fake-claude-mcp.mjs), so the shape under
// test COULD register, change or remove anything; the contract says what it may do. Never the user's real configuration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLAUDE_CODE_CHANNEL_LINK, listedInClaudeCode, spawnClaudeRunner, spareName } from '../electron/safety/agent-channel/claude-code-link';
import { channelClients, type ChannelClientEntry } from '../electron/safety/agent-channel/clients';
import { EDITION_CHANNEL_CLIENTS } from '../electron/safety/agent-channel/clients/edition-clients';
import { channelLinkFor, genericInstalledClient, installedChannelLink, READ_ONLY_CHANNEL_FILES, setupProgramWord, type ChannelLink, type ChannelLinkFiles, type ChannelLinkRequest, type InstalledClient } from '../electron/safety/agent-channel/link-slot';
import { agentServerName, registrationArguments, type ShimLaunch } from '../electron/safety/agent-channel/setup-text';
import { EDITION, isDevelopmentProfile, parseEdition } from '../shared/foundation/edition.mjs';
import { skipUnlessClaudeCode, skipUnlessClaudeEdition } from './helpers/edition-skips';
const windowsOnly = { skip: process.platform !== 'win32' && 'Windows only: the link slot is exercised with Windows paths (C:\\ install and AppData profile)' };

/** I-246 step 4: the product's names come from the edition file (scripts/dev/edition-literals.mjs). */
const PRODUCT = EDITION.product;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fakeClaude = path.join(root, 'tests/fixtures/fake-claude-mcp.mjs');
const APP_DATA = 'C:\\Users\\me\\AppData\\Roaming';
const PROFILE = `${APP_DATA}\\${PRODUCT.profileFolders.stable}`;
const NAME = `${PRODUCT.channelServers.stable}`, SPARE = spareName(NAME);
const install = (version: string): ShimLaunch => ({ command: `C:\\apps\\stable\\${version}\\${PRODUCT.name}.exe`,
  args: [`C:\\apps\\stable\\${version}\\resources\\agent-channel\\soft-hearts-mcp.mjs`, '--profile', PROFILE], env: { ELECTRON_RUN_AS_NODE: '1' } });
const OLD = install('0.2.1-aaaa1111'), NEW = install('0.2.2-bbbb2222');
const line = (launch: ShimLaunch) => [launch.command, ...launch.args].join(' ');
const OTHERS = { github: 'npx -y @modelcontextprotocol/server-github', notes: 'C:\\tools\\notes-server.exe --stdio' };

interface FakeState { servers: string[]; commands: Record<string, string>; calls: string[][] }

async function agent(t: test.TestContext, servers: Record<string, string>) {
  const dir = await mkdtemp(path.join(tmpdir(), 'sh-link-slot-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const file = path.join(dir, 'state.json');
  await writeFile(file, JSON.stringify({ servers: Object.keys(servers), commands: servers, calls: [] }));
  const runner = spawnClaudeRunner(process.execPath, { ...process.env, FAKE_CLAUDE_STATE: file }, [fakeClaude]);
  const read = async () => JSON.parse(await readFile(file, 'utf8')) as FakeState;
  return { runner, read, dir };
}

/** A file port that reads, and records every attempt to write (the 'install' shape must never make one). */
function trappedFiles() {
  const writes: string[] = [];
  const trap = (what: string) => async (file: string) => { writes.push(`${what} ${file}`); };
  const files = { readFile: (file: string) => readFile(file, 'utf8'), writeFile: trap('write'), appendFile: trap('append'), rename: trap('rename'),
    rm: trap('rm'), unlink: trap('unlink'), mkdir: trap('mkdir'), copyFile: trap('copy') };
  return { files: files as ChannelLinkFiles, writes };
}

const LIST = ['mcp', 'list'] as const;
/** An agent like Claude Code in every way, except that its edition registered the channel at install time. */
function installClient(configFile?: string): InstalledClient {
  return { program: 'Aria Shell', listArgs: [...LIST], listed: (stdout, name) => listedInClaudeCode(stdout, name),
    ...(configFile ? { configFile: { path: configFile, listed: (text: string, name: string) => { try { return Object.hasOwn(JSON.parse(text).mcpServers ?? {}, name); } catch { return null; } } } } : {}),
    setup: (launch, name) => ({ claudeCode: `aria mcp add ${name} -- ${line(launch)}`, desktopConfig: JSON.stringify({ mcpServers: { [name]: launch } }) }) };
}

function request(runner: ChannelLinkRequest['runner'], extra: Partial<ChannelLinkRequest> = {}): ChannelLinkRequest {
  const marks: boolean[] = [];
  return { name: NAME, launch: NEW, profileDirectory: PROFILE, appDataDirectory: APP_DATA, force: false, registeredBefore: false,
    repointPending: false, journal: async pending => { marks.push(pending); return true; }, runner, env: {}, ...extra };
}

/** The entries that are this profile's channel (any version, any name). */
const ours = (state: FakeState) => state.servers.filter(name => state.commands[name]?.includes(`soft-hearts-mcp.mjs --profile ${PROFILE}`));
/** The user's other entries, exactly as they were. */
function othersUntouched(state: FakeState): void {
  for (const [name, command] of Object.entries(OTHERS)) assert.equal(state.commands[name], command, `${name} is someone else's`);
}

const SHAPES: { shape: string; slot: () => ChannelLink; writes: boolean }[] = [
  { shape: 'self (the Claude edition)', slot: () => CLAUDE_CODE_CHANNEL_LINK, writes: true },
  { shape: 'install (I-242)', slot: () => installedChannelLink(installClient()), writes: false },
];

for (const { shape, slot, writes } of SHAPES) {
  test(`contract, ${shape}: only this one channel is registered, under its own name, and nothing else is touched`, windowsOnly, async t => {
    // Nothing yet.
    const fresh = await agent(t, { ...OTHERS });
    await slot().link(request(fresh.runner));
    let state = await fresh.read();
    othersUntouched(state);
    assert.deepEqual(ours(state), writes ? [NAME] : [], 'at most one entry for this channel');
    // This profile's own entry on the previous version (an update), or a re-point cut off with the spare left behind.
    for (const servers of [{ ...OTHERS, [NAME]: line(OLD) }, { ...OTHERS, [SPARE]: line(NEW) }]) {
      const before = await agent(t, servers);
      await slot().link(request(before.runner, { registeredBefore: true, repointPending: SPARE in servers }));
      state = await before.read();
      othersUntouched(state);
      if (writes) {
        assert.deepEqual(ours(state), [NAME], 'one entry, under the real name: the spare is gone');
        assert.equal(state.commands[NAME], line(NEW));
      } else assert.deepEqual(state.servers.sort(), Object.keys(servers).sort(), 'the install shape changed nothing');
    }
  });

  test(`contract, ${shape}: a same-named entry someone else made is never changed or removed by itself`, async t => {
    const theirs = 'C:\\Users\\me\\tools\\my-own-soft-hearts-wrapper.exe --stdio';
    for (const registeredBefore of [false, true]) for (const repointPending of [false, true]) {
      const user = await agent(t, { ...OTHERS, [NAME]: theirs });
      const result = await slot().link(request(user.runner, { registeredBefore, repointPending }));
      const state = await user.read();
      othersUntouched(state);
      assert.equal(state.commands[NAME], theirs, `registeredBefore ${registeredBefore}, pending ${repointPending}: their entry stays (${result.state})`);
      assert.ok(!state.servers.includes(SPARE), 'and no spare is left beside it');
      assert.ok(!state.calls.some(args => args[1] === 'remove' && args[2] === NAME), 'never removed');
    }
  });
}

test('contract, install: at run time it runs only its read-only look and writes no file, whatever it is asked', windowsOnly, async t => {
  const config = path.join(await mkdtemp(path.join(tmpdir(), 'sh-link-config-')), 'agent-config.json');
  t.after(() => rm(path.dirname(config), { recursive: true, force: true }));
  await writeFile(config, JSON.stringify({ mcpServers: {} }));
  for (const servers of [{ ...OTHERS }, { ...OTHERS, [NAME]: line(OLD) }, { ...OTHERS, [NAME]: line(NEW) }, { [SPARE]: line(NEW) }])
    for (const force of [false, true]) for (const registeredBefore of [false, true]) for (const repointPending of [false, true])
      for (const client of [installClient(), installClient(config), { ...installClient(config), listArgs: null }]) {
        const user = await agent(t, servers);
        const { files, writes } = trappedFiles();
        const marks: boolean[] = [];
        const result = await installedChannelLink(client, files).link(request(user.runner,
          { force, registeredBefore, repointPending, journal: async pending => { marks.push(pending); return true; } }));
        const state = await user.read();
        const what = `${Object.keys(servers).join('+')} force ${force} before ${registeredBefore} pending ${repointPending} list ${!!client.listArgs}`;
        assert.deepEqual(state.calls.filter(args => args.join(' ') !== LIST.join(' ')), [], `${what}: nothing but the look was run`);
        assert.deepEqual(writes, [], `${what}: no file was written`);
        assert.deepEqual(state.commands, servers, `${what}: the agent's configuration is as it was`);
        assert.deepEqual(marks, [], `${what}: no re-point was started`);
        assert.equal(result.registers, 'install');
        assert.ok(['linked', 'removed', 'unverified'].includes(result.state), `${what}: ${result.state}`);
      }
  assert.equal(JSON.parse(await readFile(config, 'utf8')).mcpServers[NAME], undefined);
});

test('install: what it says it saw (the list, or the file when there is no list)', windowsOnly, async t => {
  const there = await agent(t, { ...OTHERS, [NAME]: line(NEW) }), gone = await agent(t, { ...OTHERS });
  const link = installedChannelLink(installClient());
  assert.equal((await link.link(request(there.runner))).state, 'linked');
  const absent = await link.link(request(gone.runner));
  assert.equal(absent.state, 'removed');
  assert.match(absent.message, /安装时由你的 Aria Shell 接上的，soft hearts 自己不改它的配置/);
  assert.equal((await link.link(request(null))).state, 'missing');
  assert.equal((await link.link(request(there.runner, { profileDirectory: 'C:\\temp\\smoke-profile' }))).state, 'skipped', 'a test profile does not even look');
  assert.deepEqual((await there.read()).calls.length, 1, 'the skipped one ran nothing');
  const unknown = await installedChannelLink(genericInstalledClient('Aria Shell')).link(request(there.runner));
  assert.equal(unknown.state, 'unverified', 'an agent the app cannot look at');
});

test('install: when the agent\'s usual file is not there, the other files it names are read too, and only read', async () => {
  // I-272 step 1b: an agent installed in another form (a command-line install with no desktop profile) keeps its servers elsewhere.
  const appData = process.platform === 'win32' ? APP_DATA : '/home/me/.config';
  const where = { profileDirectory: path.join(appData, PRODUCT.profileFolders.stable), appDataDirectory: appData };
  const named = JSON.stringify({ mcpServers: { [NAME]: {} } }), unnamed = JSON.stringify({ mcpServers: { other: {} } });
  const world = (disk: Record<string, string>, others?: readonly string[]) => {
    const reads: string[] = [];
    const files = { readFile: async (file: string) => { reads.push(file); if (file in disk) return disk[file]!; throw new Error('missing'); } };
    const base = installClient('usual.json');
    const client: InstalledClient = { ...base, listArgs: null, configFile: { ...base.configFile!, ...(others ? { others: async () => others } : {}) } };
    return { reads, state: async () => (await installedChannelLink(client, files).link(request(null, where))).state };
  };
  // The usual file is there: it alone decides, the others are never opened.
  const usual = world({ 'usual.json': unnamed, 'a.json': named }, ['a.json']);
  assert.equal(await usual.state(), 'removed');
  assert.deepEqual(usual.reads, ['usual.json']);
  // Not there: one of the others names it.
  const second = world({ 'a.json': unnamed, 'b.json': named, 'c.json': unnamed }, ['a.json', 'missing.json', 'b.json', 'c.json']);
  assert.equal(await second.state(), 'linked');
  assert.deepEqual(second.reads, ['usual.json', 'a.json', 'missing.json', 'b.json'], 'it stops at the one that names it');
  // Readable, and none names it; none readable at all; no others given (as before).
  assert.equal(await world({ 'a.json': unnamed }, ['a.json', 'b.json']).state(), 'removed');
  assert.equal(await world({}, ['a.json']).state(), 'unverified');
  assert.equal(await world({ 'a.json': named }).state(), 'unverified');
  const failing: InstalledClient = { ...installClient('usual.json'), listArgs: null };
  (failing as { configFile: InstalledClient['configFile'] }).configFile = { ...failing.configFile!, others: async () => { throw new Error('cannot list'); } };
  assert.equal((await installedChannelLink(failing, { readFile: async () => { throw new Error('missing'); } }).link(request(null, where))).state, 'unverified');
});

test('which shape an edition gets: the Claude agent registers by itself; any other agent was registered at install time', { skip: skipUnlessClaudeCode('channel') }, async t => {
  assert.equal(channelLinkFor(), CLAUDE_CODE_CHANNEL_LINK, 'this edition: the I-014 behaviour, unchanged');
  assert.equal(channelLinkFor({ id: 'claude-code', program: 'Claude Code' }).mode, 'self');
  const other = channelLinkFor({ id: 'aria-shell', program: 'Aria Shell' });
  assert.equal(other.mode, 'install');
  // Even pointed at a program that could register (the fake), it only looks.
  const user = await agent(t, { ...OTHERS });
  for (const force of [false, true]) await other.link(request(user.runner, { force, registeredBefore: force }));
  const state = await user.read();
  assert.deepEqual(state.calls.filter(args => args[1] === 'add' || args[1] === 'remove'), [], 'no registration');
  assert.deepEqual(ours(state), []);
  assert.match(other.setup(NEW, NAME).desktopConfig, new RegExp(`"${PRODUCT.channelServers.stable}"`));
});

test('the server name: the development name only for the edition file\'s development folder', { skip: skipUnlessClaudeEdition() }, () => {
  assert.equal(agentServerName(`${APP_DATA}\\${PRODUCT.profileFolders.stable}`), `${PRODUCT.channelServers.stable}`);
  assert.equal(agentServerName(`${APP_DATA}\\${PRODUCT.profileFolders.development}\\`), `${PRODUCT.channelServers.development}`);
  assert.equal(agentServerName(`${APP_DATA}\\Soft-Hearts-Claude-DEV.`), `${PRODUCT.channelServers.development}`, 'Windows: case and a trailing dot do not count');
  assert.equal(agentServerName('C:\\temp\\pretrial-dev'), `${PRODUCT.channelServers.stable}`, 'any other folder ending in -dev is not the development profile');
  assert.equal(agentServerName('/tmp/profile'), `${PRODUCT.channelServers.stable}`);
  const lantern = parseEdition(JSON.parse(readFileSync(path.join(root, 'tests/fixtures/edition-test.json'), 'utf8')));
  assert.ok(isDevelopmentProfile(`${APP_DATA}\\paper-lantern-home-dev`, lantern));
  assert.ok(!isDevelopmentProfile(`${APP_DATA}\\${PRODUCT.profileFolders.development}`, lantern), 'another edition\'s folder is not this one\'s development folder');
  assert.equal(EDITION.product.channelServers.development, `${PRODUCT.channelServers.development}`);
  // The copyable text is the one registration the self shape runs.
  assert.match(CLAUDE_CODE_CHANNEL_LINK.setup(NEW, NAME).claudeCode, new RegExp(`^claude mcp add --transport stdio --scope user --env=ELECTRON_RUN_AS_NODE=1 ${PRODUCT.channelServers.stable} -- `));
  assert.deepEqual(registrationArguments(NEW, NAME).slice(0, 2), ['mcp', 'add']);
});

// I-272 step 1b: on a Mac whose only copy of the agent sits inside a desktop app, the bare command is not a terminal command.
test('the line to copy: an install link is told the program\'s full path only when a terminal would not find the bare command', () => {
  const inApp = '/Applications/Aria.app/Contents/Resources/bin/aria';
  const dock = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' };
  assert.equal(setupProgramWord('install', 'aria', inApp, { platform: 'darwin', env: dock }), inApp);
  assert.equal(setupProgramWord('install', 'aria', '/usr/bin/aria', { platform: 'darwin', env: dock }), undefined, 'PATH leads to it: nothing is passed, the line is the old one');
  assert.equal(setupProgramWord('install', 'aria', null, { platform: 'darwin', env: dock }), undefined, 'not found');
  assert.equal(setupProgramWord('install', 'aria', inApp, { platform: 'win32', env: dock }), undefined, 'Windows: never');
  assert.equal(setupProgramWord('self', 'aria', inApp, { platform: 'darwin', env: dock }), undefined, 'a self link registers by itself: its line is its own');

  // The slot hands it to the edition's client as it is, and hands nothing on when there is nothing.
  const seen: (string | undefined)[] = [];
  const client: InstalledClient = { program: 'Aria Shell', listArgs: null,
    setup: (_launch, name, program) => { seen.push(program); return { claudeCode: `${program ?? 'aria'} servers add ${name}`, desktopConfig: '' }; } };
  const link = installedChannelLink(client);
  assert.equal(link.setup(NEW, NAME, inApp).claudeCode, `${inApp} servers add ${NAME}`);
  assert.equal(link.setup(NEW, NAME).claudeCode, `aria servers add ${NAME}`);
  assert.deepEqual(seen, [inApp, undefined]);
  // An agent the app knows nothing about has no command line: its entry is the same either way.
  const generic = installedChannelLink(genericInstalledClient('Aria Shell'));
  assert.deepEqual(generic.setup(NEW, NAME, inApp), generic.setup(NEW, NAME));
  // The Claude edition's own line never changes with it.
  assert.deepEqual(CLAUDE_CODE_CHANNEL_LINK.setup(NEW, NAME, inApp), CLAUDE_CODE_CHANNEL_LINK.setup(NEW, NAME));
});

// I-246 shared pieces, item 1: the clients table an edition adds its own 'install' client to (clients/edition-clients.ts).
/** A file port whose every write fails the test at once, and a command port that fails on anything but the client's own look. */
function failOnWrite(client: InstalledClient) {
  const tried: string[] = [];
  const files = new Proxy({ readFile: (file: string) => readFile(file, 'utf8') } as Record<string, unknown>, {
    get(target, key) {
      if (key === 'readFile' || key === 'then') return target[key as string];
      return () => { tried.push(String(key)); throw new Error(`the install shape tried to ${String(key)}`); };
    },
  }) as unknown as ChannelLinkFiles;
  const runner: ChannelLinkRequest['runner'] = async args => {
    if (!client.listArgs || args.join('\u0000') !== client.listArgs.join('\u0000')) { tried.push(`run ${args.join(' ')}`); throw new Error('not the look'); }
    return { code: 0, stdout: '[]', stderr: '' };
  };
  return { files, runner, tried };
}

test('clients table: every installed client of this build, and one an edition adds, only looks, whatever it is asked', windowsOnly, async t => {
  const config = path.join(await mkdtemp(path.join(tmpdir(), 'sh-link-table-')), 'agent-config.json');
  t.after(() => rm(path.dirname(config), { recursive: true, force: true }));
  await writeFile(config, JSON.stringify({ mcpServers: {} }));
  const added: ChannelClientEntry = { agent: 'aria-shell', installed: { ...installClient(config), linkedNote: name => `要断开：aria mcp remove ${name}` } };
  const table = channelClients([...EDITION_CHANNEL_CLIENTS, added]);
  assert.equal(table.length, channelClients().length + 1);
  assert.throws(() => channelClients([{ agent: 'claude-code', installed: installClient() }]), /登记了两次/, 'an edition cannot replace the Claude link');
  const installed = table.filter((entry): entry is Extract<ChannelClientEntry, { installed: InstalledClient }> => 'installed' in entry);
  assert.ok(installed.some(entry => entry.agent === 'aria-shell'));
  for (const entry of installed) for (const force of [false, true]) for (const registeredBefore of [false, true]) {
    const { files, runner, tried } = failOnWrite(entry.installed);
    const link = channelLinkFor({ id: entry.agent, program: entry.installed.program }, table, files);
    assert.equal(link.mode, 'install', entry.agent);
    const result = await link.link(request(runner, { force, registeredBefore, repointPending: force }));
    assert.deepEqual(tried, [], `${entry.agent} force ${force}: nothing but its own look`);
    assert.equal(result.registers, 'install');
  }
  // What it says once it saw the entry, with the client's own note on how to take it out.
  const seen = await channelLinkFor({ id: 'aria-shell', program: 'Aria Shell' }, table, failOnWrite(added.installed).files)
    .link(request(async () => ({ code: 0, stdout: `${NAME}: node shim.mjs - ✓ Connected`, stderr: '' })));
  assert.equal(seen.state, 'linked');
  assert.match(seen.message, new RegExp(`要断开：aria mcp remove ${NAME}$`));
});

test('clients table: the shared code holds only the Claude edition\'s own link, and the default file port can only read', () => {
  assert.deepEqual(channelClients([]).map(entry => [entry.agent, 'self' in entry ? 'self' : 'installed']), [['claude-code', 'self']]);
  assert.deepEqual(Object.keys(READ_ONLY_CHANNEL_FILES), ['readFile']);
  assert.ok(Object.isFrozen(READ_ONLY_CHANNEL_FILES));
});
