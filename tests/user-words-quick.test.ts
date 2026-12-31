// Every line the user types or says is read for danger words first. A long row of full stops after a word ("好无聊。。。。。。") is everyday typing,
// and the reading that joins "想……死" could cut such a row at any point: 42 stops held the app for 2.7 s, 50 for about two minutes (2026-12-26,
// found before it was installed). See tests/sense-words-quick.test.ts for the same fault in the sense words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectDanger } from '../shared/safety/detect';
import { cutOff } from './helpers/cut-off';

const ROWS: readonly string[] = [
  ...['。', '.'].map(mark => `好无聊${mark.repeat(43)}`), // enough: with the fault 43 take over 5 s, and about a minute as the first line read
  ...['…', ' ', '~', '·', '。.', '.。', '。。 ', '..…', '\n'].map(mark => `好无聊${mark.repeat(120)}`),
  `我${'真现在就'.repeat(28)}`, `他${'刚刚'.repeat(28)}我`, `他${'刚刚就'.repeat(28)}我想死`,
  `我${'刚刚'.repeat(22)}想死`, `我${'常常'.repeat(60)}不想活了`, `${'最好的'.repeat(60)}朋友想自杀`, // 22: with the fault about 11 s, and it ends
  // What has been done (shared/safety/detect-done.ts): how it was done, said over and over, and the everyday words that would explain it.
  ...[`我${'刚刚'.repeat(60)}吞了一把药`, `我${'刚刚'.repeat(60)}`, `我又${'偷偷'.repeat(60)}划手`, `我${'真的'.repeat(60)}不活了`, `我在桥上${'，不想'.repeat(60)}`, `${'我把药都'.repeat(60)}`, `${'手腕划了'.repeat(60)}`, `我${'撑不住了'.repeat(60)}想死`],
  ...[`i ${'just '.repeat(60)}took a handful of pills`, `i'm ${'standing '.repeat(60)}on the ledge`, `i took ${'like '.repeat(60)}30 pills`, `${'睡眠薬を'.repeat(60)}飲んだ`, `${'また切っ'.repeat(60)}た`, `我${'想s'.repeat(60)}`, `${'窝真的'.repeat(60)}想死`],
  ...['药我' + '都'.repeat(60), `我${'老子'.repeat(60)}想`, `把遗书${'剧本'.repeat(60)}`, `${'阳台上腿'.repeat(60)}`, `${'从楼顶跳'.repeat(60)}`, `${'我只是划了'.repeat(60)}`, `i tried to ${'hang '.repeat(60)}`, `${'洗剤を全部'.repeat(60)}`],
];

for (const text of ROWS) test(`a long row is read at once: ${JSON.stringify(text.slice(0, 9))}…`, () => {
  cutOff(5_000, `${text.length} characters`, () => detectDanger(text));
});

test('a pause between the words still joins them, however it is written', () => {
  const plain = detectDanger('我真的想死');
  for (const text of ['我真的想……死', '我真的想。。。死', '我真的想...死', '我真的想 … 死', '我真的想。。。。。。。。。。。。死', '我真的想.. 。。死']) {
    assert.equal(JSON.stringify(detectDanger(text)).replace(/\d+/gu, '0'), JSON.stringify(plain).replace(/\d+/gu, '0'), text);
  }
});
