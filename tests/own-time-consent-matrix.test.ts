import test from 'node:test';
import assert from 'node:assert/strict';
import { ownTimeQuotaNeedsConsent } from '../electron/safety/agent-channel/tools/own-time-setting';

test('own-time spending can always be withdrawn; only a larger entitlement asks again', () => {
  const quotas = ['off', 'small', 'medium', 'large'] as const;
  for (const [from, current] of quotas.entries()) {
    for (const [to, next] of quotas.entries()) {
      assert.equal(ownTimeQuotaNeedsConsent(current, next), to > from, current + ' → ' + next);
    }
  }
  for (const previous of [null, undefined]) {
    assert.equal(ownTimeQuotaNeedsConsent(previous, 'off'), false);
    assert.equal(ownTimeQuotaNeedsConsent(previous, 'small'), true);
  }
});
