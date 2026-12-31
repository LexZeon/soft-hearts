// 2026-12-21: the app did not move its own entry in the user's Claude Code to the running version, on 74 starts in a row. The memory of
// "this profile registered it" was only in the profile folder (interconnect.json), and on 2026-11-15 that folder was replaced by a copy
// of the stable one: the entry stayed, the memory was gone, every start said `stale` and nothing showed it. Now the entry carries the
// app's own mark (an environment line `claude mcp get` prints), so it is known as the app's own whatever happened to the folder; an entry
// with neither mark nor memory is still left alone, and the control window says so with one button (tests/channel-link-notice.test.ts).
// docs/claude/2026-12-21-connector-follow.md. Only a fake `claude`, in memory and once as a real process; only temporary profiles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLAUDE_CODE_CHANNEL_LINK, spareName, spawnClaudeRunner, type ClaudeCodeRunner } from '../electron/safety/agent-channel/claude-code-link';
import { INTERCONNECT_FILE, InterconnectStore } from '../electron/safety/agent-channel/interconnect';
import { AgentChannelHost } from '../electron/safety/agent-channel/host';
import { setupSnippets, type ShimLaunch } from '../electron/safety/agent-channel/setup-text';
import { EDITION } from '../shared/foundation/edition.mjs';
import { inProcessClaude } from './helpers/fake-claude-inprocess';

const PRODUCT = EDITION.product;
const NAME = PRODUCT.channelServers.development, STABLE_NAME = PRODUCT.channelServers.stable, SPARE = spareName(NAME);
const APPDATA = path.resolve('/made-up/AppData/Roaming');
const PROFILE = path.join(APPDATA, PRODUCT.profileFolders.development), STABLE_PROFILE = path.join(APPDATA, PRODUCT.profileFolders.stable);
// Two homes, as on the user's machine: the old folder (Chinese and a space in it) and the new one. Made up.
const HOMES = { old: path.resolve('/made-up/OneDrive - 公司/文档/桌宠 Claude/release/development'), now: path.resolve('/made-up/soft-hearts/release/development') };
const install = (home: keyof typeof HOMES, version: string, profile = PROFILE): ShimLaunch => ({ command: path.join(HOMES[home], version, `${PRODUCT.name}.exe`),
  args: [path.join(HOMES[home], version, 'resources', 'agent-channel', 'soft-hearts-mcp.mjs'), '--profile', profile], env: { ELECTRON_RUN_AS_NODE: '1' } });
const V1 = install('old', 'aaaa1111'), V2 = install('now', 'bbbb2222'), V3 = install('now', 'cccc3333');
const line = (launch: ShimLaunch) => [launch.command, ...launch.args].join(' ');

async function folder(t: test.TestContext): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'sh-own-mark-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

/** One start of the app at `launch` with the memory kept in `dir`: the host, its real store and the Claude edition's own link. */
async function start(dir: string, launch: ShimLaunch, runner: ClaudeCodeRunner, click = false) {
  const host = new AgentChannelHost({ profileDirectory: dir, tools: [], confirm: async () => false, linkDelayMs: 0,
    linkClaudeCode: (force, autoRegistered, repoint) => CLAUDE_CODE_CHANNEL_LINK.link({ name: NAME, launch, force, runner, profileDirectory: PROFILE, appDataDirectory: APPDATA, env: {},
      registeredBefore: autoRegistered.includes(NAME), repointPending: repoint.pending.includes(NAME), journal: pending => repoint.mark(NAME, pending) }) });
  try {
    await host.init();
    const end = Date.now() + 60_000;
    while (Date.now() < end && ['checking', 'idle'].includes(host.view().interconnect?.claudeCode.state ?? 'idle')) await new Promise(resolve => setTimeout(resolve, 5));
    if (click) await host.relinkClaudeCode();
    return { ...host.view().interconnect!.claudeCode };
  } finally { await host.dispose(); }
}
/** What happened on 2026-11-15: the profile folder is another copy, which remembers only the stable name. */
const replaceProfile = (dir: string) => writeFile(path.join(dir, INTERCONNECT_FILE), JSON.stringify({ version: 1, chosen: false, enabled: true, autoRegistered: [STABLE_NAME] }));
const remembered = async (dir: string) => (await new InterconnectStore(dir).load()).autoRegistered;

test('the user\'s case: the app registered its entry, the profile folder was replaced, and the next version still moves its own entry', async t => {
  const dir = await folder(t), claude = inProcessClaude({ servers: ['github'], commands: { github: 'npx -y server-github' } });
  assert.equal((await start(dir, V1, claude.runner)).state, 'registered');
  await replaceProfile(dir);
  const link = await start(dir, V2, claude.runner);
  const after = await claude.read();
  assert.equal(link.state, 'updated', link.message);
  assert.deepEqual([...after.servers].sort(), ['github', NAME].sort());
  assert.equal(after.commands[NAME], line(V2)); assert.equal(after.commands.github, 'npx -y server-github');
  assert.deepEqual(await remembered(dir), [STABLE_NAME, NAME], 'and it is remembered again');
});

test('the same through a real process: pipes, a Chinese path, the environment lines', async t => {
  const dir = await folder(t), file = path.join(await folder(t), 'state.json');
  await writeFile(file, JSON.stringify({ servers: [], commands: {}, calls: [] }));
  const runner = spawnClaudeRunner(process.execPath, { ...process.env, FAKE_CLAUDE_STATE: file }, [fileURLToPath(new URL('./fixtures/fake-claude-mcp.mjs', import.meta.url))]);
  assert.equal((await start(dir, V1, runner)).state, 'registered');
  await replaceProfile(dir);
  assert.equal((await start(dir, V2, runner)).state, 'updated');
  const after = JSON.parse(await readFile(file, 'utf8'));
  assert.deepEqual(after.servers, [NAME]); assert.equal(after.commands[NAME], line(V2));
});

test('an entry without the mark and without the memory is left alone, says it is this app\'s, and one click makes it follow for good', async t => {
  // Registered before the mark existed (or by hand with the copied line): nothing says who made it.
  const dir = await folder(t), claude = inProcessClaude({ servers: [NAME], commands: { [NAME]: line(V1) } });
  await replaceProfile(dir);
  const left = await start(dir, V2, claude.runner);
  assert.equal(left.state, 'stale'); assert.equal(left.ownOtherVersion, true);
  assert.equal((await claude.read()).commands[NAME], line(V1), 'nothing was changed by itself');
  assert.deepEqual((await claude.read()).calls.filter(call => !['list', 'get'].includes(call[1]) && call[0] === 'mcp'), []);
  assert.equal((await start(dir, V2, claude.runner, true)).state, 'updated', 'the click');
  await replaceProfile(dir); // the folder is replaced once more
  assert.equal((await start(dir, V3, claude.runner)).state, 'updated', 'and the next version needs no click');
  assert.equal((await claude.read()).commands[NAME], line(V3));
});

test('the mark alone is not enough: another profile\'s line, a wrapper, another scope and an unreadable entry stay untouched', async t => {
  const seen = inProcessClaude({});
  await start(await folder(t), V1, seen.runner);
  const marked = (await seen.read()).env![NAME];
  assert.ok(marked.length > 1, 'the app\'s own registration carries more than the launch\'s own environment');
  const other = line(install('old', 'aaaa1111', STABLE_PROFILE));
  for (const [what, state] of Object.entries({
    'another profile': { commands: { [NAME]: other } },
    'a wrapper': { commands: { [NAME]: 'node /tools/my-wrapper.js' } },
    'arguments of their own': { commands: { [NAME]: `${line(V1)} --verbose` } },
    'a project\'s entry': { commands: { [NAME]: line(V1) }, getScope: 'Project config (shared via .mcp.json)' },
    'mcp get fails': { commands: { [NAME]: line(V1) }, failGet: true },
  })) {
    const dir = await folder(t), claude = inProcessClaude({ servers: [NAME], env: { [NAME]: marked }, ...state });
    await replaceProfile(dir);
    const link = await start(dir, V2, claude.runner);
    const after = await claude.read();
    assert.ok(['stale', 'unverified'].includes(link.state), `${what}: ${link.state}`);
    assert.deepEqual(after.commands, state.commands, `${what}: their entry stays`); assert.deepEqual(after.servers, [NAME], what);
    if (what === 'another profile') assert.equal(link.ownOtherVersion, undefined, 'not this profile\'s: no one-click offer');
  }
});

test('the line to copy never carries the mark: an entry the user adds by hand is not taken for the app\'s own', async t => {
  const claude = inProcessClaude({});
  await start(await folder(t), V1, claude.runner);
  const extra = (await claude.read()).env![NAME].filter(pair => !Object.entries(V1.env).some(([key, value]) => pair === `${key}=${value}`));
  assert.equal(extra.length, 1);
  const shown = setupSnippets(V1, NAME);
  for (const text of [shown.claudeCode, shown.desktopConfig]) assert.ok(!text.includes(extra[0].split('=')[0]), text);
});

test('a cut-off move of a marked entry keeps a working one and the next start finishes it', async t => {
  const dir = await folder(t), claude = inProcessClaude({});
  await start(dir, V1, claude.runner);
  await replaceProfile(dir);
  const { env, commands } = await claude.read();
  const broken = inProcessClaude({ servers: [NAME], commands, env, failAdd: [NAME] });
  assert.equal((await start(dir, V2, broken.runner)).state, 'failed');
  assert.deepEqual((await broken.read()).servers, [SPARE], 'something of this version is still registered');
  await broken.heal();
  assert.equal((await start(dir, V2, broken.runner)).state, 'updated');
  assert.deepEqual((await broken.read()).servers, [NAME]); assert.equal((await broken.read()).commands[NAME], line(V2));
});
