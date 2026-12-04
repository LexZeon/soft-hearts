// I-246 shared pieces, item 8 (deep's agent-channel-setup.json, made general): on an edition whose agent registered the channel at
// install time, the channel writes the exact entry into its own profile for that agent to read: server name, JSON, YAML, the profile
// folder, the time. Never the channel's token (agent-channel.json), never another variable of the launch line. The Claude edition
// registers by itself and writes no such file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AGENT_CREDENTIALS_FILE } from '../electron/safety/agent-channel/credentials';
import { CHANNEL_SETUP_FILE, channelSetupDocument, channelSetupWanted, writeChannelSetup, writeChannelSetupIfWanted } from '../electron/safety/agent-channel/setup-file';
import { channelLinkFor } from '../electron/safety/agent-channel/link-slot';
import type { ShimLaunch } from '../electron/safety/agent-channel/setup-text';
import { skipUnlessClaudeCode } from './helpers/edition-skips';

const TOKEN = 'channel-token-7f3a9c1e5b2d4f60';

async function profile(t: test.TestContext): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), 'sh-setup-file-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
const launchFor = (dir: string): ShimLaunch => ({ command: 'C:\\apps\\one garden\\one garden.exe',
  args: ['C:\\apps\\one garden\\resources\\agent-channel\\soft-hearts-mcp.mjs', '--profile', dir], env: { ELECTRON_RUN_AS_NODE: '1' } });

test('the file holds exactly the five fields, the entry as JSON and YAML, and never the channel\'s token', async t => {
  const dir = await profile(t);
  // The channel's own credentials file sits beside it with the token, as it does in a real profile.
  await writeFile(path.join(dir, AGENT_CREDENTIALS_FILE), JSON.stringify({ version: 1, edition: 'x', endpoint: 'pipe', token: TOKEN, createdAt: 'now' }));
  const written = await writeChannelSetup({ profileDirectory: dir, launch: launchFor(dir), name: 'one-garden', now: Date.UTC(2026, 10, 28) });
  const text = await readFile(path.join(dir, CHANNEL_SETUP_FILE), 'utf8');
  const document = JSON.parse(text);
  assert.deepEqual(Object.keys(document).sort(), ['json', 'profileDirectory', 'serverName', 'updatedAt', 'yaml']);
  assert.deepEqual(document, written);
  assert.equal(document.serverName, 'one-garden');
  assert.equal(document.profileDirectory, dir);
  assert.equal(document.updatedAt, '2026-11-28T00:00:00.000Z');
  assert.deepEqual(JSON.parse(document.json).mcpServers['one-garden'], launchFor(dir));
  assert.match(document.yaml, /^mcpServers:\n  "one-garden":\n    command: "C:\\\\apps\\\\one garden\\\\one garden.exe"\n    args:\n/);
  assert.match(document.yaml, /env:\n      "ELECTRON_RUN_AS_NODE": "1"$/);
  assert.ok(!text.includes(TOKEN), 'no token in the file');
  assert.doesNotMatch(text, /token|secret|password/i);
});

test('a launch line carrying anything but ELECTRON_RUN_AS_NODE, or a secret flag, is refused: no file', async t => {
  const dir = await profile(t);
  for (const launch of [
    { ...launchFor(dir), env: { ELECTRON_RUN_AS_NODE: '1', SOFT_HEARTS_CHANNEL_TOKEN: TOKEN } },
    { ...launchFor(dir), env: { ELECTRON_RUN_AS_NODE: '1', ANYTHING: 'x' } },
    { ...launchFor(dir), args: [...launchFor(dir).args, '--token', TOKEN] },
    { ...launchFor(dir), args: [...launchFor(dir).args, `--api-key=${TOKEN}`] },
  ]) {
    assert.throws(() => channelSetupDocument(launch, 'one-garden', dir), /环境变量|口令/);
    assert.equal(await writeChannelSetupIfWanted('install', { profileDirectory: dir, launch, name: 'one-garden' }), null);
  }
  assert.deepEqual(await readdir(dir), [], 'nothing written');
  // A folder that merely has such a word in its name is a folder, not a flag.
  assert.doesNotThrow(() => channelSetupDocument(launchFor('D:\\homes\\tokenfan\\AppData\\Roaming\\one-garden-home'), 'one-garden', dir));
});

test('only the install shape writes it; the Claude edition (self) writes nothing', { skip: skipUnlessClaudeCode('channel') }, async t => {
  const dir = await profile(t);
  assert.equal(channelSetupWanted('install'), true);
  assert.equal(channelSetupWanted('self'), false);
  assert.equal(channelLinkFor().mode, 'self', 'this edition');
  assert.equal(await writeChannelSetupIfWanted(channelLinkFor().mode, { profileDirectory: dir, launch: launchFor(dir), name: 'one-garden' }), null);
  assert.deepEqual(await readdir(dir), []);
  const other = channelLinkFor({ id: 'mumi-direct', program: 'Mumi Direct' });
  assert.ok(await writeChannelSetupIfWanted(other.mode, { profileDirectory: dir, launch: launchFor(dir), name: 'one-garden' }));
  assert.deepEqual(await readdir(dir), [CHANNEL_SETUP_FILE]);
});
