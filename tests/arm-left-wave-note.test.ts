// Round 11 (Codex T-1758): the left hand alone cannot wave while the right carries all three gestures: one sentence, apart from the chat wave and Try it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { armsWords } from '../src/stage/ModelCapabilityPanel';
import { setUiLanguage } from '../src/foundation/ui-language';
import { parseArmAbilityReport, type ArmGesturePose } from '../shared/unbound/arm-ability';

const full: ArmGesturePose[] = ['wave-big', 'wave-small', 'cheek', 'vsign'];
const report = (left: ArmGesturePose[], right = full) => ({ modelUrl: 'synthetic', left, right });

test('the left side cannot wave while speaking, but the chat clip and Try it are separate', () => {
  assert.match(armsWords(report([])), /边说边比划时，右手能挥手，左手不能。聊天里的挥手动作和「试一下」另算/);
  assert.match(armsWords(report(['vsign'], ['wave-small', 'cheek', 'vsign'])), /左手不能/);
});

test('English says the same', () => {
  setUiLanguage('en');
  try { assert.match(armsWords(report([])), /right hand but not her left.*chat wave motion and Try it are separate/); } finally { setUiLanguage('zh-CN'); }
});

test('either left wave, both hands complete, or no report keeps it silent', () => {
  for (const hand of [report(['wave-big']), report(['wave-small']), report(full), undefined, null, parseArmAbilityReport({ modelUrl: 'test', right: full })]) {
    assert.equal(armsWords(hand), '');
  }
});

test('a right hand missing a pose keeps the original detail, not the new sentence', () => {
  for (const hand of [report([], []), report([], ['wave-small', 'cheek']), report([], ['cheek', 'vsign'])]) {
    assert.doesNotMatch(armsWords(hand), /左手不能。聊天里的挥手/);
  }
});
