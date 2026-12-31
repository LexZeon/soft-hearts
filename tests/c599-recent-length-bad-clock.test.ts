// DeepSeek review c599, item 4 (docs/claude/2026-12-15-deepseek-c599-fixes.md); started from its repro. Before the fix:
// Section 2 (bad clock / times): gapWords / recentLengthLine turn a non-finite timestamp into "NaN 小时" /
// "Infinity 小时" in her prompt instead of leaving the bad gap out (or staying finite).
import test from 'node:test';
import assert from 'node:assert/strict';
import { gapLine, gapWords, recentLengthLine } from '../shared/brain/recent-length';

const turns = [
  { role: 'user' as const, content: 'hello' }, { role: 'assistant' as const, content: 'hi.' },
  { role: 'user' as const, content: 'there' }, { role: 'assistant' as const, content: 'yes.' },
];

test('non-finite times never produce NaN or Infinity in the length line', () => {
  for (const bad of [NaN, Infinity, -Infinity]) {
    assert.doesNotMatch(gapWords(bad), /NaN|Infinity/u, `gapWords(${bad})`);
    const line = recentLengthLine(turns, [0, bad, 5000]);
    assert.doesNotMatch(line, /NaN|Infinity/u, `recentLengthLine with ${bad}: ${line}`);
    assert.ok(line.startsWith('最近几条的长度') && !line.includes('隔了'), `the lengths stay, the bad gaps go: ${line}`);
    assert.equal(gapLine([0, 5_000, bad, 9_000, 12_000]), '用户几条消息之间隔了（由旧到新，含刚发的这条）：5 秒、3 秒。', 'only the gaps next to the bad time are skipped');
  }
  assert.equal(gapWords(-5_000), '0 秒', 'a clock that went back still reads as no gap, as before');
});
