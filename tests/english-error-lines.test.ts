// Lines an English window still showed in Chinese (T-2041, docs/claude/2026-12-27-keys-english.md): the tray's tooltips, the parts that can fail to
// start, entering full screen, and a character card that can't be imported. Each is made by the code that makes it, then looked up as it is shown.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { setUiLanguage, t } from '../shared/foundation/ui-language';
import { TRAY_TIPS } from '../electron/senses/pose/tray';
import { PART_LABELS, UNIT_LABELS } from '../shared/foundation/part-health';
import { LOAD_STEPS, entryWaitMessage } from '../shared/unbound/entry-wait';
import { failedNotice } from '../electron/unbound/bundle-list';
import { parseCharacterCardText } from '../electron/cards/character-card-text';
import { parseCharacterResponseImport } from '../shared/cards/character-response-portable';

setUiLanguage('en');
after(() => setUiLanguage('zh-CN'));
const HAN = /[㐀-鿿]/u;
const english = (line: string) => assert.doesNotMatch(t(line), HAN, line);

test('the tray tooltips, the part names and the fixed lines of a failed entry', () => {
  for (const tip of Object.values(TRAY_TIPS)) english(tip);
  for (const label of [...Object.values(PART_LABELS), ...Object.values(UNIT_LABELS).flatMap(units => Object.values(units))]) english(label as string);
  for (const line of ['页面没能打开。', '她没能出现。', '窗口在她出现前关掉了。']) assert.doesNotMatch(failedNotice(line, source => t(source)).detail, HAN, line);
  for (const line of ['存下来', '她给你的图.png', '点心.jpg', '取消', 'soft hearts 启动失败']) english(line);
});

test('every way the wait for full screen runs out reads in English', () => {
  for (const kind of ['first', 'quiet', 'cap'] as const) for (const step of [null, ...LOAD_STEPS]) for (const bytes of [{}, { loaded: 3, total: 4 }]) {
    const said = entryWaitMessage({ kind, step, ...bytes });
    assert.doesNotMatch(said, HAN, said);
    assert.doesNotMatch(said, /\{\w+\}/, said);
  }
});

test('a card that cannot be imported says why in English', () => {
  const bad = ['', 'x', '[]', '{}', '{"a":1}', '{"format":"no"}', '{"spec":"chara_card_v2","spec_version":"9","data":{}}', '{"spec":"chara_card_v2","spec_version":"2.0","data":{},"more":1}',
    '{"name":"a","extensions":{}}', '{"format":"soft-hearts-character","version":99,"data":{}}', JSON.stringify({ name: 'a'.repeat(2_000_000) })];
  let refused = 0;
  for (const text of bad) for (const parse of [parseCharacterCardText, parseCharacterResponseImport]) {
    try { parse(text); } catch (error) { refused++; english((error as Error).message); }
  }
  assert.ok(refused > 12, String(refused));
});
