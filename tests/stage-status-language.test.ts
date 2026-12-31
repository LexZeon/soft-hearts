// The line under her preview in every interface language (docs/claude/2026-12-24-english-first-launch.md): it used to be picked by looking for
// the Chinese words in the stage's sentence, so the English interface never said "Model ready".
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { setUiLanguage, uiText } from '../src/foundation/ui-language';

// The renderer imports style sheets; here they are empty modules.
registerHooks({ load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context) });

test('the stage status line shows ready and loading in Chinese and in English', async () => {
  const { updateStageStatus } = await import('../src/wiring/shell-wiring');
  const element = { textContent: '' as string };
  (globalThis as { document?: unknown }).document = { getElementById: (id: string) => id === 'stage-status' ? element : null };
  try {
    for (const [language, readyLine, loadingLine] of [['zh-CN', '模型已就绪', '正在准备角色…'], ['en', 'Model ready', 'Preparing your companion…']] as const) {
      setUiLanguage(language);
      updateStageStatus(uiText('正在加载模型与纹理…'), 'loading'); assert.equal(element.textContent, loadingLine, language);
      updateStageStatus(uiText('模型已就绪'), 'ready'); assert.equal(element.textContent, readyLine, language);
      updateStageStatus(uiText('预览已暂停 · 重开窗口自动恢复')); assert.equal(element.textContent, '', language);
    }
  } finally { setUiLanguage('zh-CN'); delete (globalThis as { document?: unknown }).document; }
});

// The five buttons on the preview card of the Her page sit in one row; the long English words wrapped into two and the card covered her legs.
test('the English words of the preview card buttons are about as short as the Chinese row', () => {
  try {
    setUiLanguage('en');
    const words = ['惊喜试作', '害羞试作', '停止试作', '半身', '全身'].map(key => uiText(key));
    assert.ok(words.join('').length <= 36, words.join(' | '));
  } finally { setUiLanguage('zh-CN'); }
});
