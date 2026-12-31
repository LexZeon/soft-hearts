// DeepSeek review c638 item 3: a card file that is not UTF-8. GBK is read as what it says; an encoding we cannot name is refused in words, on both ways in
// (the control window and the agent channel). Made-up texts; the byte lists are those texts in the named encoding.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { textFromBytes, TEXT_ENCODING_ERROR } from '../electron/foundation/text-bytes';
import { readCharacterCardJson } from '../electron/cards/character-card-json';
import { parseCharacterCardText } from '../electron/cards/character-cards';
import { fileBytesFrom, readConfirmedText } from '../electron/safety/agent-channel/file-binding';
import { inspectLocalFile, nodeFileSystem } from '../electron/safety/agent-channel/validate';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { hostSentence } from '../src/foundation/remote-error';

/** Text in an encoding Node can only read: every two-byte character looked up through the decoder itself. */
function encoded(encoding: string, text: string): Buffer {
  const table = new Map<string, number[]>(), decoder = new TextDecoder(encoding);
  for (let lead = 0x81; lead <= 0xfe; lead++) for (let trail = 0x40; trail <= 0xfe; trail++) { const char = decoder.decode(Uint8Array.of(lead, trail)); if ([...char].length === 1 && !table.has(char)) table.set(char, [lead, trail]); }
  return Buffer.from([...text].flatMap(char => char.charCodeAt(0) < 0x80 ? [char.charCodeAt(0)] : table.get(char) ?? assert.fail(`${encoding} has no ${char}`)));
}
const CARD = JSON.stringify({ name: '小满', description: '在海边长大的女孩，喜欢下雨天。', personality: '安静，爱笑', scenario: '', greeting: '你来啦', examples: '', systemPrompt: '' });

test('UTF-8 with and without its mark, UTF-16 with its mark, and plain ASCII read as before', () => {
  assert.equal(textFromBytes(Buffer.from(CARD)), CARD);
  assert.equal(textFromBytes(Buffer.from(`\uFEFF${CARD}`)), `\uFEFF${CARD}`, 'the mark stays for the parser');
  assert.equal(textFromBytes(Buffer.from(`\uFEFF${CARD}`, 'utf16le')), `\uFEFF${CARD}`);
  assert.equal(textFromBytes(Buffer.from('{"a":1}')), '{"a":1}');
  assert.equal(textFromBytes(Buffer.alloc(0)), '');
});

test('a GBK card is read as GBK, a short one too', () => {
  assert.equal(textFromBytes(encoded('gbk', CARD)), CARD);
  assert.equal(textFromBytes(encoded('gbk', '{"name":"我是你的朋友"}')), '{"name":"我是你的朋友"}');
});

test('what is neither is refused, never turned into other characters', () => {
  for (const [encoding, text] of [['shift_jis', '海辺で育った女の子です。雨の日が好き。'], ['euc-jp', '海辺で育った女の子です。雨の日が好き。'], ['big5', '在海邊長大的女孩，喜歡下雨天，也喜歡你。'], ['euc-kr', '바닷가에서 자란 소녀, 비 오는 날을 좋아한다. 조용하고 잘 웃는다.']] as const)
    assert.equal(textFromBytes(encoded(encoding, `{"name":"${text}"}`)), null, encoding);
  assert.equal(textFromBytes(Buffer.from([0x7b, 0xe9, 0x20, 0x7d])), null, 'Latin-1');
  const broken = Buffer.from(CARD); broken[broken.indexOf(Buffer.from('海')) + 1] = 0x20;
  assert.equal(textFromBytes(broken), null, 'one broken character in a UTF-8 file');
  assert.equal(textFromBytes(Buffer.from([0xff, 0xfe, 0x41])), null, 'half a UTF-16 character');
});

test('both ways a card file comes in: GBK arrives readable, anything else says the encoding is wrong', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-card-bytes-'));
  try {
    const gbk = path.join(directory, 'gbk.json'), other = path.join(directory, 'other.json');
    await writeFile(gbk, encoded('gbk', CARD)); await writeFile(other, encoded('shift_jis', '{"name":"海辺で育った女の子です"}'));
    const channel = async (file: string) => readConfirmedText(await inspectLocalFile(file, ['.json'], 1_000_000, nodeFileSystem, process.platform), fileBytesFrom(async name => (await import('node:fs/promises')).readFile(name)));
    for (const read of [readCharacterCardJson, channel]) {
      assert.equal(parseCharacterCardText(await read(gbk)).draft.name, '小满');
      await assert.rejects(read(other), new RegExp(TEXT_ENCODING_ERROR.slice(0, 5)));
    }
    setUiLanguage('en');
    try { await assert.rejects(readCharacterCardJson(other), error => { assert.match(hostSentence(error), /encoding/); return true; }); } finally { setUiLanguage('zh-CN'); } // the page puts the host's sentence in its language
  } finally { await rm(directory, { recursive: true, force: true }); }
});
