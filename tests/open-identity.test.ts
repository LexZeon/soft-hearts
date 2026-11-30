// soft hearts open (I-246 step 7): this edition's names, pinned as written values (not read back from the edition file), the way
// tests/edition-identity.test.ts pins the Claude edition's (that file is skipped on this branch: scripts/editions/open/claude-only-tests.json).
// The names are the old open clone's (soft-hearts-open 3eb32d4, scripts/lib/app-identity.mjs): a user of that build keeps the folder her
// memories live in. Each value has a mutation in scripts/dev/mutations/foundation.json that this file catches.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EDITION, SLOT_AGENTS } from '../shared/foundation/edition.mjs';
import * as identity from '../scripts/lib/app-identity.mjs';
import { DEVELOPMENT_PROFILE_FOLDER, PROFILE_FOLDER, profileDirectoryFor } from '../electron/profile';
import { agentServerName } from '../electron/safety/agent-channel/setup-text';
import { AGENT_EDITION } from '../electron/safety/agent-channel/credentials';
import { ASSISTANT_CLI_NAME, ASSISTANT_NAME } from '../shared/foundation/assistant-name';
import * as wire from '../scripts/agent-channel-wire.mjs';
import * as shim from '../scripts/soft-hearts-mcp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appData = 'C:\\Users\\someone\\AppData\\Roaming';

test('open：她的记忆所在的文件夹是 soft-hearts-open（稳定版）和 soft-hearts-open-dev（开发版），用到的地方都一样', () => {
  assert.equal(EDITION.id, 'open');
  assert.equal(EDITION.product.profileFolders.stable, 'soft-hearts-open');
  assert.equal(EDITION.product.profileFolders.development, 'soft-hearts-open-dev');
  assert.equal(PROFILE_FOLDER, 'soft-hearts-open');
  assert.equal(DEVELOPMENT_PROFILE_FOLDER, 'soft-hearts-open-dev');
  assert.equal(identity.STABLE_PROFILE_FOLDER, 'soft-hearts-open');
  assert.equal(profileDirectoryFor(appData), path.join(appData, 'soft-hearts-open-dev'));
  assert.equal(shim.PROFILE_FOLDER, 'soft-hearts-open');
});

test('open：产品名、程序名、应用编号和快捷方式', () => {
  assert.equal(identity.PRODUCT_NAME, 'soft hearts open');
  assert.equal(identity.PACKAGE_NAME, 'soft-hearts-open');
  assert.equal(identity.APP_ID, 'io.softhearts.open');
  assert.equal(identity.EXECUTABLE_NAME, 'soft hearts open.exe');
  assert.deepEqual({ ...identity.SHORTCUT_NAMES }, { development: 'soft hearts open - 最新开发版.lnk', stable: 'soft hearts open - 稳定版.lnk' });
  assert.equal(identity.SOURCE_SHORTCUT_NAME, 'soft hearts open.lnk');
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual([pkg.name, pkg.build.appId, pkg.build.productName], ['soft-hearts-open', 'io.softhearts.open', 'soft hearts open']);
});

test('open：内部通道在用户 agent 里的名字、管道前缀', () => {
  assert.deepEqual({ ...EDITION.product.channelServers }, { stable: 'soft-hearts-open', development: 'soft-hearts-open-dev' });
  assert.equal(agentServerName(path.join(appData, 'soft-hearts-open')), 'soft-hearts-open');
  assert.equal(agentServerName(path.join(appData, 'soft-hearts-open-dev')), 'soft-hearts-open-dev');
  assert.equal(AGENT_EDITION, 'soft-hearts-open');
  assert.equal(wire.AGENT_PIPE_PREFIX, '\\\\.\\pipe\\soft-hearts-open-agent-');
});

test('open：插口都接 Codex，型号表（聊天默认 gpt-6.2-sol，小调用和看图 gpt-5.6-luna），找程序（不要密钥），没有任务和助手', () => {
  assert.equal(ASSISTANT_NAME, 'Codex');
  assert.equal(ASSISTANT_CLI_NAME, 'Codex');
  assert.deepEqual({ ...EDITION.slots }, { chat: 'codex', smallCalls: 'codex', channel: 'codex', tasks: 'codex' });
  assert.deepEqual(JSON.parse(JSON.stringify(EDITION.agents.codex)), { name: 'Codex', program: 'Codex', command: 'codex', signIn: 'program',
    models: { chat: 'gpt-6.2-sol', chatLabel: 'GPT-6.2 Sol', small: 'gpt-5.6-luna', picture: 'gpt-5.6-luna',
      choices: { 'gpt-6.2-astra': 'GPT-6.2 Astra（效果最好，Plus 每 5 小时条数最少）', 'gpt-6.1-terra': 'GPT-6.1 Terra', 'gpt-6-luna': 'GPT-6 Luna', 'gpt-5.6-luna': 'GPT-5.6 Luna' },
      pictures: ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6-luna', 'gpt-5.6-luna'] } });
  assert.deepEqual([...EDITION.lacks], ['tasks', 'assistant']);
  assert.equal(SLOT_AGENTS.chat.command, 'codex');
});
