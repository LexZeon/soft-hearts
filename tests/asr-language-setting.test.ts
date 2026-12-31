// The real settings layout and recognition handlers, with synthetic fields and no device.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as defaults from '../shared/foundation/defaults';
import { resolveUiLanguage, setUiLanguage } from '../shared/foundation/ui-language';
import { validateSettings, migrateStoredSettings } from '../electron/settings/validation';
import { validateSettingsSave } from '../electron/settings/save-form';
import { loadWithFakes } from './helpers/load-with-fakes';
import { renderControlsHtml } from './helpers/settings-layout';

function mounted() {
  const html = renderControlsHtml();
  const start = html.indexOf('id="asr-local-fields"'), split = html.indexOf('id="asr-compatible-fields"');
  assert.ok(start > 0 && split > start);
  assert.ok(html.indexOf('id="asr-language"') > split, 'the free-text code belongs to the service panel');
  const menu = html.slice(start, split);
  assert.match(menu, /id="asr-local-language"/);
  return { menu, hint: html.slice(split, html.indexOf('id="asr-url"')) };
}

test('local choices, separate service hint, and a saved zh on either interface', () => {
  const saved = validateSettings(migrateStoredSettings({ ...defaults.DEFAULT_SETTINGS, version: 1, voiceInput: { language: 'zh' } }));
  try {
    for (const lang of ['zh-CN', 'en'] as const) {
      setUiLanguage(lang);
      const { menu, hint } = mounted();
      assert.deepEqual([...menu.matchAll(/<option value="([^"]*)"/g)].map(row => row[1]), ['', 'zh', 'yue', 'en', 'ja', 'ko']);
      assert.match(menu, lang === 'en' ? /Detect language automatically/ : /自动识别语言/);
      assert.match(menu, lang === 'en' ? /Japanese/ : /日本語/);
      assert.match(hint, lang === 'en' ? /omit the language parameter/ : /不发送语言参数/);
      assert.equal(validateSettingsSave(structuredClone(saved), saved).voiceInput?.language, 'zh');
    }
    assert.equal(resolveUiLanguage('system', 'ja-JP'), 'en');
  } finally { setUiLanguage('zh-CN'); }
});

test('projection does not rewrite a stored code, automatic sends empty, refusal restores the effective choice', async () => {
  const globals = globalThis as unknown as Record<string, unknown>;
  const before = { window: globals.window, document: globals.document };
  const fields = new Map<string, any>();
  const field = (id: string) => {
    if (!fields.has(id)) fields.set(id, { value: '', hidden: false });
    return fields.get(id);
  };
  const settings = structuredClone(defaults.DEFAULT_SETTINGS), input = settings.voiceInput!;
  const runtime = { voiceInput: false }, saved: string[] = [];
  const controls = loadWithFakes('src/wiring/sense-controls-wiring.ts', {
    '../../shared/foundation/defaults': defaults, './shell-wiring': { $: field, notify() {} },
    './senses-wiring': { runtime }, './settings-wiring': { settings, save: () => saved.push(input.language) },
  });
  const select = field('asr-local-language'), code = field('asr-language'), engine = field('asr-engine');
  try {
    Object.assign(globals, { document: { activeElement: null }, window: { desktop: { setRuntimeState: async () => { throw Error('refused'); } } } });
    controls.bindSenseControls();
    for (const [stored, shown] of [['zh', 'zh'], ['EN_us', 'en'], ['ja-JP', 'ja'], ['fr-CA', ''], ['auto', ''], ['', '']] as const) {
      input.language = stored;
      controls.syncAsrEngine();
      assert.equal(select.value, shown);
      assert.equal(code.value, stored);
      assert.equal(input.language, stored);
    }
    assert.equal(saved.length, 0);
    input.language = 'fr-CA';
    engine.value = 'compatible'; engine.onchange({ target: engine });
    assert.equal(code.value, 'fr-CA');
    code.value = '  ja-JP  '; code.onchange({ target: code });
    engine.value = 'local'; engine.onchange({ target: engine });
    assert.equal(select.value, 'ja');
    runtime.voiceInput = true;
    select.value = 'ko'; select.onchange({ target: select });
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(select.value, 'ja');
    assert.equal(input.language, 'ja-JP');
    runtime.voiceInput = false;
    select.value = 'yue'; select.onchange({ target: select });
    select.value = ''; select.onchange({ target: select });
    engine.value = 'compatible'; engine.onchange({ target: engine });
    assert.equal(code.value, '');
    assert.deepEqual(saved, ['fr-CA', 'ja-JP', 'ja-JP', 'yue', '', '']);
  } finally { Object.assign(globals, before); }
});
