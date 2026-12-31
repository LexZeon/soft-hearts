// The English screen keeps no Chinese where the internal channel says what Claude just did and offers to undo it
// (docs/claude/2026-12-26-small-after-package.md). Names the user typed stay as typed.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { registerUiMessages, setUiLanguage } from '../shared/foundation/ui-language';
import { agentChannelStatusText } from '../src/safety/AgentChannelPanel';
import { uiHostLine, uiUndoLabel } from '../src/foundation/host-line';
import catalog from '../shared/safety/agent-channel-catalog.json';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { sourceFiles } from './helpers/source-files';
import { readFileSync } from 'node:fs';

registerUiMessages({ en: ENGLISH_UI_COPY });
setUiLanguage('en');
after(() => setUiLanguage('zh-CN'));
const HAN = /\p{Script=Han}/u;

test('the latest action of the internal channel is all English, for every tool and every outcome', () => {
  for (const tool of catalog.tools) for (const outcome of ['allowed', 'denied', 'failed', 'invalid'] as const) {
    const said = agentChannelStatusText({ enabled: true, listening: true, connections: 1, lastAction: { tool: tool.name, title: tool.title, tier: 'confirm', outcome, at: 0 } } as never, 0);
    assert.doesNotMatch(said, HAN, `${tool.name} ${outcome}`);
  }
});

test('every kind of undo the channel offers is said in English and keeps the names', () => {
  const lines = ['换回「小满」', '把她的反应倾向改回原来的值', '把「小满」重新关联到「模型甲」', '把「小满」从回收站找回来', '把「小满」删掉的记忆放回去',
    '把她记得的歌放回去', '关掉麦克风', '把「小满」的模型换回「模型甲」'];
  for (const line of lines) {
    const said = uiUndoLabel(line);
    assert.doesNotMatch(said.replaceAll('小满', '').replaceAll('模型甲', ''), HAN, `${line} -> ${said}`);
    for (const name of ['小满', '模型甲']) if (line.includes(name)) assert.ok(said.includes(name), `${said} lost ${name}`);
  }
  assert.equal(uiUndoLabel('没见过的一句'), '没见过的一句');
});

test('no undo label in the source is left without English: they are counted there, not in a list here', () => {
  const offered = sourceFiles('electron').filter(file => file.endsWith('.ts')).flatMap(file => [...readFileSync(file, 'utf8').matchAll(/offerUndo\(\{ label: ([^\n]*?)(?:, run:|, \w+: |$)/gmu)].map(found => found[1]));
  const labels = offered.flatMap(code => [...code.matchAll(/'([^'\n]+)'|`([^`\n]+)`/gu)].map(found => found[1] ?? found[2])).map(label => label.replace(/\$\{[^}]*\}/gu, 'Name'));
  assert.ok(labels.length >= 16, `found only ${labels.length}`);
  for (const label of labels) assert.doesNotMatch(uiUndoLabel(label), HAN, `${label} -> ${uiUndoLabel(label)}`);
});

test('no refused undo and no stopped voice change is left without English, and the names in it stay', () => {
  const said = sourceFiles('electron').filter(file => /agent-channel[\\/]/u.test(file) && file.endsWith('.ts')).flatMap(file => readFileSync(file, 'utf8').split('\n').filter(line => /unavailable/u.test(line) || /^\s+(?:throw|:) /u.test(line)))
    .flatMap(line => [...line.matchAll(/'([^'\n]+)'|`([^`\n]+)`/gu)].map(found => found[1] ?? found[2])).filter(line => /没有撤回|可以撤回的操作了|没有继续写角色卡|声音.*变了，.*(?:什么都没改|没有改动)|还没写进这个角色/u.test(line));
  assert.ok(said.length >= 24, `found only ${said.length}`);
  for (const line of said) {
    const shown = line.replace(/\$\{[^}]*\}/gu, '小满'), english = uiHostLine(shown);
    assert.doesNotMatch(english.replaceAll('小满', ''), HAN, `${line} -> ${english}`);
    if (shown.includes('小满')) assert.ok(english.includes('小满'), `${english} lost the name`);
  }
  assert.equal(uiHostLine('「删除」的声音之后又改过了，没有撤回。'), '删除’s voice was changed again since, so nothing was undone.', 'a character of that name');
  assert.doesNotMatch(uiHostLine('麦克风之后又改过了，没有撤回。'), HAN, 'our own name of the sense');
});

test('a name that is also a word of the interface stays the name', () => {
  assert.equal(uiUndoLabel('换回「删除」'), 'Switch back to “删除”');
});
