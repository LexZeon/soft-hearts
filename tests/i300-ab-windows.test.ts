// The I-300 A/B picks the same lines for every arm: windows of consecutive user lines inside one sitting, by a seed (synthetic lines only).
import assert from 'node:assert/strict';
import test from 'node:test';
import { pickWindows } from '../scripts/i300-ab';

const at = (sitting: number, i: number) => sitting * 3 * 3600_000 + i * 60_000;
const messages = Array.from({ length: 6 }, (_, s) => Array.from({ length: s === 2 ? 3 : 8 }, (_, i) => [
  { role: 'user' as const, at: at(s, i), content: `s${s}-line${i}` }, { role: 'assistant' as const, at: at(s, i) + 1000, content: 'reply' },
]).flat()).flat();

test('windows: consecutive lines of one sitting, only sittings long enough, the same for the same seed', () => {
  const a = pickWindows(messages, 3, 5, 300), b = pickWindows(messages, 3, 5, 300);
  assert.deepEqual(a, b);
  assert.equal(a.length, 3);
  for (const window of a) { assert.equal(window.length, 5); assert.equal(new Set(window.map(line => line.split('-')[0])).size, 1, 'one sitting'); assert.ok(!window[0]!.startsWith('s2'), 'the short sitting is left out'); }
  assert.notDeepEqual(pickWindows(messages, 3, 5, 7), a, 'another seed, another windows');
});

test('the long pick: the windows of the longest consecutive lines, not overlapping, with their times', async () => {
  const { pickTimed } = await import('../scripts/i300-ab');
  const lines = Array.from({ length: 30 }, (_, i) => ({ role: 'user' as const, at: i * 1000, content: i >= 10 && i < 16 ? 'x'.repeat(50) : 'y' }));
  const windows = pickTimed(lines, 2, 6, 1, 'long');
  assert.equal(windows.length, 2);
  assert.ok(windows[0]!.every(line => line.text.length === 50) || windows[1]!.every(line => line.text.length === 50));
  assert.ok(windows.every(window => window.length === 6 && window.every((line, index) => index === 0 || line.at > window[index - 1]!.at)));
});
