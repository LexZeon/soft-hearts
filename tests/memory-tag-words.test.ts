/** docs/claude/2026-12-26-trial-fixes.md item 7: the tags the program puts on a memory read in the interface's language; what is stored stays. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setUiLanguage } from '../src/foundation/ui-language';
import { uiMemoryTag } from '../src/foundation/host-line';
import { uiText } from '../src/foundation/ui-language';

/** Every tag the store assigns by itself (shared/memory/memory.ts). */
const builtIn = [...readFileSync(new URL('../shared/memory/memory.ts', import.meta.url), 'utf8').matchAll(/tag: "([^"]+)"/g)].map(match => match[1]);

test('in the English interface every tag of the program is English, in the chips and the filter; the user\'s own tag stays', () => {
  assert.ok(builtIn.length >= 13 && builtIn.includes('偏好'));
  setUiLanguage('en');
  try {
    for (const tag of [...builtIn, '日常', '角色主动', '三人同框']) assert.doesNotMatch(uiMemoryTag(tag), /[\u4e00-\u9fff]/u, tag);
    assert.equal(uiMemoryTag('偏好'), 'Preference');
    assert.equal(uiMemoryTag('我家猫'), '我家猫');
    for (const category of ['日常', '工作/任务', '兴趣/共同活动', '关系/感受', '设定/偏好']) assert.doesNotMatch(uiText(category), /[\u4e00-\u9fff]/u, category);
  } finally { setUiLanguage('zh-CN'); }
});
