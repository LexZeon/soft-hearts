// A page's one line in read_handbook's list is its first words, not its web header (2026-12-23 trial: three release notes described
// themselves as `<p align="right"><a href="#zh"><img …`).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { handbookDocSpec, USER_MANUALS } from '../shared/safety/handbook-docs';

const about = (body: string) => handbookDocSpec('docs/x.md', `# 标题\n\n${body}\n`, new Map([['docs/x.md', 'guide']]))!.about;

test('tags, pictures and badge rows are passed over, also a tag written over several lines', () => {
  const header = [
    '<p align="right"><a href="#zh"><img src="../images/lang-zh.svg" alt="中文版按钮在这里" height="30"></a></p>',
    '<p align="center">\n  <img\n    src="a.png"\n    alt="一张很长很长的图">\n</p>',
    '![一张很长很长的图](a.png)',
    '[![build passing badge](https://img.example/b.svg)](https://example.test) [![license badge][lic]][url]',
  ].join('\n\n');
  assert.equal(about(`${header}\n\n这一版改了她的动作和声音。`), '这一版改了她的动作和声音。');
  assert.equal(about('装到 https://github.com/LexZeon/soft-hearts 里就能用了，见 <https://example.test>。'), '装到 <仓库地址 里就能用了，见 <https://example.test。');
});

test('no shipped page describes itself with web code', () => {
  for (const file of USER_MANUALS.keys()) {
    const spec = handbookDocSpec(file, fs.readFileSync(file, 'utf8'))!;
    assert.ok(spec.about.length >= 6, file);
    assert.doesNotMatch(`${spec.title} ${spec.about}`, /<\/?[a-z]+[\s>/]|href=|src=|\.svg|!\[/i, file);
  }
});
