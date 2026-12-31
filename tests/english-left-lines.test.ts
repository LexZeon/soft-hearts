// Lines the English interface showed in Chinese because the main process or a data file wrote them (2026-12-22): src/foundation/host-line.ts
// and shared/foundation/ui-copy.english-left.en.ts. The sources are read here, so a changed Chinese line without English fails.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { setUiLanguage, t } from '../shared/foundation/ui-language';
import { uiHostLine, uiMemoryTag, uiMemoryTitle, uiOriginLabels } from '../src/foundation/host-line';
import { CLAUDE_CODE_TEXT } from '../electron/safety/agent-channel/claude-code-link';
import { TASK_NO_FOLDER } from '../electron/safety/claude-tasks/service';
import { systemVoiceLine } from '../src/voice/voice-language';
import { VOICE_DESCRIPTION_EXAMPLE } from '../shared/voice';
import { deviceMenu, screenMenu, systemAudioMenu } from '../shared/senses';
import { renderSourceList } from '../src/foundation/source-menu';

const HAN = /[\u3400-\u9fff]/;
const english = <T>(run: () => T): T => { setUiLanguage('en'); try { return run(); } finally { setUiLanguage('zh-CN'); } };
const source = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

function linkLines(): string[] {
  return Object.entries(CLAUDE_CODE_TEXT).map(([key, value]) => {
    if (typeof value === 'string') return value;
    if (key === 'spareKept') return `${CLAUDE_CODE_TEXT.stale('entry-a')}${(value as (a: string, b: boolean) => string)('entry-b', true)}`;
    const make = value as (...values: string[]) => string;
    return make('entry-a', key === 'failed' ? '退出码 3' : 'entry-b', 'timed out');
  });
}

test('every line of the Claude Code link has English, names and reasons kept', () => {
  english(() => { for (const line of linkLines()) assert.doesNotMatch(uiHostLine(line), HAN, line); });
  english(() => assert.match(uiHostLine(CLAUDE_CODE_TEXT.linked('entry-a')), /entry-a/));
  english(() => assert.match(uiHostLine(CLAUDE_CODE_TEXT.failed('退出码 3')), /exit code 3/));
});

test('every state line of the task switch has English', () => {
  const service = source('electron/safety/claude-tasks/service.ts');
  const fixed = /: '(读文件自动放行[^']+)'/.exec(service)![1];
  const lines = [TASK_NO_FOLDER, fixed, '默认关闭。打开后，桌宠可以把任务交给你本机的 Claude Code，只在你选定的文件夹里操作。', '没有找到 Claude Code。请先安装官方 Claude Code 并在终端运行 claude 登录。'];
  english(() => { for (const line of lines) assert.doesNotMatch(uiHostLine(line), HAN, line); });
});

test('in Chinese, and for a line that is not ours, the text stays as it came', () => {
  assert.equal(uiHostLine(CLAUDE_CODE_TEXT.linked('x')), CLAUDE_CODE_TEXT.linked('x'));
  english(() => assert.equal(uiHostLine('你今天怎么样'), '你今天怎么样'));
  assert.equal(uiMemoryTitle('主动 · 早', { origin: {} }), '主动 · 早');
  assert.equal(uiMemoryTitle('同框 · 早', { stage: true }), '同框 · 早');
});

test('the motion packs\' licence notes, the physics reasons, the blush parts and the voice lines have English', () => {
  const catalog = JSON.parse(source('shared/actions/motion-catalog.json')) as { packs: { modifications?: string }[] };
  const reasons = [...source('src/stage/physics-rig.ts').matchAll(/"(模型[^"]+物理结构|模型没有可验证[^"]+)"/g)].map(m => m[1]);
  const blush = [...source('src/stage/procedural-blush.ts').split('\n').find(line => line.includes('主眼几何校准'))!.matchAll(/'([^']*[\u4e00-\u9fff][^']*)'/g)].map(m => m[1]).flatMap(part => part.split('；')).filter(Boolean); // as BlushCalibrationControls cuts it
  assert.ok(reasons.length >= 3 && blush.length >= 9, `${reasons.length} reasons, ${blush.length} blush parts`);
  const keys = [...catalog.packs.flatMap(pack => pack.modifications ? [pack.modifications] : []), ...reasons, ...blush, VOICE_DESCRIPTION_EXAMPLE];
  english(() => { for (const key of keys) assert.doesNotMatch(t(key), HAN, key); });
  english(() => {
    for (const language of ['zh-CN', 'en'] as const) assert.doesNotMatch(systemVoiceLine([], '', language), HAN);
  });
});

test('memory labels the program wrote are English; the user\'s own words are not touched', () => {
  english(() => {
    assert.equal(uiMemoryTag('角色主动'), 'Companion-initiated');
    assert.equal(uiMemoryTag('周末'), '周末');
    assert.equal(uiOriginLabels(['开场问候', '喂食：草莓']), 'Opening greeting, Feeding: 草莓');
    assert.equal(uiMemoryTitle('主动 · 在吗', { origin: {} }), 'Initiated · 在吗');
    assert.equal(uiMemoryTitle('主动 · 在吗', {}), '主动 · 在吗', 'a title the user typed');
    assert.equal(uiMemoryTag('三人同框'), 'Three on stage');
    assert.equal(uiMemoryTitle('同框 · hello', { stage: true }), 'On stage · hello');
    assert.equal(uiMemoryTitle('同框 · hello', {}), '同框 · hello', 'a title the user typed');
  });
  assert.equal(uiOriginLabels(['开场问候', '害羞']), '开场问候、害羞');
});

test('a spare entry that could not be read is English inside the line that carries it', () => {
  english(() => {
    const line = uiHostLine(CLAUDE_CODE_TEXT.uncertain('entry-a', CLAUDE_CODE_TEXT.spareUnread('entry-b')));
    assert.doesNotMatch(line, HAN);
    assert.match(line, /entry-b could not be read/);
  });
});

test('every note of the source menus is English: the sentences are looked up one by one', () => {
  class Node {
    children: Node[] = []; className = ''; textContent = ''; id = ''; type = ''; tabIndex = 0; dataset: Record<string, string> = {};
    append(...nodes: Node[]) { this.children.push(...nodes); }
    setAttribute() {} addEventListener() {}
  }
  const doc = { createElement: () => new Node() } as unknown as Document;
  const note = (model: Parameters<typeof renderSourceList>[1]) => (renderSourceList(doc, model, () => {}) as unknown as Node).children.find(n => n.className === 'source-list-note')?.textContent ?? '';
  const menus = () => [deviceMenu('camera', [], [], false), deviceMenu('camera', [], ['USB Camera'], true), deviceMenu('microphone', [], [], false), screenMenu(null), systemAudioMenu()];
  const chinese = menus().map(note);
  assert.equal(chinese[0], '开过一次摄像头后，这里会列出设备的名字。 「姿势识别」在自己的小窗口里用摄像头，还是跟着系统默认。');
  english(() => { for (const line of menus().map(note)) { assert.ok(line); assert.doesNotMatch(line, HAN, line); } });
});

test('why she spoke first is never joined raw in a window: every place goes through uiOriginLabels', () => {
  const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(`${dir}/${e.name}`) : e.name.endsWith('.ts') ? [`${dir}/${e.name}`] : []);
  const files = walk('src');
  assert.ok(files.includes('src/wiring/chat-wiring.ts'));
  for (const file of files) assert.doesNotMatch(source(file), /(uiTemplate|textContent)[^\n]*origin\.labels\.join\(/, file); // what goes to the model stays as written
});
