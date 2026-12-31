import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './helpers/assistant-harness';
import { setUiLanguage, currentUiLanguage } from '../shared/foundation/ui-language';

test('assistant proxy authentication is distinct from a Claude login in either language', async t => {
  const h = await harness(t), before = currentUiLanguage();
  try {
    for (const lang of ['zh-CN', 'en'] as const) {
      setUiLanguage(lang);
      const answer = await h.turn('hi', { steps: [{ fail: '407 Proxy Authentication Required' }] });
      assert.equal(answer.status, 'failed');
      assert.match(answer.error ?? '', lang === 'en' ? /proxy/i : /代理/u);
      assert.doesNotMatch(answer.error ?? '', /登录|sign in|log in/iu);
    }
  } finally { setUiLanguage(before); }
});
