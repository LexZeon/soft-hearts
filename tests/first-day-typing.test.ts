// 2026-12-30, first day: the page before she comes out says how to type to her, with the keys of this system.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bundleDialog, BUNDLE_COPY } from '../electron/unbound/bundle-list';
import { TYPING_SHORTCUT } from '../electron/unbound/typing';
import { setShortcutPlatform, setUiLanguage, t } from '../shared/foundation/ui-language';

test('the confirmation page says how to type, on both systems and in both languages', () => {
  assert.match(TYPING_SHORTCUT, /Alt\+T$/);
  try {
    for (const [platform, keys] of [['win32', 'Ctrl+Alt+T'], ['darwin', '⌃⌥T']] as const) for (const language of ['zh-CN', 'en'] as const) {
      setShortcutPlatform(platform); setUiLanguage(language);
      const line = t(BUNDLE_COPY.typing);
      assert.ok(line.includes(keys), line);
      if (language === 'en') assert.doesNotMatch(line, /[一-鿿]/);
    }
    setShortcutPlatform('win32'); setUiLanguage('zh-CN');
    const page = bundleDialog(null, { supported: true, installed: true, enrolled: 1 } as never, t);
    assert.ok(page.detail.includes(t(BUNDLE_COPY.typing)), page.detail);
  } finally { setShortcutPlatform('win32'); setUiLanguage('zh-CN'); }
});
