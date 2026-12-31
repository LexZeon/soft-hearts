import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import { platformTarget, pinnedPnpm, checkNode, findOnPath, setupPlan, applicationEnvironment, packagingArguments, findUnixClaude, claudeVersion, claudeNextStep, findOtherAgents, otherAgentHint, OTHER_AGENTS,
  CLAUDE_SESSION_MARKERS, CLAUDE_SESSION_PLUMBING, claudeSessionVariables, withoutClaudeSession, claudeLoggedIn,
  CHAT_AGENT, CLAUDE_CODE_COMMAND, findAgentProgram, editionSetup, findChatAgent, chatAgentLine, chatAgentReport } from '../scripts/setup-platform.mjs';
import { SLOT_AGENTS } from '../shared/foundation/edition.mjs';
import * as sessionEnv from '../shared/brain/claude-session-env';
import { skipUnlessClaudeCode } from './helpers/edition-skips';

test('release architecture matrix includes native Windows x64 and both macOS architectures', () => {
  for (const [os, arch] of [['win32','x64'],['win32','arm64'],['darwin','arm64'],['darwin','x64'],['linux','x64']]) assert.equal(platformTarget(os,arch).arch,arch);
  for (const [os, arch] of [['win32','ia32'],['linux','arm64'],['freebsd','x64']]) assert.throws(() => platformTarget(os,arch), /Unsupported/);
});
test('runtime and package manager versions are bounded', () => {
  assert.equal(pinnedPnpm('pnpm@11.25.0'), '11.25.0');
  for (const value of ['pnpm@latest','pnpm@^11.25.0','npm@11.25.0']) assert.throws(() => pinnedPnpm(value));
  checkNode('22.12.0'); checkNode('24.0.0');
  for (const value of ['22.11.9','20.99.0','invalid']) assert.throws(() => checkNode(value));
});
test('PATH lookup skips empty entries, preserves order, and asks executable predicate', async () => {
  const checked=[];
  const env={PATH:['','/first','/second',''].join(path.delimiter)};
  const found=await findOnPath('claude',env,async f=>{checked.push(f);return f===path.resolve('/second/claude');});
  assert.equal(found,path.resolve('/second/claude'));
  assert.deepEqual(checked,[path.resolve('/first/claude'),path.resolve('/second/claude')]);
});
test('check-only has no commands, no-launch preserves preparation, Windows refuses the Unix entry', () => {
  const input={platform:'darwin',arch:'arm64',nodeVersion:'22.12.0',packageManager:'pnpm@11.25.0',args:['--check-only']};
  assert.deepEqual(setupPlan(input),{version:'11.25.0',commands:[],launch:false});
  const noLaunch=setupPlan({...input,platform:'linux',arch:'x64',args:['--no-launch']});
  assert.deepEqual(noLaunch.commands,[['install','--frozen-lockfile'],['run','build:app']], 'as setup.ps1: build:app, the type check apart');
  assert.deepEqual(noLaunch.typecheck,['run','typecheck']);
  assert.equal(noLaunch.launch,false);
  assert.equal(setupPlan({...input,args:[]}).launch,true);
  assert.throws(()=>setupPlan({...input,platform:'win32',arch:'x64'}),/cannot replace a refused/);
  assert.throws(()=>setupPlan({...input,args:['--force']}),/Usage/);
  assert.deepEqual(setupPlan({...input,args:['--start']}),{version:'11.25.0',commands:[],launch:true}, 'a later start builds nothing');
  assert.throws(()=>setupPlan({...input,args:['--start','--no-launch']}),/Usage/);
});
// I-272 (Mac step 1): the one-sentence install runs setup.mjs from inside the user's Claude Code session.
test('setup.mjs keeps the same session lists as shared/brain/claude-session-env.ts (and so setup.ps1)', () => {
  assert.deepEqual([...CLAUDE_SESSION_MARKERS], [...sessionEnv.CLAUDE_SESSION_MARKERS]);
  assert.deepEqual([...CLAUDE_SESSION_PLUMBING], [...sessionEnv.CLAUDE_SESSION_PLUMBING]);
});
test('started inside a Claude Code session, its variables and plumbing are not passed on; the user\'s own choices stay; no marker, nothing dropped', () => {
  const user = { PATH: '/bin', HOME: '/Users/u', CLAUDE_PATH: '/u/claude', CLAUDE_CONFIG_DIR: '/u/.c', ANTHROPIC_BASE_URL: 'http://own', ANTHROPIC_MODEL: 'm' };
  assert.deepEqual(claudeSessionVariables(user), [], 'no marker: the user\'s own settings');
  assert.equal(withoutClaudeSession(user).env.ANTHROPIC_BASE_URL, 'http://own');
  const inSession = { ...user, CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'claude-desktop', CLAUDE_CODE_OAUTH_TOKEN: 't', ANTHROPIC_EXTRA_HEADERS: 'h', CLAUDE_CODE_SSE_PORT: '' };
  const { env, dropped } = withoutClaudeSession(inSession);
  assert.deepEqual(dropped, ['ANTHROPIC_BASE_URL', 'ANTHROPIC_EXTRA_HEADERS', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_OAUTH_TOKEN', 'CLAUDE_CODE_SSE_PORT']);
  for (const kept of ['PATH', 'HOME', 'CLAUDE_PATH', 'CLAUDE_CONFIG_DIR', 'ANTHROPIC_MODEL']) assert.equal(env[kept], inSession[kept], kept);
  assert.equal(inSession.CLAUDECODE, '1', 'the given environment is not changed');
  assert.deepEqual(claudeSessionVariables({ CLAUDECODE: '  ', ANTHROPIC_BASE_URL: 'x' }), [], 'an empty marker does not count');
});
test('the sign-in check reads loggedIn only, without the session\'s variables, and never throws', async () => {
  const seen = [];
  const answer = out => async (file, env) => { seen.push({ file, session: env.CLAUDECODE }); return out; };
  assert.equal(await claudeLoggedIn('/c', { CLAUDECODE: '1' }, answer('{"loggedIn":true,"email":"x"}')), true);
  assert.deepEqual(seen, [{ file: '/c', session: undefined }]);
  assert.equal(await claudeLoggedIn('/c', {}, answer('{"loggedIn":false}')), false);
  assert.equal(await claudeLoggedIn('/c', {}, answer('not json')), null);
  assert.equal(await claudeLoggedIn('/c', {}, async () => { throw new Error('ENOENT'); }), null);
});
test('app child environment preserves own login location and clears inherited mode/policy flags', () => {
  const original={CLAUDE_CONFIG_DIR:'/own/home',PATH:'/tools',ELECTRON_RUN_AS_NODE:'1',PSExecutionPolicyPreference:'test',OTHER:'keep'};
  const child=applicationEnvironment(original,path.resolve('/node/bin/node'),'/tools/claude');
  assert.equal(child.CLAUDE_CONFIG_DIR,original.CLAUDE_CONFIG_DIR);
  assert.equal(child.CLAUDE_PATH,'/tools/claude');
  assert.equal(child.OTHER,'keep');
  assert.equal(child.ELECTRON_RUN_AS_NODE,undefined);
  assert.equal(child.PSExecutionPolicyPreference,undefined);
  assert.equal(original.ELECTRON_RUN_AS_NODE,'1');
});
test('packaging is native, closed and never implicitly publishes', () => {
  for(const [os,arch,flag,format] of [['win32','x64','--win','portable'],['win32','arm64','--win','portable'],['darwin','x64','--mac','zip'],['darwin','arm64','--mac','zip'],['linux','x64','--linux','tar.gz']]) {
    assert.deepEqual(packagingArguments(os,arch,[flag,format,`--${arch}`]),[flag,format,`--${arch}`,'--publish','never']);
  }
  assert.deepEqual(packagingArguments('linux','x64',['--dir']),['--dir','--x64','--publish','never']);
  for(const args of [['--mac','zip','--x64'],['--linux','AppImage','--x64'],['--linux','tar.gz','--arm64'],['--linux','tar.gz','--x64','--publish','always']]) assert.throws(()=>packagingArguments('linux','x64',args));
});
// Fake file system and fake PATH only: no real claude is ever run.
const fakeIo = executables => ({
  stat: async f => { if (!executables.includes(f)) throw new Error('ENOENT'); return { isFile: () => true }; },
  access: async () => undefined,
});
test('Claude Code on PATH is found; PATH wins over install folders; CLAUDE_PATH wins over PATH', { skip: skipUnlessClaudeCode('chat') }, async () => {
  const onPath = path.posix.resolve('/opt/tools/claude');
  const local = '/home/u/.local/bin/claude';
  const io = fakeIo([onPath, local, '/explicit/claude']);
  const base = { platform: 'linux', home: '/home/u', io };
  assert.deepEqual(await findUnixClaude({ PATH: '/nope:/opt/tools' }, base), { status: 'found', path: onPath });
  assert.deepEqual(await findUnixClaude({ PATH: '/nope' }, base), { status: 'found', path: local });
  assert.equal((await findUnixClaude({ PATH: '/opt/tools', CLAUDE_PATH: '/explicit/claude' }, base)).path, path.posix.resolve('/explicit/claude'));
});
test('Claude Code missing gives a clear next step for the adapting agent', async () => {
  const result = await findUnixClaude({ PATH: '/nope' }, { platform: 'darwin', home: '/home/u', io: fakeIo([]) });
  assert.deepEqual(result, { status: 'missing', path: null });
  const hint = claudeNextStep(result.status);
  assert.match(hint, /CLAUDE_PATH/);
  assert.match(hint, /docs\/PORTING\.md section 5/);
});
test('an invalid CLAUDE_PATH stops with no fallback even when PATH has claude', async () => {
  const io = fakeIo([path.posix.resolve('/opt/tools/claude')]);
  const result = await findUnixClaude({ PATH: '/opt/tools', CLAUDE_PATH: '/typo/claude' }, { platform: 'linux', home: '/home/u', io });
  assert.deepEqual(result, { status: 'invalid-override', path: null });
  assert.match(claudeNextStep(result.status), /not an executable/);
});
test('version check reads only a version string and never throws', async () => {
  assert.equal(await claudeVersion('/x/claude', async () => '2.1.316 (Claude Code)\n'), '2.1.316');
  assert.equal(await claudeVersion('/x/claude', async () => 'garbage'), 'unknown');
  assert.equal(await claudeVersion('/x/claude', async () => { throw new Error('boom'); }), 'unknown');
});

test('other agents are recognised on PATH from a small table, only as a hint', async () => {
  const dsh = path.resolve('/bin2/dsh');
  const found = await findOtherAgents({ PATH: [path.resolve('/bin1'), path.resolve('/bin2')].join(path.delimiter) }, async f => f === dsh);
  assert.deepEqual(found.map(a => a.id), ['deepseek-harness']);
  assert.match(otherAgentHint(found), /Found DeepSeek Harness.*PORTING.*continues/);
  assert.match(otherAgentHint([]), /Install Claude Code.*PORTING/);
  const extra = await findOtherAgents({ PATH: path.resolve('/b') }, async f => f === path.resolve('/b/foo'), [...OTHER_AGENTS, { id: 'x', command: 'foo', label: 'Foo' }]);
  assert.deepEqual(extra.map(a => a.label), ['Foo']);
});

// I-272 step 1b: the editions for other agents on a Mac. The install script reads which agent this edition's chat uses from the
// edition file; another edition's agent is looked up as a file and never started by the shared code.
const OTHER = Object.freeze({ id: 'mumi-agent', command: 'mumi', program: 'Mumi CLI' });
const only = files => async file => files.includes(file);
test('the chat agent setup talks about is the edition file\'s chat slot', () => {
  assert.deepEqual({ ...CHAT_AGENT }, { id: SLOT_AGENTS.chat.id, command: SLOT_AGENTS.chat.command, program: SLOT_AGENTS.chat.program });
  assert.equal(CLAUDE_CODE_COMMAND, 'claude');
});
test('another agent\'s program: PATH first, then the usual install folders (Homebrew\'s only on a Mac); file metadata only', async () => {
  const asked = [];
  const isExecutable = files => async file => { asked.push(file); return files.includes(file); };
  const mac = { platform: 'darwin', home: '/Users/u' };
  assert.deepEqual(await findAgentProgram('mumi', { PATH: ':/first:/second:' }, { ...mac, isExecutable: isExecutable(['/second/mumi', '/opt/homebrew/bin/mumi']) }), { status: 'found', path: '/second/mumi' });
  assert.deepEqual(asked, ['/first/mumi', '/second/mumi'], 'an empty PATH item never means the working directory');
  // A Dock or Finder start: only the short system PATH.
  const short = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' };
  assert.equal((await findAgentProgram('mumi', short, { ...mac, isExecutable: only(['/Users/u/.local/bin/mumi', '/opt/homebrew/bin/mumi']) })).path, '/Users/u/.local/bin/mumi');
  assert.equal((await findAgentProgram('mumi', short, { ...mac, isExecutable: only(['/opt/homebrew/bin/mumi']) })).path, '/opt/homebrew/bin/mumi');
  assert.equal((await findAgentProgram('mumi', short, { ...mac, isExecutable: only(['/usr/local/bin/mumi']) })).path, '/usr/local/bin/mumi');
  assert.deepEqual(await findAgentProgram('mumi', short, { platform: 'linux', home: '/home/u', isExecutable: only(['/opt/homebrew/bin/mumi']) }), { status: 'missing', path: null });
  assert.equal((await findAgentProgram('mumi', { PATH: '/x', HOME: '/home/h' }, { platform: 'linux', isExecutable: only(['/home/h/.local/bin/mumi']) })).path, '/home/h/.local/bin/mumi', 'the home folder is HOME when none is given');
  // A command that is not a plain program name is never turned into a path.
  for (const odd of ['../mumi', 'a/b', '', 'Mumi', 'mumi run']) assert.deepEqual(await findAgentProgram(odd, short, { ...mac, isExecutable: async () => true }), { status: 'missing', path: null }, odd);
});
test('the edition\'s own part of setup is its own file under scripts/editions/<id>; an edition without one brings nothing', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sh-setup-unix-'));
  try {
    assert.deepEqual(await editionSetup(root, 'mumi'), {});
    await mkdir(path.join(root, 'scripts', 'editions', 'mumi'), { recursive: true });
    await writeFile(path.join(root, 'scripts', 'editions', 'mumi', 'setup-unix.mjs'), "export default { pathVariable: 'MUMI_PATH', signedIn: async file => ['asked ' + file] };\n");
    const own = await editionSetup(root, 'mumi');
    assert.equal(own.pathVariable, 'MUMI_PATH');
    assert.deepEqual(await own.signedIn('/x/mumi'), ['asked /x/mumi']);
    assert.deepEqual(await editionSetup(root, 'other'), {}, 'another edition\'s file is not this edition\'s');
    assert.deepEqual(await editionSetup(root, 'mumi', async () => ({})), {}, 'a file with no default export brings nothing');
  } finally { await rm(root, { recursive: true, force: true }); }
});
test('where the chat agent is: Claude Code its own way, another agent by its edition\'s lookup or the plain one', async () => {
  const mac = { platform: 'darwin', home: '/Users/u' };
  assert.deepEqual(await findChatAgent({ PATH: '/bin' }, { agent: OTHER, ...mac, isExecutable: only(['/opt/homebrew/bin/mumi']) }), { status: 'found', path: '/opt/homebrew/bin/mumi' });
  const seen = [];
  const own = { find: async (env, options) => { seen.push([env.PATH, options.platform]); return { status: 'found', path: '/own/place/mumi' }; } };
  assert.deepEqual(await findChatAgent({ PATH: '/bin' }, { agent: OTHER, own, ...mac }), { status: 'found', path: '/own/place/mumi' });
  assert.deepEqual(seen, [['/bin', 'darwin']]);
  // Claude Code keeps its own discovery (CLAUDE_PATH and all), whatever an edition file brings; another agent never reads CLAUDE_PATH.
  const claude = { id: 'claude-code', command: CLAUDE_CODE_COMMAND, program: 'Claude Code' };
  const io = fakeIo(['/explicit/claude']);
  assert.deepEqual(await findChatAgent({ PATH: '/nope', CLAUDE_PATH: '/typo' }, { agent: claude, own, platform: 'linux', home: '/home/u', io }), { status: 'invalid-override', path: null });
  assert.deepEqual(await findChatAgent({ PATH: '/nope', CLAUDE_PATH: '/explicit/claude' }, { agent: OTHER, ...mac, isExecutable: async () => false }), { status: 'missing', path: null });
});
test('another edition\'s agent is never started by setup: one line, and only the edition\'s own check adds more (not for a later start)', async () => {
  const never = async () => { throw new Error('the shared setup started or asked the agent'); };
  const base = { agent: OTHER, env: { PATH: '/bin' }, otherAgents: never, version: never, loggedIn: never };
  assert.deepEqual(await chatAgentReport({ ...base, found: { status: 'found', path: '/opt/homebrew/bin/mumi' } }), ['Mumi CLI: /opt/homebrew/bin/mumi']);
  assert.deepEqual(await chatAgentReport({ ...base, found: { status: 'missing', path: null } }),
    ['Mumi CLI (mumi) was not found. The app can start, but chat needs Mumi CLI installed and signed in (see START-HERE.md).']);
  const asked = [];
  const own = { signedIn: async (file, env) => { asked.push([file, env.PATH]); return ['Mumi CLI is signed in.']; } };
  assert.deepEqual(await chatAgentReport({ ...base, own, found: { status: 'found', path: '/x/mumi' } }), ['Mumi CLI: /x/mumi', 'Mumi CLI is signed in.']);
  assert.deepEqual(asked, [['/x/mumi', '/bin']]);
  assert.deepEqual(await chatAgentReport({ ...base, own, start: true, found: { status: 'found', path: '/x/mumi' } }), ['Mumi CLI: /x/mumi'], 'a later start only starts her');
  assert.deepEqual(await chatAgentReport({ ...base, own, found: { status: 'missing', path: null } }).then(lines => lines.length), 1, 'nothing to ask when the program is not there');
  assert.equal(asked.length, 1);
  assert.match(chatAgentLine(OTHER, { status: 'invalid-override', path: null }, 'MUMI_PATH'), /^Mumi CLI: MUMI_PATH points at something that is not an executable file\..*no fallback/);
});
test('Claude Code is still asked for its version and whether it is signed in, with the same sentences', async () => {
  const claude = { id: 'claude-code', command: CLAUDE_CODE_COMMAND, program: 'Claude Code' };
  const base = { agent: claude, env: { PATH: '/bin' }, version: async () => '2.1.316', otherAgents: async () => [] };
  // An edition's own check is never used for Claude Code.
  const own = { signedIn: async () => { throw new Error('not for Claude Code'); } };
  const found = { status: 'found', path: '/u/.local/bin/claude' };
  assert.deepEqual(await chatAgentReport({ ...base, own, found, loggedIn: async () => true }), ['Claude Code: /u/.local/bin/claude (version 2.1.316)',
    'Claude Code reports that you are signed in. Chat will use your own login; this does not prove a reply works yet.']);
  const out = await chatAgentReport({ ...base, found, loggedIn: async () => false });
  assert.match(out[1], /^Claude Code is installed but not signed in\. Sign in once: run "claude" in a terminal/);
  assert.equal((await chatAgentReport({ ...base, found, loggedIn: async () => null })).length, 1, 'cannot tell: no sentence about signing in');
  const missing = await chatAgentReport({ ...base, found: { status: 'missing', path: null }, loggedIn: async () => { throw new Error('nothing to ask'); } });
  assert.match(missing[0], /Install Claude Code/);
  assert.match(missing[1], /^Claude Code: missing\. Claude Code was not found on CLAUDE_PATH, PATH/);
});
test('the found program is passed on in the agent\'s own variable, or not at all when it has none', () => {
  const node = path.resolve('/node/bin/node');
  const withOwn = applicationEnvironment({ PATH: '/tools' }, node, '/opt/homebrew/bin/mumi', 'MUMI_PATH');
  assert.equal(withOwn.MUMI_PATH, '/opt/homebrew/bin/mumi');
  assert.equal(withOwn.CLAUDE_PATH, undefined);
  const none = applicationEnvironment({ PATH: '/tools' }, node, '/opt/homebrew/bin/mumi', null);
  assert.deepEqual(Object.keys(none), ['PATH'], 'no variable: the app looks the program up itself');
  assert.equal(applicationEnvironment({ PATH: '/tools' }, node, null, 'MUMI_PATH').MUMI_PATH, undefined);
});
