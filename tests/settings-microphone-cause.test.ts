// T-1968: a failure that names the microphone and also says it was not allowed is a permission matter: "close the other program" would not help.
import test from 'node:test';
import assert from 'node:assert/strict';
import { conciseFailure } from '../src/settings/notice-policy';

test('T-1968: the microphone summary does not take the place of an explicit permission reason', () => {
  for (const [summary, detail] of [['麦克风打不开', '权限被拒绝'], ['The microphone would not open', 'Permission denied']]) {
    assert.match(conciseFailure(new Error(`${summary}: NotAllowedError: ${detail}`)), /检查权限/u);
  }
  assert.match(conciseFailure('麦克风打不开，可能正被别的程序占用。'), /关掉那个程序/u, 'held by another program is still said');
});
