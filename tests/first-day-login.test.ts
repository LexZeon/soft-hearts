// 2026-12-30, first day: one failure stands for "never signed in" and "the sign-in ran out", so the words cover both.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyClaudeFailure } from '../shared/brain/claude-failure';
import { describeOutage } from '../shared/brain/chat-availability';
import { setUiLanguage } from '../shared/foundation/ui-language';

test('someone who never signed in is not told their sign-in expired', () => {
  assert.equal(classifyClaudeFailure('Not logged in · Please run /login').kind, 'login-expired');
  setUiLanguage('zh-CN');
  const zh = describeOutage({ kind: 'login-expired' });
  assert.equal(zh.reason, 'Claude Code 还没登录，或者登录过期了');
  assert.doesNotMatch(zh.hint, /重新/);
  setUiLanguage('en');
  const en = describeOutage({ kind: 'login-expired' });
  assert.equal(en.reason, 'Claude Code is not signed in, or the sign-in has expired');
  assert.doesNotMatch(en.hint, /once more/);
  setUiLanguage('zh-CN');
});
