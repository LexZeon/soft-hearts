// soft hearts open (I-246 step 7, 11-28, after the real Codex acceptance): what her Codex block shows of the user, and which model it starts with.
//   - her folder (the thread's working directory, the empty CODEX_HOME, the catalog) is somewhere that does not carry the user's name;
//   - an account whose plan is free (account/updated, account/rateLimits/updated: that one field) starts on Luna and never tries Sol or Terra.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { CODEX_CHAT_OVERRIDES } from '../electron/brain/chat-slot/codex/args';
import { CODEX_LUNA_ONLY_PLANS, codexModelPlan } from '../electron/brain/chat-slot/codex/models';
import { CODEX_WORK_ROOT_VARIABLE, namesUser, workRootCandidates, type WorkRootFacts } from '../electron/brain/chat-slot/codex/workroot';
import { openCodexBlock, type OpenCodexBlockWorld } from './helpers/open-codex-world';

const WHO = { homeDir: 'D:\\homes\\one', userName: 'sh-test-user' };

test('名字检查：用户主目录之下、或路径里有用户名这一段的都算带了用户名；名字只是别的名字的一部分不算', () => {
  assert.ok(namesUser('D:\\homes\\one\\AppData\\Local\\Temp\\x', WHO));
  assert.ok(namesUser('d:/homes/one', WHO));
  assert.ok(namesUser('E:\\homes\\SH-Test-User\\work', WHO));
  assert.ok(namesUser('/srv/sh-test-user/tmp', WHO));
  assert.ok(!namesUser('C:\\Users\\Public\\soft-hearts-open', WHO));
  assert.ok(!namesUser('D:\\homes\\one-other\\x', WHO), 'a longer folder name is another folder');
  assert.ok(!namesUser('/srv/not-sh-test-users/x', WHO));
  assert.ok(!namesUser('C:\\x', { homeDir: '', userName: '' }));
});

test('放哪：先 PUBLIC、再公共的程序数据，都不带用户名；带了的跳过；系统临时文件夹最后，不管带不带（也是应用自己的子文件夹，临时文件夹本身的权限从不动）', () => {
  const facts: WorkRootFacts = { platform: 'win32', env: { PUBLIC: 'C:\\Users\\Public', ProgramData: 'C:\\ProgramData' }, tmp: 'D:\\homes\\one\\AppData\\Local\\Temp', ...WHO };
  assert.deepEqual(workRootCandidates(facts), [
    { root: 'C:\\Users\\Public\\soft-hearts-open', clean: true },
    { root: 'C:\\ProgramData\\soft-hearts-open', clean: true },
    { root: 'D:\\homes\\one\\AppData\\Local\\Temp\\soft-hearts-open', clean: false },
  ]);
  const odd = workRootCandidates({ ...facts, env: { PUBLIC: 'D:\\homes\\one\\Public', ProgramData: 'relative\\path' } });
  assert.ok(odd.every(entry => !entry.clean || !namesUser(entry.root, WHO)), 'no clean place carries the name');
  assert.ok(!odd.some(entry => entry.root.startsWith('D:\\homes\\one\\Public')), 'a PUBLIC inside the home folder is skipped');
  assert.deepEqual(odd.at(-1), { root: 'D:\\homes\\one\\AppData\\Local\\Temp\\soft-hearts-open', clean: false });
  const posix = workRootCandidates({ platform: 'linux', env: {}, tmp: '/tmp', ...WHO });
  assert.deepEqual(posix.map(entry => entry.root), ['/tmp/soft-hearts-open', '/var/tmp/soft-hearts-open'], 'the temporary folder is /tmp: its own folder is already the first place');
});

test('放哪：冒烟和预试用用变量指到自己的临时文件夹，只用这一处；相对路径不算；替身声明的变量名和块读的是同一个', async () => {
  const facts: WorkRootFacts = { platform: 'win32', env: { PUBLIC: 'C:\\Users\\Public', [CODEX_WORK_ROOT_VARIABLE]: 'D:\\homes\\one\\run\\work-place' }, tmp: 'D:\\homes\\one\\Temp', ...WHO };
  assert.deepEqual(workRootCandidates(facts), [{ root: 'D:\\homes\\one\\run\\work-place', clean: true }]);
  const relative = workRootCandidates({ ...facts, env: { PUBLIC: 'C:\\Users\\Public', [CODEX_WORK_ROOT_VARIABLE]: 'relative\\place' } });
  assert.equal(relative[0].root, 'C:\\Users\\Public\\soft-hearts-open', 'a relative value is ignored');
  const { SMOKE_STAND_IN } = await import('../scripts/editions/open/smoke-stand-in.mjs');
  assert.equal(SMOKE_STAND_IN.workPlaceVariable, CODEX_WORK_ROOT_VARIABLE, 'the stand-in declares the variable the block reads');
});

test('她的文件夹不带用户名：交给 Codex 的工作目录、每个命令的每个参数、线程的目录里都没有用户名和用户主目录', async () => {
  const place = await openCodexBlock();
  const dirty = path.join(place.temp, WHO.userName, 'shared'), clean = path.join(place.temp, 'shared-clean');
  await mkdir(dirty, { recursive: true }); await mkdir(clean, { recursive: true });
  const world = await openCodexBlock({ tempRoot: undefined, workRootFacts: { ...WHO, candidates: [dirty, clean] } });
  try {
    const engine = world.chat.engine({});
    assert.match(await chatOnce(world, engine, '今天还好吗', 'gpt-6-luna'), /^收到/);
    engine.dispose();
    const launches = world.codex.launches;
    assert.ok(launches.length >= 3, 'the catalog, the check and the app-server all ran');
    for (const launch of launches) {
      const everything = [launch.options.cwd, ...launch.args].join(' ').toLowerCase();
      assert.ok(!everything.includes(WHO.userName), `${launch.command}: no user name in the folder or the arguments`);
      assert.ok(!everything.includes('homes\\one') && !everything.includes('homes/one'),`${launch.command}: no home folder`);
      assert.ok(launch.options.cwd.includes('shared-clean'), `${launch.command}: made in the clean place, not the dirty one`);
    }
    const [server] = world.codex.appServers;
    assert.ok(server!.args.some(arg => /^model_catalog_json=.*shared-clean/.test(arg)), 'the catalog file is there too');
    assert.ok(world.codex.server.threadStarts.length >= 1);
    for (const params of world.codex.server.threadStarts) assert.ok(String((params as { cwd?: string }).cwd).includes('shared-clean'), 'every thread starts there');
  } finally { await world.dispose(); await place.dispose(); }
});

test('没有一个干净的地方可放时：照样能用（退到系统临时文件夹），日志里照实写一行', async () => {
  const place = await openCodexBlock();
  const lines: string[] = [];
  const tmp = path.join(place.temp, WHO.userName, 'Temp');
  await mkdir(tmp, { recursive: true });
  const world = await openCodexBlock({ tempRoot: undefined, log: line => lines.push(line), workRootFacts: { ...WHO, candidates: [], tmp } });
  try {
    const engine = world.chat.engine({});
    assert.match(await chatOnce(world, engine, '好', 'gpt-6-luna'), /^收到/);
    engine.dispose();
    assert.ok(lines.some(line => /carries the user's name/.test(line)), lines.join(' | '));
  } finally { await world.dispose(); await place.dispose(); }
});

// ---------------------------------------------------------------- the plan

const MODELS = { chat: 'gpt-6.2-sol', small: 'gpt-6-luna', picture: 'gpt-6.2-sol', choices: { 'gpt-6.2-sol': 'A', 'gpt-6.1-terra': 'S', 'gpt-6-luna': 'L' } };

test('型号计划：免费档（它自己说的）直接 Luna；别的档、没说、选了型号的照旧；小调用不动', () => {
  assert.deepEqual([...CODEX_LUNA_ONLY_PLANS], ['free']);
  assert.deepEqual(codexModelPlan('', MODELS, () => false, 'chat', 'free'), { models: ['gpt-6-luna'], implied: true });
  assert.deepEqual(codexModelPlan('haiku', MODELS, () => false, 'chat', 'free'), { models: ['gpt-6-luna'], implied: true }, 'a name from an older setting is nothing chosen');
  assert.deepEqual(codexModelPlan('', MODELS, () => false, 'chat', 'plus'), { models: ['gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'], implied: true });
  assert.deepEqual(codexModelPlan('', MODELS, () => false, 'chat', null), { models: ['gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'], implied: true });
  assert.deepEqual(codexModelPlan('gpt-6.2-sol', MODELS, () => false, 'chat', 'free'), { models: ['gpt-6.2-sol'], implied: false }, 'a model the user chose is never replaced');
  assert.deepEqual(codexModelPlan('', MODELS, () => false, 'small', 'free'), { models: ['gpt-6-luna'], implied: false });
});

async function chatOnce(world: OpenCodexBlockWorld, engine: ReturnType<OpenCodexBlockWorld['chat']['engine']>, prompt: string, model = ''): Promise<string> {
  const shown: string[] = [];
  await engine.stream({ kind: 'chat', model, workingDirectory: world.temp, writable: false, prompt }, new AbortController().signal, (type, piece) => { if (type === 'delta') shown.push(piece); });
  return shown.join('');
}

test('免费账号（account/updated 说了）：第一句就用 Luna，不先试 Sol、Terra，也不为它们起线程', async () => {
  const world = await openCodexBlock();
  world.codex.plan = 'free';
  const engine = world.chat.engine({});
  try {
    assert.match(await chatOnce(world, engine, '第一句'), /^收到/);
    assert.match(await chatOnce(world, engine, '第二句'), /^收到/);
    assert.deepEqual(world.codex.server.turnStarts.map(turn => turn.model), ['gpt-6-luna', 'gpt-6-luna']);
    assert.ok(world.codex.server.threadStarts.every(params => (params as { model?: string }).model === 'gpt-6-luna'), 'no thread for Sol or Terra');
    assert.deepEqual(world.codex.probes.map(probe => probe.args[probe.args.indexOf('-m') + 1]), ['gpt-6-luna'], 'only Luna was checked');
  } finally { engine.dispose(); await world.dispose(); }
});

test('档位变了（限额消息里说成 plus）：下一句起照默认 Sol；变回免费又回 Luna；拿不到档位照旧从 Sol 起', async () => {
  const world = await openCodexBlock();
  world.codex.plan = 'free';
  world.codex.planAfterTurn = 'plus';
  const engine = world.chat.engine({});
  try {
    await chatOnce(world, engine, '第一句');
    await chatOnce(world, engine, '第二句');
    world.codex.planAfterTurn = 'free';
    await chatOnce(world, engine, '第三句');
    await chatOnce(world, engine, '第四句');
    assert.deepEqual(world.codex.server.turnStarts.map(turn => turn.model), ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.2-sol', 'gpt-6-luna']);
  } finally { engine.dispose(); await world.dispose(); }
  const silent = await openCodexBlock();
  const line = silent.chat.engine({});
  try {
    await chatOnce(silent, line, '一句');
    assert.deepEqual(silent.codex.server.turnStarts.map(turn => turn.model), ['gpt-6.2-sol'], 'no plan said: the usual way');
  } finally { line.dispose(); await silent.dispose(); }
});

test('免费账号选了型号：不替换，用户选的照用（它自己的失败照实说）', async () => {
  const world = await openCodexBlock();
  world.codex.plan = 'free';
  const engine = world.chat.engine({});
  try {
    await chatOnce(world, engine, '一句', 'gpt-6.2-sol');
    assert.deepEqual(world.codex.server.turnStarts.map(turn => turn.model), ['gpt-6.2-sol']);
  } finally { engine.dispose(); await world.dispose(); }
});

test('预热：免费账号备好的是 Luna 的线程，不是 Sol 的', async () => {
  const world = await openCodexBlock();
  world.codex.plan = 'free';
  try {
    await world.chat.warm('');
    assert.ok(world.codex.server.threadStarts.length >= 1);
    assert.ok(world.codex.server.threadStarts.every(params => (params as { model?: string }).model === 'gpt-6-luna'));
  } finally { await world.dispose(); }
});

test('关工具的开关里不再有真 Codex 明说忽略的三个', () => {
  for (const name of ['include_apps_usage_instructions', 'include_skills_usage_instructions', 'include_plugin_usage_instructions'])
    assert.ok(!CODEX_CHAT_OVERRIDES.some(value => value.startsWith(`${name}=`)), name);
});
