// I-246 step 1, proof 3: under a made-up edition (tests/fixtures/edition-test.json, loaded in a child process through
// tests/helpers/edition-override-hook.mjs) every sentence the collector finds takes the made-up names, except the places on the
// small allow-list scripts/dev/edition-leftovers.json, each with its reason.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkLeftovers, leftovers, readRules } from './helpers/edition-leftovers';
import { EDITION } from '../shared/foundation/edition.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function wordsUnder(editionFile: string): Record<string, any> {
  const run = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'tests/helpers/edition-override-hook.mjs')).href, '--import', 'tsx',
    path.join(root, 'tests/helpers/edition-words.ts'), '--print', '--full'], {
    cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 240_000, windowsHide: true,
    env: { ...process.env, SOFT_HEARTS_TEST_EDITION_FILE: editionFile },
  });
  assert.equal(run.status, 0, run.stderr.slice(-2000));
  return JSON.parse(run.stdout);
}

let lantern: Record<string, any> | undefined;
const fake = () => (lantern ??= wordsUnder(path.join(root, 'tests/fixtures/edition-test.json')));

test('the made-up edition really reaches the code: the screen copy, the channel and the identity take its names', () => {
  const words = fake();
  assert.deepEqual(words.ui.named['Claude 助手'], ['Aria 助手', 'Aria assistant']);
  const program = Object.entries(words.ui.named as Record<string, string[]>).find(([key]) => key.includes('Claude Code'));
  assert.ok(program && program[1][0].includes('Aria Shell') && !program[1].some(text => text.includes('Claude')), 'the program name is swapped too');
  assert.deepEqual(words.channel.serverNames, ['paper-lantern', 'paper-lantern-dev', 'paper-lantern']);
  assert.match(words.channel.initialize.result.instructions, /正在运行的 paper lantern 桌宠/);
  // I-246 step 3: who forwarded it. The tool list, its descriptions and the instructions name the channel slot's agent.
  assert.match(words.channel.initialize.result.instructions, /显示“由 Aria 操作”/);
  assert.doesNotMatch(JSON.stringify(words.channel), /\bClaude\b/, 'no Claude in anything the user\'s agent is given');
  assert.ok(words.channel.tools.some(([, , description]: string[]) => description.includes('由 Aria 操作')));
  // The names constants are no longer the Claude edition's, so nothing of the identity modules is collected any more.
  assert.equal(words.exports['scripts/lib/app-identity.mjs'], undefined);
  assert.equal(words.rendered['electron/desktop-shortcut.ts'], undefined);
  assert.equal(words.rendered['electron/profile.ts'], undefined);
});

test('no screen copy says the Claude edition\'s names, and every other leftover is on the allow-list, which has no unused rule', () => {
  const found = leftovers(fake());
  assert.deepEqual(found.filter(item => item.where.startsWith('ui:')), [], 'the copy tables on screen');
  const { unallowed, unused } = checkLeftovers(found, readRules());
  assert.deepEqual(unallowed.map(item => `${item.where} (${item.kind}): ${item.text.slice(0, 100)}`), [],
    'build these from the edition file (scripts/lib/app-identity.mjs, shared/foundation/assistant-name.ts) or add a rule with a reason');
  // On another edition the plain-data copies (edition-copies) already hold that edition's names, so their rule has nothing to allow.
  assert.deepEqual(EDITION.id === 'claude' ? unused : unused.filter(id => id !== 'edition-copies'), [], 'a rule nothing needs: take it out of scripts/dev/edition-leftovers.json');
  for (const rule of readRules()) assert.ok(rule.why.length > 40, rule.id);
});

test('the guard fires on a new hard-coded name in the app', () => {
  const words = { rendered: { 'electron/brain/new-notice.ts': ['soft hearts next 打不开了'], 'src/settings/new.ts': ['问问你的 Claude'] },
    ui: { named: { x: ['soft hearts next', 'x'] } }, exports: {}, channel: {} };
  const found = leftovers(words);
  const { unallowed } = checkLeftovers(found, readRules());
  assert.deepEqual(unallowed.map(item => item.where).sort(), ['rendered:electron/brain/new-notice.ts', 'rendered:src/settings/new.ts', 'ui:x']);
});
