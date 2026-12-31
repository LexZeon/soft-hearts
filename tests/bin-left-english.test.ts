// What the bin says when it refuses, or cannot put something back, on the English interface (docs/claude/2026-12-25-bin-left.md, 4). The sentences are read from the
// host's own sources, so a new one without English fails here; and the pages that show them are run. Made-up data.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { DATA_MAP } from '../electron/foundation/data-map';
import { PRIVACY_PART_OFF_MESSAGE } from '../shared/foundation/part-health';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { uiHostLine } from '../src/foundation/host-line';
import { refusalSentence } from '../src/foundation/remote-error';
import { conciseFailure } from '../src/settings/notice-policy';
import { ImmersiveNotice } from '../src/stage/ImmersiveNotice';

const HAN = /[㐀-鿿]/u;
const english = <T>(run: () => T): T => { setUiLanguage('en'); try { return run(); } finally { setUiLanguage('zh-CN'); } };
const text = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
/** Every sentence of these files is about the bin. */
const WHOLE = [...readdirSync(new URL('../electron/memory/recycle', import.meta.url)).map(name => `electron/memory/recycle/${name}`),
  'electron/memory/recycle-wiring.ts', 'electron/memory/memory-recycle-bin.ts', 'electron/memory/recoverable-forget.ts', 'electron/wiring/memory-recycle-wiring.ts'];
/** Of these, the ones that say the bin still has it (or that it is full, or gone). */
const PARTLY = ['electron/memory/user-profile.ts', 'electron/memory/upcoming/store.ts', 'electron/memory/relationship/host.ts', 'electron/senses/song-memory.ts', 'electron/memory/text-memorial-store.ts',
  'electron/memory/period-review/store.ts', 'electron/memory/memory.ts', 'electron/memory/moving-memory/store.ts', 'electron/initiative/give/store.ts', 'electron/memory/her-day/store.ts',
  'electron/cards/character-cards.ts', 'electron/cards/character-response.ts', 'electron/senses/listen-together/core.ts', 'electron/senses/ambient-audio-store.ts'];
const ABOUT = /回收站|放不回去|已经在了|已经满了/u;
/** Not shown to the user: a wrong use of the bin by our own code. */
const OURS = /^(?:数据地图|要删的部分只能是|角色卡只能从角色页删除|回收站不收这一种|回收站条目不正确|回收站里的文件名不正确)/u;

/** The sentences a source throws; what is put into one is filled with names the user sees, both ways where the source chooses. */
function sentences(file: string): string[] {
  const out: string[] = [];
  for (const found of text(file).matchAll(/(?:Error|unavailable)\(\s*(?:must === 'write' \? )?('[^'\n]*'|`[^\n]*?`)(?: : ('[^'\n]*'))?\s*[,)]/gu)) for (const literal of [found[1], found[2]]) {
    if (!literal || !HAN.test(literal)) continue;
    const body = literal.slice(1, -1), choice = /\$\{[^{}]*\? '([^']*)' : '([^']*)'\}/u.exec(body);
    for (const one of choice ? [body.replace(choice[0], choice[1]!), body.replace(choice[0], choice[2]!)] : [body])
      out.push(one.replace(/（最多 \$\{[^}]*\}/u, '（最多 12').replace(/\$\{RECYCLE_[A-Z_]+\}/gu, '7').replace(/\$\{[^\n]*?\}(?=[^}])/gu, '聊天记忆、她的笔记'));
  }
  for (const found of text(file).matchAll(/notReady\('([^']+)'\)/gu)) out.push(`${found[1]}还没准备好，回收站里还留着，稍后再试。`);
  return out;
}

test('every sentence of a refusal or of what could not be put back has English', () => {
  const lines = [...new Set([...WHOLE.flatMap(sentences), ...PARTLY.flatMap(file => sentences(file).filter(line => ABOUT.test(line))), PRIVACY_PART_OFF_MESSAGE])].filter(line => !OURS.test(line));
  assert.ok(lines.length > 60, `${lines.length} sentences read`);
  const left = english(() => lines.map(line => [line, uiHostLine(line)] as const).filter(([, shown]) => HAN.test(shown)).map(([line]) => line));
  assert.deepEqual(left, []);
  for (const line of lines) assert.equal(uiHostLine(line), line, 'in Chinese it stays as it is');
});

test('every name of the data map that can stand in such a sentence has English', () => {
  const names = DATA_MAP.filter(row => 'recycle' in row && row.recycle === 'take').map(row => row.label);
  assert.ok(names.length > 30);
  assert.deepEqual(english(() => names.filter(name => HAN.test(uiHostLine(`${name}没能放回去，回收站里还留着这一项，稍后再试。`)))), []);
  assert.match(english(() => uiHostLine('有一部分没能找回（猜拳记录、喂过她的东西）；回收站里还留着这一项，可以再试一次。')), /rock-paper-scissors record, what you fed her/u);
});

class El {
  textContent = ''; className = ''; hidden = true; classList = { contains: () => true, remove: () => {}, add: () => {} }; onclick: unknown;
  addEventListener(): void {} removeEventListener(): void {} setAttribute(): void {} removeAttribute(): void {} append(): void {}
}
test('the notice: the details of a refusal are in the interface\'s language; anything else stays as it came', () => {
  const nodes = new Map<string, El>(), notice = new ImmersiveNotice({ getElementById: (id: string) => nodes.get(id) ?? nodes.set(id, new El()).get(id)! } as unknown as Document);
  const shown = (message: string) => { notice.publish(`Error: Error invoking remote method 'desk:restoreRecycleEntry': Error: ${message}`, true, 'summary'); return nodes.get('notice-detail-text')!.textContent; };
  const line = '其余的已经放回。「允许记录」关着，她的笔记还留在回收站里；打开以后再找回一次，它们就回来。';
  english(() => {
    assert.doesNotMatch(shown(line), HAN);
    assert.equal(shown('something of its own'), 'something of its own');
    assert.equal(shown('小桃说：你好'), '小桃说：你好');
  });
  assert.equal(shown(line), line);
  notice.dispose();
});

test('a nickname\'s page says it in the interface\'s language, and a file kept as it was is not told as an unfinished input', () => {
  const full = '你对她的称呼已经满了（最多 12 个），这个放不回去；先删掉一个再找回，回收站里还留着。';
  assert.equal(refusalSentence(new Error(full)), full);
  assert.doesNotMatch(english(() => refusalSentence(new Error(full))), HAN);
  assert.match(english(() => refusalSentence(new Error(full))), /12/);
  assert.equal(conciseFailure('回收站里这一项的数据不完整，原文件已保留。'), '操作没有完成，可查看详情后重试。');
  assert.equal(conciseFailure('这段没处理完，原文已保留。'), '这段输入未处理完，原文已保留，可重试。');
});
