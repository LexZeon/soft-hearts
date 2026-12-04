// I-246 step 3: the features an edition can lack (shared/foundation/edition.json `lacks`), the model names from the slot's agent and who
// the channel says forwarded a call. The Claude edition (this process) lacks nothing and shows what it showed before; the made-up edition
// (tests/fixtures/edition-test.json, in a child process) lacks task execution and the assistant: no entrance, no setting, the channel
// and the handbook say so, the host refuses. And item by item (plan section 7, line 1): nothing in the lacks list or the edition file can
// change a default of the senses or of task execution.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { probeEdition } from './helpers/edition-lacks-probe';
import { LACKABLE, LACKABLE_WORDS } from '../shared/foundation/edition-features.mjs';
import { EDITION, EDITION_FIELDS } from '../shared/foundation/edition.mjs';
import { PAGE_NEEDS } from '../src/settings/control-navigation-state';
import { TAKE_ME_THERE_NEEDS } from '../shared/initiative/take-me-there';
import { CAPABILITY_NEEDS } from '../shared/settings/capability-parts';
import { answeredWithout } from '../electron/safety/edition-lacks';
import { createConversionTools } from '../electron/cards/character-convert/tools';
import { skipUnlessClaudeEdition } from './helpers/edition-skips';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let lanternProbe: Record<string, any> | undefined;
function lantern(): Record<string, any> {
  if (lanternProbe) return lanternProbe;
  const run = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'tests/helpers/edition-override-hook.mjs')).href, '--import', 'tsx',
    path.join(root, 'tests/helpers/edition-lacks-probe.ts')], {
    cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, timeout: 180_000, windowsHide: true,
    env: { ...process.env, SOFT_HEARTS_TEST_EDITION_FILE: path.join(root, 'tests/fixtures/edition-test.json') },
  });
  assert.equal(run.status, 0, run.stderr.slice(-2000));
  return (lanternProbe = JSON.parse(run.stdout));
}

const SAID = { tasks: LACKABLE.tasks.said, assistant: LACKABLE.assistant.said };

test('the Claude edition lacks nothing and shows what it showed: both pages, the items as written, the Claude model names', { skip: skipUnlessClaudeEdition() }, async () => {
  const claude = await probeEdition();
  assert.deepEqual(claude.lacks, []);
  assert.deepEqual(claude.navigation, ['chat', 'characters', 'appearance', 'memory', 'providers', 'agent', 'assistant', 'privacy']);
  assert.match(claude.capabilities.claude_tasks.description, /^任务执行会运行命令、读写文件，永远不开放给内部通道和聊天/);
  assert.equal(claude.capabilities.character_convert.level, 'user-words');
  assert.equal(claude.capabilities.character_convert.channel, true);
  assert.deepEqual(claude.takeMeThere, { tasks: 'claude-tasks', folder: 'task-folder', assistant: 'touching-help', screen: 'screen' });
  assert.deepEqual(claude.controlPage, { tasks: { page: 'claude-tasks' }, assistant: { page: 'claude-assistant' }, convert: { page: 'convert-character' }, screen: { page: 'screen' } });
  assert.deepEqual(claude.models, { choices: [['', 'Opus（默认）'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku'], ['follow-default', '跟随 Claude Code 的默认']],
    implied: 'opus', empty: 'opus', label: 'Opus', offered: ['sonnet', 'haiku'], small: 'haiku', picture: 'haiku' });
  assert.equal(claude.channel.link, 'self', 'the app registers itself (I-014)');
  assert.equal(claude.channel.undoTitle, '撤回 Claude 最近一次');
  // The task handlers are the real ones: the switch the file says, the service asked.
  assert.equal(claude.tasks.switchOn, true);
  assert.ok(claude.tasks.used.includes('start'));
});

test('an edition that lacks the tasks and the assistant: no page, no 带我去, the items say so, the channel refuses them', () => {
  const words = lantern();
  assert.deepEqual(words.lacks, ['tasks', 'assistant']);
  assert.deepEqual(words.said, SAID);
  assert.deepEqual(words.navigation, ['chat', 'characters', 'appearance', 'memory', 'providers', 'privacy'], 'the two entrances are gone');
  for (const [id, said] of [['claude_tasks', SAID.tasks], ['claude_assistant', SAID.assistant], ['character_convert', SAID.assistant]])
    assert.deepEqual(words.capabilities[id], { level: 'never', channel: false, description: said }, id);
  assert.equal(words.capabilities.preview.channel, true, 'everything else as it was');
  assert.deepEqual(words.takeMeThere, { tasks: null, folder: null, assistant: null, screen: 'screen' }, 'she offers no button to a page that is not there');
  assert.deepEqual(words.controlPage, { tasks: { refused: SAID.tasks }, assistant: { refused: SAID.assistant }, convert: { refused: SAID.assistant }, screen: { page: 'screen' } });
});

test('an edition without task execution: the switch stays off whatever a file says, every handler answers without the service', async () => {
  const { tasks } = lantern(), claude = await probeEdition();
  assert.equal(tasks.switchFresh, false);
  assert.equal(tasks.switchOn, false, 'a claude-tasks.json saying on is ignored');
  assert.deepEqual(tasks.methods, claude.tasks.methods, 'every handler is still answered, under the same names');
  assert.deepEqual(tasks.enabled, { value: false });
  assert.deepEqual(tasks.list, { value: [] });
  assert.deepEqual(tasks.capabilities, { value: { authenticated: false, login: 'none', computerControl: false, reason: SAID.tasks, enabled: false } });
  for (const what of ['start', 'propose', 'turnOn']) assert.deepEqual(tasks[what], { refused: SAID.tasks }, what);
  assert.deepEqual(tasks.used, [], 'the task service was never asked for anything');
});

test('an edition without the assistant: its handlers keep their names and refuse, their own operations never run; the conversion tools say so', async () => {
  // The registrar the assistant and the task IPC register through on such an edition (electron/safety/edition-lacks.ts).
  const registered = new Map<string, { operation: () => unknown; controlOnly?: boolean }>();
  let ran = 0;
  const register = answeredWithout((method, operation, controlOnly) => { registered.set(method, { operation: operation as () => unknown, controlOnly }); },
    SAID.assistant, { assistantGet: () => 'answer' });
  register('assistantGet', () => { ran++; return 'own'; });
  register('assistantSend', () => { ran++; }, false);
  assert.deepEqual([...registered.keys()], ['assistantGet', 'assistantSend']);
  assert.equal(registered.get('assistantSend')!.controlOnly, false, 'registered as its module asked');
  assert.equal(registered.get('assistantGet')!.operation(), 'answer');
  assert.throws(registered.get('assistantSend')!.operation, (error: Error) => error.message === SAID.assistant);
  assert.equal(ran, 0, 'the module\'s own operation never runs');
  const tools = createConversionTools(() => null, SAID.assistant);
  assert.deepEqual(tools.map(tool => tool.name), ['prepare_character_conversion', 'convert_character_language', 'get_character_conversion', 'cancel_character_conversion'], 'still listed');
  for (const tool of tools) {
    const step = (tool as unknown as { prepare?: (input: unknown) => unknown }).prepare ?? (tool as unknown as { run?: (input: unknown) => unknown }).run;
    await assert.rejects(async () => step!.call(tool, { characterId: 'card-1', language: 'en', names: [] }), (error: Error) => error.message === SAID.assistant, tool.name);
  }
});

test('the model names come from the slot\'s agent; the channel says who forwarded a call in the channel agent\'s names', () => {
  const words = lantern();
  assert.deepEqual(words.models, { choices: [['', 'Aria Large（默认）'], ['aria-mid', 'Aria Mid'], ['follow-default', '跟随 Aria Shell 的默认']],
    implied: 'aria-large', empty: 'aria-large', label: 'Aria Large', offered: ['aria-mid'], small: 'aria-mini', picture: 'aria-eye' });
  assert.deepEqual(words.channel, { catalogSaysClaude: false, shimSaysClaude: false, undoTitle: '撤回 Aria 最近一次', link: 'install' });
});

test('item by item: nothing the edition file or its lacks list holds can change a default of the senses or of task execution', async () => {
  const sense = /camera|screen|microphone|mic|audio|voice|listen|vision|look|sense|perception|default|enable|allow|permission|consent|spend|limit|on$|off$/i;
  // The closed vocabulary: each word only takes a feature away, and none names a sense, a switch or a default.
  assert.deepEqual([...LACKABLE_WORDS], ['tasks', 'assistant']);
  for (const word of LACKABLE_WORDS) {
    assert.doesNotMatch(word, sense, word);
    assert.match(LACKABLE[word].said, /^这一版没有/, word);
    assert.ok(LACKABLE[word].group === 3 || LACKABLE[word].group === 4, `${word} is a brain-interface group of the channel or the tasks`);
  }
  // Every place that reads the list maps it to the closed vocabulary only.
  for (const [where, needs] of [['pages', PAGE_NEEDS], ['take-me-there', TAKE_ME_THERE_NEEDS], ['capabilities', CAPABILITY_NEEDS]] as const)
    for (const [item, word] of Object.entries(needs)) assert.ok(LACKABLE_WORDS.includes(word as never), `${where}: ${item} -> ${word}`);
  // No field of the file is a sense, a default or a switch (proof 4 of step 1 checks the names; this is the same list, read again here).
  for (const field of EDITION_FIELDS) assert.doesNotMatch(field.replace(/<id>|<model>/g, ''), /default|enable|allow|consent|camera|screen|microphone|perception|sense|spend|limit/i, field);
  // The defaults themselves, with everything lacked: the settings (every sense among them), 三方互通, the task switch.
  const claude = await probeEdition(), words = lantern();
  assert.deepEqual(words.defaults, JSON.parse(JSON.stringify(claude.defaults)), 'the same defaults under an edition that lacks everything');
  assert.equal(words.tasks.switchFresh, false); assert.equal(claude.tasks.switchFresh, false);
});

test('only hiding and refusing read the lacks list: every reader is one of these files', () => {
  const allowed = new Set(['shared/foundation/edition.mjs', 'shared/foundation/edition-features.mjs', 'shared/settings/capability-parts.ts', 'shared/initiative/take-me-there.ts',
    'src/settings/control-navigation-state.ts', 'src/settings/panel-registry.ts', 'src/settings/home.ts', 'src/settings/home-cards.ts' /* I-264: the assistant box and the 感知 cards only hide when the edition lacks the feature */, 'src/wiring/control-window-wiring.ts', 'src/cards/CharacterPage.ts', 'electron/safety/claude-tasks/ipc.ts',
    'electron/safety/agent-channel/electron-wiring.ts', 'electron/wiring/safety-wiring.ts',
    // I-246 shared pieces: the packaged smoke leaves out the pages an edition lacks (it only hides).
    'scripts/lib/control-navigation.mjs']);
  const readers: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const next = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(next);
      else if (/\.(?:ts|mts|mjs)$/.test(entry.name) && !/\.d\.m?ts$/.test(entry.name)
        && /\beditionHas\(|\beditionLacksText\(|\.lacks\b/.test(readFileSync(path.join(root, next), 'utf8'))) readers.push(next);
    }
  };
  for (const top of ['electron', 'shared', 'src', 'scripts']) walk(top);
  assert.deepEqual(readers.filter(file => !allowed.has(file)), [], 'a new reader of the lacks list: make sure it only hides or refuses, then add it here');
});
