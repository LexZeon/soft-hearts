// What never goes into the diary, the profile or the plans (electron/foundation/private-literal.ts): keys and machine paths, not web links.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PRIVATE_LITERAL } from '../electron/foundation/private-literal';
import { diaryText } from '../electron/memory/diary/diary-data';

const TABLE: readonly [string, boolean][] = [
  // keys
  ['sk-ant-abc123def456', true], ['Bearer abc.def', true], ['api_key=abc', true], ['password: hunter2', true], ['token=abc', true],
  ['看这个 https://example.com/a?token=abc123', true],
  // machine paths
  ['C:\\Users\\x\\a.txt', true], ['D:/photos', true], ['在c:\\temp里', true], ['(C:\\x)', true], ['file:///C:/a.png', true], ['FILE://server/a', true],
  ['/Users/x/Desktop', true], ['/home/x/.ssh', true], ['/c/Users/x', true], ['\\\\server\\share', true], ['放在\\\\nas-1里了', true],
  // links and ordinary talk
  ['https://example.com/cat', false], ['http://例子.cn/a', false], ['HTTPS://EXAMPLE.COM', false], ['ws://localhost:8080/x', false],
  ['今天他给我看了一只猫 https://example.com/cat ，笑了很久。', false], ['比例是 3:2', false], ['笑死 \\\\(^o^)//', false], ['他说：“/好/”', false],
];

test('keys and machine paths are refused; a web link is neither', () => {
  for (const [text, refused] of TABLE) assert.equal(PRIVATE_LITERAL.test(text), refused, text);
});

test('a diary page with a link is kept', () => {
  const line = '今天他给我看了一只猫 https://example.com/cat ，笑了很久。';
  assert.equal(diaryText(line, 500), line);
});
