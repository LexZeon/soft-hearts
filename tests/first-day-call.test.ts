// 2026-12-30, first day (docs/claude/2026-12-30-first-day.md): a call that did not start says why, not "the operation did not finish".
import test from 'node:test';
import assert from 'node:assert/strict';
import { conciseFailure } from '../src/settings/notice-policy';
import { CALL_NOT_STARTED } from '../electron/voice/voice-call/controller';
import { setUiLanguage } from '../src/foundation/ui-language';

test('a call refused by the recognizer says the reason and where the download is, in both languages', () => {
  for (const language of ['zh-CN', 'en'] as const) {
    setUiLanguage(language);
    for (const line of Object.values(CALL_NOT_STARTED)) {
      const said = conciseFailure(`Error invoking remote method 'desk:set-voice-call': Error: ${line}`);
      if (language === 'zh-CN') assert.equal(said, line);
      else { assert.doesNotMatch(said, /[一-鿿]/); assert.match(said, /^The call did not start/); }
      assert.ok(said.length <= 160, `the notice cuts at 160: ${said.length}`);
    }
  }
  setUiLanguage('zh-CN');
});
