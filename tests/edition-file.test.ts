// I-246 step 1: the edition file (shared/foundation/edition.json) and its loader. Proof 4: the file can hold names only, so no edition
// can turn a sense, task execution, spending or any other safety default on through it. Also: the copies in files that cannot import it
// (launchers, package.json, the channel catalog) follow it, and the packaged channel shim finds it.
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { EDITION, EDITION_FIELDS, OPTIONAL_EDITION_FIELDS, SLOT_GROUPS, parseEdition, slotAgent } from '../shared/foundation/edition.mjs';
import { CATALOG_FILE, LINES_FILE, checkLaunchers, readLines, writeLaunchers } from '../scripts/lib/edition-copies.mjs';
import { skipUnlessClaudeEdition } from './helpers/edition-skips';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const raw = () => JSON.parse(readFileSync(path.join(root, 'shared/foundation/edition.json'), 'utf8'));
/** The chat slot's agent of a raw edition file (the Claude Code one on the Claude edition): the checks hold for any edition. */
const chatAgent = (file: any) => file.agents[file.slots.chat];
const testEdition = () => JSON.parse(readFileSync(path.join(root, 'tests/fixtures/edition-test.json'), 'utf8'));

/** Every leaf of a parsed file as [path, value]; agent ids are shown as <id>, model names as <model>, list items as [] (I-246 step 3). */
function leaves(value: unknown, at = '', out: [string, unknown][] = []): [string, unknown][] {
  if (Array.isArray(value)) {
    if (!value.length) out.push([`${at}[]`, '']); // an empty list is still the field
    for (const inner of value) out.push([`${at}[]`, inner]);
  } else if (value && typeof value === 'object') {
    const named = (key: string) => at === 'agents' ? '<id>' : at.endsWith('.models.choices') ? '<model>' : key;
    for (const [key, inner] of Object.entries(value)) leaves(inner, at ? `${at}.${named(key)}` : key, out);
  } else out.push([at, value]);
  return out;
}

test('proof 4: the file holds names only, at fixed fields, and none of them can be a switch, a default or a limit', () => {
  // The whole shape, pinned: a new field means changing this list on purpose, with the reason in review.
  assert.deepEqual([...EDITION_FIELDS], [
    'about', 'schema', 'id',
    'product.name', 'product.packageName', 'product.appId',
    'product.profileFolders.stable', 'product.profileFolders.development',
    'product.shortcuts.stable', 'product.shortcuts.development', 'product.shortcuts.source',
    'product.channelServers.stable', 'product.channelServers.development',
    'agents.<id>.name', 'agents.<id>.program', 'agents.<id>.command',
    'slots.chat', 'slots.smallCalls', 'slots.channel', 'slots.tasks',
    // I-246 step 3: the model names of each agent (brain interface group 2) and the closed list of features this edition lacks.
    'agents.<id>.models.chat', 'agents.<id>.models.chatLabel', 'agents.<id>.models.small', 'agents.<id>.models.picture', 'agents.<id>.models.choices.<model>',
    'lacks[]',
    // I-246 shared pieces: which of its model names take pictures (a list of names; the perception switches still decide everything).
    'agents.<id>.models.pictures[]',
    // I-246 shared pieces: how the agent is signed in (a closed list: program / api-key; optional, "program" when absent).
    'agents.<id>.signIn',
  ]);
  assert.deepEqual([...OPTIONAL_EDITION_FIELDS], ['agents.<id>.models.pictures[]', 'agents.<id>.signIn']);
  const found = leaves(raw());
  const fields = [...new Set(found.map(([at]) => at))];
  assert.deepEqual(fields.filter(at => !EDITION_FIELDS.includes(at)), [], 'the committed file has only these fields');
  assert.deepEqual(EDITION_FIELDS.filter(at => !fields.includes(at) && !OPTIONAL_EDITION_FIELDS.includes(at)), [], 'and every one that is not optional');
  // Every value is a string, the schema number aside: there is no boolean or number a default could be.
  for (const [at, value] of found) assert.ok(typeof value === 'string' || (at === 'schema' && value === 1), `${at} is ${typeof value}`);
  // No field is named like a switch, a default, a limit or a permission.
  const switchy = /default|enable|disable|allow|deny|permit|permission|consent|auto|perception|sense|camera|screen|microphone|audio|voice|tts|spend|cost|price|budget|quota|limit|cap\b|key|token|secret|safe|privacy|on$|off$/i;
  for (const field of EDITION_FIELDS) assert.doesNotMatch(field.split('.').filter(part => part !== '<id>' && part !== '<model>').join('.'), switchy, field);
});

test('proof 4: anything outside the closed schema is refused, so a default cannot be smuggled in', () => {
  const tries: [string, (file: any) => void][] = [
    ['a top-level switch', f => { f.perceptionDefault = true; }],
    ['a product field', f => { f.product.cameraOn = 'on'; }],
    ['a number where a name goes', f => { f.product.name = 1; }],
    ['a boolean where a name goes', f => { chatAgent(f).command = true; }],
    ['an agent field', f => { chatAgent(f).allowTools = 'yes'; }],
    ['a slot that is not a brain-interface group', f => { f.slots.screenWatch = f.slots.chat; }],
    ['a nested object in a folder', f => { f.product.profileFolders.stable = { path: 'x' }; }],
    ['a second schema', f => { f.schema = 2; }],
  ];
  for (const [what, edit] of tries) {
    const file = raw();
    edit(file);
    assert.throws(() => parseEdition(file), /Edition file:/, what);
  }
});

test('names are checked: folders, ids and servers are slugs, shown names are one line and safe as Windows file names', () => {
  const bad: [string, (file: any) => void][] = [
    ['a path in a folder name', f => { f.product.profileFolders.stable = '..\\soft-hearts'; }],
    ['the same folder twice (Windows ignores case)', f => { f.product.profileFolders.development = f.product.profileFolders.stable.toUpperCase(); }],
    ['a shortcut that is not a link', f => { f.product.shortcuts.source = `${f.product.name}.exe`; }],
    ['two equal shortcuts', f => { f.product.shortcuts.stable = f.product.shortcuts.source; }],
    ['a slash in the product name', f => { f.product.name = 'soft/hearts'; }],
    ['a product name the ASCII launchers cannot hold', f => { f.product.name = 'soft hearts 下一版'; }],
    ['a line break in an agent name', f => { chatAgent(f).name = 'Clau\nde'; }],
    ['a command with a space', f => { chatAgent(f).command = 'claude code'; }],
    ['a slot naming no agent', f => { f.slots.tasks = 'nobody'; }],
    ['an agent no slot uses', f => { f.agents.spare = { ...chatAgent(f), name: 'Spare', program: 'Spare', command: 'spare' }; }],
    ['a model with a space', f => { chatAgent(f).models.small = 'big model'; }],
    ['the chat model offered twice', f => { chatAgent(f).models.choices[chatAgent(f).models.chat] = 'Again'; }],
    ['a model choice that is not a label', f => { chatAgent(f).models.choices['other-model'] = true; }],
    ['models missing a tier', f => { delete chatAgent(f).models.picture; }],
    ['a switch among the models', f => { chatAgent(f).models.cameraDefault = 'on'; }],
    ['a sign-in outside the list', f => { chatAgent(f).signIn = 'none'; }],
    ['a key where the sign-in goes', f => { chatAgent(f).signIn = 'sk-1234567890'; }],
    ['a word lacks cannot hold', f => { f.lacks = ['camera']; }],
    ['lacks as a switch', f => { f.lacks = { tasks: true }; }],
    ['a feature lacked twice', f => { f.lacks = ['tasks', 'tasks']; }],
    ['a missing field', f => { delete f.product.channelServers.development; }],
    ['padding around a name', f => { f.product.name = ` ${f.product.name}`; }],
  ];
  for (const [what, edit] of bad) {
    const file = raw();
    edit(file);
    assert.throws(() => parseEdition(file), /Edition file:/, what);
  }
  assert.deepEqual(parseEdition(testEdition()).product.name, 'paper lantern', 'the made-up test edition is a valid file');
});

test('the loaded edition is frozen, and every slot is one of the brain interface groups 1 to 4', { skip: skipUnlessClaudeEdition() }, () => {
  assert.ok(Object.isFrozen(EDITION) && Object.isFrozen(EDITION.product.profileFolders) && Object.isFrozen(EDITION.agents['claude-code']));
  assert.deepEqual(SLOT_GROUPS, { chat: 1, smallCalls: 2, channel: 3, tasks: 4 });
  for (const slot of Object.keys(SLOT_GROUPS) as (keyof typeof SLOT_GROUPS)[])
    assert.deepEqual(slotAgent(slot), { id: 'claude-code', name: 'Claude', program: 'Claude Code', command: 'claude',
      models: { chat: 'opus', chatLabel: 'Opus', small: 'haiku', picture: 'haiku', choices: { sonnet: 'Sonnet', haiku: 'Haiku' }, pictures: ['opus', 'sonnet', 'haiku'] }, signIn: 'program' });
  assert.throws(() => slotAgent('install' as never), /Unknown slot/);
  const lantern = parseEdition(testEdition());
  assert.deepEqual(slotAgent('chat', lantern), { id: 'aria-shell', name: 'Aria', program: 'Aria Shell', command: 'aria',
    models: { chat: 'aria-large', chatLabel: 'Aria Large', small: 'aria-mini', picture: 'aria-eye', choices: { 'aria-mid': 'Aria Mid' }, pictures: ['aria-large', 'aria-eye'] }, signIn: 'program' });
  assert.deepEqual([...EDITION.lacks], [], 'the Claude edition has every feature');
  assert.deepEqual([...lantern.lacks], ['tasks', 'assistant']);
});

test('the launchers, package.json and the channel catalog hold exactly this edition\'s names', { skip: skipUnlessClaudeEdition() }, () => {
  assert.deepEqual(checkLaunchers(root), []);
  const listed = readLines(root);
  for (const file of ['scripts/setup.ps1', 'scripts/desktop-shortcut.ps1', 'scripts/desktop-shortcut-offer.ps1', 'start-soft-hearts.cmd', 'promote-to-stable.cmd'])
    assert.ok(listed[file]?.length, `${file} is in ${LINES_FILE}`);
});

const COPIED = [...Object.keys(JSON.parse(readFileSync(path.join(root, LINES_FILE), 'utf8')).files), 'package.json', CATALOG_FILE, LINES_FILE];
function copyTree(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'sh-edition-copies-'));
  for (const file of COPIED) { mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); cpSync(path.join(root, file), path.join(dir, file)); }
  return dir;
}

test('proof 3 for the copies: --write under a made-up edition leaves no Claude-edition name in a launcher line, package.json or the catalog', { skip: skipUnlessClaudeEdition() }, () => {
  const dir = copyTree();
  try {
    const lantern = parseEdition(testEdition());
    assert.ok(checkLaunchers(dir, lantern).length > 10, 'before the rewrite every copy is stale for the made-up edition');
    const changed = writeLaunchers(dir, lantern);
    assert.deepEqual(changed.sort(), [...Object.keys(readLines(dir)), 'package.json', CATALOG_FILE].sort());
    assert.deepEqual(checkLaunchers(dir, lantern), []);
    for (const file of COPIED.filter(f => f !== LINES_FILE)) {
      const text = readFileSync(path.join(dir, file), 'utf8');
      for (const line of text.split(/\r?\n/))
        assert.doesNotMatch(line, /soft hearts next|soft-hearts-next|soft-hearts-claude|io\.softhearts\.next/, `${file}: ${line.trim().slice(0, 100)}`);
    }
    // The .cmd launchers keep their CRLF line ends and stay ASCII.
    for (const file of ['start-soft-hearts.cmd', 'promote-to-stable.cmd']) {
      const bytes = readFileSync(path.join(dir, file));
      assert.ok(bytes.every(byte => byte < 0x80) && !/(?<!\r)\n/.test(bytes.toString('latin1')), file);
    }
    assert.match(readFileSync(path.join(dir, 'scripts/setup.ps1'), 'latin1'), /\$package\.name -ne 'paper-lantern'/);
    // And back: the Claude edition's names come back byte for byte.
    writeLaunchers(dir, EDITION);
    for (const file of COPIED) assert.equal(readFileSync(path.join(dir, file), 'utf8'), readFileSync(path.join(root, file), 'utf8'), file);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a launcher line that names the edition but is not listed, or a stale listed line, is reported', { skip: skipUnlessClaudeEdition() }, () => {
  const dir = copyTree();
  try {
    const cmd = path.join(dir, 'start-soft-hearts.cmd');
    writeFileSync(cmd, readFileSync(cmd, 'utf8') + 'echo soft hearts next says hello\r\n');
    const pkg = path.join(dir, 'package.json');
    writeFileSync(pkg, readFileSync(pkg, 'utf8').replace('"productName": "soft hearts next"', '"productName": "soft hearts"'));
    const problems = checkLaunchers(dir);
    assert.ok(problems.some(p => p.includes('start-soft-hearts.cmd: names the edition but is not in')), problems.join('\n'));
    assert.ok(problems.some(p => p.includes('package.json build.productName')), problems.join('\n'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the packaged layout: the channel shim in resources/agent-channel finds the edition file in resources/shared/foundation', { skip: skipUnlessClaudeEdition() }, async () => {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const resources = mkdtempSync(path.join(tmpdir(), 'sh-edition-resources-'));
  try {
    // Copy exactly what package.json's extraResources ship for the channel and the edition file.
    for (const entry of pkg.build.extraResources as { from: string; to: string; filter?: string[] }[]) {
      if (entry.from.startsWith('docs')) continue;
      const files = entry.filter ? entry.filter.map(name => [path.join(entry.from, name), path.join(entry.to, name)]) : [[entry.from, entry.to]];
      for (const [from, to] of files) { mkdirSync(path.dirname(path.join(resources, to)), { recursive: true }); cpSync(path.join(root, from), path.join(resources, to)); }
    }
    const shim = await import(pathToFileURL(path.join(resources, 'agent-channel', 'soft-hearts-mcp.mjs')).href);
    assert.equal(shim.PROFILE_FOLDER, 'soft-hearts-claude');
    const wire = await import(pathToFileURL(path.join(resources, 'agent-channel', 'agent-channel-wire.mjs')).href);
    assert.equal(wire.WIRE_APP, 'soft-hearts-next');
  } finally { rmSync(resources, { recursive: true, force: true }); }
});
