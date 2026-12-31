// 她的一天 (I-287 step 1, the page): the page's pure words and arithmetic (src/memory/her-day-words.ts): the day's bar as shares of a whole day (holes over what they cover),
// the totals, the durations and day names, which reason is said first, when her switch is locked, and that every sentence the page says has its English.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  barSegments, barTotals, charsLeftWords, dayBounds, dayTitle, durationWords, entryCountWords, fileProblemWords, notRecordingWords, refusalWords, startOverWords, switchLocked, unseenWords, visibleSpan,
} from '../src/memory/her-day-words';
import { HER_DAY_NOT_RECORDING } from '../shared/memory/her-day/page-view';
import { fullPage } from './fixtures/her-day-page-view';

const T = '2026-12-10';
const H = 3_600_000;

test('the bar is a whole day: pieces are shares of 24 hours, the part still to come is empty, pieces outside the day are cut', () => {
  const page = fullPage(T).page!;
  const midnight = dayBounds(T)!.from;
  const segments = barSegments(page.today);
  const unseen = segments.find(s => s.kind === 'unseen')!;
  assert.equal(unseen.left, 0);
  assert.ok(Math.abs(unseen.width - 7.5 / 24 * 100) < 1e-9);
  assert.ok(segments.every(s => s.left >= 0 && s.left + s.width <= 100 + 1e-9));
  const spill = barSegments({ date: T, blocks: [{ kind: 'unseen', id: 'x', from: midnight - 2 * H, to: midnight + 3 * H, reason: 'locked' }], holes: [] });
  assert.deepEqual(spill.map(s => [s.left, Math.round(s.width * 1000) / 1000]), [[0, 12.5]]);
  assert.deepEqual(barSegments({ date: 'bad', blocks: [], holes: [] }), []);
});

test('holes are time nobody knows about: they come last and are taken out of what they sit over in the totals', () => {
  const m = dayBounds(T)!.from;
  const bar = { date: T, blocks: [{ kind: 'unseen' as const, id: 'u', from: m, to: m + 4 * H, reason: 'closed' as const }, { kind: 'with-you' as const, id: 'w', from: m + 4 * H, to: m + 6 * H, chats: 1, pats: 0, feeds: 0 }],
    holes: [{ from: m + 3 * H, to: m + 5 * H }] };
  const segments = barSegments(bar);
  assert.equal(segments.at(-1)!.kind, 'hole');
  const { kinds, reasons } = barTotals(segments);
  assert.deepEqual(kinds, { 'with-you': 1 * H, seen: 0, unseen: 3 * H, hole: 2 * H });
  assert.deepEqual(reasons, { closed: 3 * H });
});

test('durations and day names read like a person would say them', () => {
  const plain = (source: string, ...values: readonly unknown[]) => source.replace(/\{(\d+)\}/gu, (_m, i) => String(values[Number(i)]));
  assert.equal(durationWords(20_000, plain), '不到 1 分');
  assert.equal(durationWords(35 * 60_000, plain), '35 分');
  assert.equal(durationWords(65 * 60_000, plain), '1 小时 5 分');
  assert.equal(dayTitle(T, T, plain), '今天');
  assert.equal(dayTitle('2026-12-09', T, plain), '昨天');
  assert.equal(dayTitle('2026-12-31', '2027-01-01', plain), '昨天', 'across a year');
  assert.notEqual(dayTitle('2026-12-01', T, plain), '昨天');
  assert.equal(dayTitle('nonsense', T, plain), 'nonsense');
});

test('only the outermost reason is said, and her switch is locked exactly when 「允许记录」 or the feature itself is off', () => {
  assert.match(notRecordingWords([]), /正在记/u);
  assert.match(notRecordingWords(['recording-off', 'character-off']), /允许记录/u);
  assert.doesNotMatch(notRecordingWords(['recording-off', 'character-off']), /你把她这一项关着/u);
  assert.match(notRecordingWords(['character-off']), /打开上面的开关/u);
  const locked = HER_DAY_NOT_RECORDING.filter(reason => switchLocked([reason]));
  assert.deepEqual(locked, ['master-off', 'recording-off', 'recording-unknown']);
  assert.equal(switchLocked([]), false);
});

test('a refusal always has words, "too long" says the limit and that nothing is cut, and the start-over words say the bin and the empty start', () => {
  assert.match(refusalWords('too-long', 400), /400/u);
  assert.match(refusalWords('too-long', 400), /不会替你缩短/u);
  for (const why of [undefined, 'off', 'unchanged', 'newer', 'hidden', 'busy', 'failed'] as const) assert.ok(refusalWords(why).length > 4, String(why));
  for (const kind of ['days', 'world', 'ledger', 'settings'] as const) assert.match(startOverWords(kind), /回收站.*找回|找回.*回收站/u, kind);
  assert.match(fileProblemWords({ kind: 'days', file: '', present: true, problem: 'newer', blocked: true, startOver: false }), /更新软件/u);
  assert.equal(unseenWords('locked').length > 1, true);
});

test('English singular and plural: one entry, one more character; and a bare number is never followed by a wrong plural', () => {
  const en = (source: string, ...values: readonly unknown[]) => ({ '1 条': '1 entry', '{0} 条': '{0} entries', '还能写 1 字': '1 more character', '还能写 {0} 字': '{0} more characters' } as Record<string, string>)[source]!.replace(/\{(\d)\}/gu, (_m, i) => String(values[Number(i)]));
  assert.equal(entryCountWords(1, en), '1 entry');
  assert.equal(entryCountWords(0, en), '0 entries');
  assert.equal(entryCountWords(3, en), '3 entries');
  assert.equal(charsLeftWords(1, en), '1 more character');
  assert.equal(charsLeftWords(12, en), '12 more characters');
  assert.equal(entryCountWords(1, (source, ...values) => source.replace(/\{(\d)\}/gu, (_m, i) => String(values[Number(i)]))), '1 条');
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'memory', 'her-day-words.ts'), 'utf8');
  assert.match(source, /'1 条': '1 entry'/u, 'the English singular is registered');
});

test('a short piece of the bar is drawn at least as wide as the minimum, and the bar does not grow, shrink or push another piece out', () => {
  assert.deepEqual(visibleSpan(10, 0.07, 0.9), { left: 10, width: 0.9 });
  assert.deepEqual(visibleSpan(10, 5, 0.9), { left: 10, width: 5 }, 'a wide one stays as it is');
  const end = visibleSpan(99.95, 0.05, 0.9);
  assert.ok(end.left + end.width <= 100 + 1e-9 && end.left >= 0, 'a piece at the right end is moved back inside the bar');
  assert.equal(end.width, 0.9);
  assert.deepEqual(visibleSpan(0, 100, 0.9), { left: 0, width: 100 });
  // a day of many short pieces: every one is drawn inside the bar and none is made smaller than it was
  const pieces = Array.from({ length: 40 }, (_unused, index) => ({ left: index * 2.4, width: 0.04 }));
  for (const piece of pieces) { const seen = visibleSpan(piece.left, piece.width, 0.9); assert.ok(seen.width >= piece.width && seen.left >= 0 && seen.left + seen.width <= 100 + 1e-9); }
});

test('the words of the bar: one colon in the unseen line, the unwritten explanation is two short sentences, the usage line names no "quota"', () => {
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'memory', 'her-day-words.ts'), 'utf8');
  assert.match(source, /'没人看见她的时候，\{0\}'/u);
  assert.doesNotMatch(source, /额度/u);
  assert.doesNotMatch(source, /先到「画像与称呼」里/u, 'the way to 「允许记录」 is a button now, not directions');
});

test('every sentence of the page has its English (a source literal in uiText(...) that the dictionary does not know is shown in Chinese to English readers)', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const known = readFileSync(path.join(here, '..', 'src', 'memory', 'her-day-words.ts'), 'utf8') + readFileSync(path.join(here, '..', 'shared', 'foundation', 'ui-copy.panel.en.ts'), 'utf8')
    + readFileSync(path.join(here, '..', 'shared', 'foundation', 'ui-copy.recycle.en.ts'), 'utf8');
  const missing: string[] = [];
  for (const file of ['HerDayPanel.ts', 'HerDayBar.ts', 'HerDayWorldSection.ts']) {
    const source = readFileSync(path.join(here, '..', 'src', 'memory', file), 'utf8');
    for (const match of source.matchAll(/uiText\(\s*'((?:[^'\\]|\\.)*)'/gu)) {
      const text = match[1]!.replace(/\\'/gu, "'");
      if (/[\u4e00-\u9fff]/u.test(text) && !known.includes(`'${match[1]}'`) && !known.includes(`"${text}"`)) missing.push(`${file}: ${text}`);
    }
  }
  assert.deepEqual(missing, []);
});
