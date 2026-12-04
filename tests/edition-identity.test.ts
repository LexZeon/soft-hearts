// I-246 step 1, proof 2: the names the user's data lives under, pinned as written values (not read back from the edition file).
// The user's conversations, diary, profile and familiarity are in %APPDATA%\soft-hearts-claude; a different folder name would open an
// empty profile and she would not know the user. Each value has a mutation in scripts/dev/mutations/foundation.json that this file catches.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EDITION } from '../shared/foundation/edition.mjs';
import * as identity from '../scripts/lib/app-identity.mjs';
import { DEVELOPMENT_PROFILE_FOLDER, PROFILE_FOLDER, profileDirectoryFor } from '../electron/profile';
import { AGENT_EDITION, AGENT_PIPE_PREFIX } from '../electron/safety/agent-channel/credentials';
import { agentServerName } from '../electron/safety/agent-channel/setup-text';
import { autoLinkAllowed } from '../electron/safety/agent-channel/claude-code-link';
import { defaultComponentRoot } from '../electron/senses/pose/component-store';
import { ASSISTANT_PIPE_PREFIX } from '../electron/safety/assistant/process';
import { TASK_PIPE_PREFIX } from '../electron/safety/claude-tasks/permission-server';
import { ASSISTANT_CLI_NAME, ASSISTANT_NAME } from '../shared/foundation/assistant-name';
import * as wire from '../scripts/agent-channel-wire.mjs';
import * as shim from '../scripts/soft-hearts-mcp.mjs';
import * as taskShim from '../scripts/soft-hearts-task-mcp.mjs';
import * as assistantShim from '../scripts/soft-hearts-assistant-mcp.mjs';
import { skipUnlessClaudeEdition } from './helpers/edition-skips';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appData = 'C:\\Users\\someone\\AppData\\Roaming';

test('the profile folders her memories live in: soft-hearts-claude (stable) and soft-hearts-claude-dev, everywhere they are used', { skip: skipUnlessClaudeEdition() }, () => {
  assert.equal(EDITION.product.profileFolders.stable, 'soft-hearts-claude');
  assert.equal(EDITION.product.profileFolders.development, 'soft-hearts-claude-dev');
  assert.equal(PROFILE_FOLDER, 'soft-hearts-claude');
  assert.equal(DEVELOPMENT_PROFILE_FOLDER, 'soft-hearts-claude-dev');
  assert.equal(identity.STABLE_PROFILE_FOLDER, 'soft-hearts-claude');
  assert.equal(identity.DEVELOPMENT_PROFILE_FOLDER, 'soft-hearts-claude-dev');
  assert.deepEqual(identity.CHANNELS.map(identity.profileFolder), ['soft-hearts-claude', 'soft-hearts-claude-dev']);
  // Source runs land in the development profile; only the stable channel may use the real one.
  assert.equal(profileDirectoryFor(appData), path.join(appData, 'soft-hearts-claude-dev'));
  assert.equal(profileDirectoryFor(appData, path.join(appData, 'soft-hearts-claude'), true), path.resolve(path.join(appData, 'soft-hearts-claude')));
  assert.throws(() => profileDirectoryFor(appData, path.join(appData, 'soft-hearts-claude')), /source and development runs use soft-hearts-claude-dev\./);
  // The packaged entry's default profile is the stable folder (it reads it from the identity module).
  assert.ok(readFileSync(path.join(root, 'electron/desktop-entry.ts'), 'utf8').includes("defaultProfile: path.join(app.getPath('appData'), STABLE_PROFILE_FOLDER)"));
  // The channel shim the user's agent starts opens the same folder.
  assert.equal(shim.PROFILE_FOLDER, 'soft-hearts-claude');
  assert.equal(shim.defaultProfileDirectory({ APPDATA: appData }, 'win32'), appData + '\\soft-hearts-claude');
  // The auto-registration happens only from the two real profiles.
  assert.ok(autoLinkAllowed(path.join(appData, 'soft-hearts-claude'), appData, {}, 'win32'));
  assert.ok(autoLinkAllowed(path.join(appData, 'soft-hearts-claude-dev'), appData, {}, 'win32'));
  assert.ok(!autoLinkAllowed(path.join(appData, 'soft-hearts-next'), appData, {}, 'win32'));
  // Downloaded components (pose, speech, faces, voiceprint) stay where they were downloaded to.
  // (LOCALAPPDATA is a Windows variable and component runtimes are win32-only by design, so this one line runs on Windows only.)
  if (process.platform === 'win32') assert.equal(defaultComponentRoot({ LOCALAPPDATA: 'C:\\Users\\someone\\AppData\\Local' }), path.join('C:\\Users\\someone\\AppData\\Local', 'soft-hearts-claude', 'components'));
});

test('the product, executable, app id and shortcut names', { skip: skipUnlessClaudeEdition() }, () => {
  assert.equal(identity.PRODUCT_NAME, 'soft hearts next');
  assert.equal(identity.PACKAGE_NAME, 'soft-hearts-next');
  assert.equal(identity.APP_ID, 'io.softhearts.next');
  assert.equal(identity.EXECUTABLE_NAME, 'soft hearts next.exe');
  assert.deepEqual({ ...identity.APP_USER_MODEL_IDS }, { stable: 'io.softhearts.next', development: 'io.softhearts.next.dev' });
  assert.deepEqual({ ...identity.SHORTCUT_NAMES }, { development: 'soft hearts next - 最新开发版.lnk', stable: 'soft hearts next - 稳定版.lnk' });
  assert.equal(identity.SOURCE_SHORTCUT_NAME, 'soft hearts next.lnk');
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual([pkg.name, pkg.build.appId, pkg.build.productName], ['soft-hearts-next', 'io.softhearts.next', 'soft hearts next']);
});

test('the internal channel: server names in the user\'s agent, the edition marker, the pipes', { skip: skipUnlessClaudeEdition() }, () => {
  assert.deepEqual({ ...EDITION.product.channelServers }, { stable: 'soft-hearts-next', development: 'soft-hearts-next-dev' });
  assert.equal(agentServerName(path.join(appData, 'soft-hearts-claude')), 'soft-hearts-next');
  assert.equal(agentServerName(path.join(appData, 'soft-hearts-claude-dev')), 'soft-hearts-next-dev');
  const catalog = JSON.parse(readFileSync(path.join(root, 'shared/safety/agent-channel-catalog.json'), 'utf8'));
  assert.equal(catalog.server.name, 'soft-hearts-next');
  assert.equal(AGENT_EDITION, 'soft-hearts-next');
  assert.equal(wire.WIRE_APP, 'soft-hearts-next');
  assert.equal(wire.AGENT_PIPE_PREFIX, '\\\\.\\pipe\\soft-hearts-next-agent-');
  assert.equal(AGENT_PIPE_PREFIX, '\\\\.\\pipe\\soft-hearts-next-agent-');
  assert.equal(ASSISTANT_PIPE_PREFIX, '\\\\.\\pipe\\soft-hearts-next-assistant-');
  assert.equal(assistantShim.ASSISTANT_PIPE_PREFIX, ASSISTANT_PIPE_PREFIX);
  assert.equal(TASK_PIPE_PREFIX, '\\\\.\\pipe\\soft-hearts-next-task-');
  assert.equal(taskShim.TASK_PIPE_PREFIX, TASK_PIPE_PREFIX);
});

test('the agent names this edition shows: Claude and Claude Code, the command claude, in every slot', { skip: skipUnlessClaudeEdition() }, () => {
  assert.equal(ASSISTANT_NAME, 'Claude');
  assert.equal(ASSISTANT_CLI_NAME, 'Claude Code');
  assert.deepEqual({ ...EDITION.slots }, { chat: 'claude-code', smallCalls: 'claude-code', channel: 'claude-code', tasks: 'claude-code' });
  assert.deepEqual({ ...EDITION.agents['claude-code'] }, { name: 'Claude', program: 'Claude Code', command: 'claude',
    // I-246 step 3: the model names, pinned: Opus when nothing was chosen, Sonnet and Haiku offered, Haiku for the small calls with or without a picture.
    models: { chat: 'opus', chatLabel: 'Opus', small: 'haiku', picture: 'haiku', choices: { sonnet: 'Sonnet', haiku: 'Haiku' }, pictures: ['opus', 'sonnet', 'haiku'] }, signIn: 'program' });
  assert.deepEqual(Object.keys(EDITION.agents['claude-code'].models.choices), ['sonnet', 'haiku'], 'in this order');
  assert.deepEqual([...EDITION.lacks], [], 'the Claude edition has task execution and the assistant');
  assert.equal(EDITION.id, 'claude');
});
