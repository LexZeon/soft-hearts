// The actual host rejection, as rendered under the import button at the narrow card tile.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseCharacterCardText } from '../electron/cards/character-card-text';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { importReason } from '../src/cards/card-import-line';
import { testBrowser } from './helpers/test-browser';

test('A narrow import refusal keeps 世界书 together on a substantial final line', async t => {
  setUiLanguage('zh-CN');
  const raw = JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0',
    data: { name: 'A', description: 'd', first_mes: 'hi', character_book: {} } });
  let reason: string | null = null;
  try { parseCharacterCardText(raw); } catch (error) { reason = importReason(error); }
  assert.ok(reason?.endsWith('世界书。'));
  const browser = await testBrowser();
  if (!browser) { t.skip('No test browser'); return; }
  try {
    const page = await browser.newPage({ offline: true, deviceScaleFactor: 2.5 });
    await page.setContent('<div style="font-family:Microsoft YaHei UI,sans-serif"><output class="character-import-status refused" role="status"></output></div>');
    await page.addStyleTag({ content: readFileSync(new URL('../src/cards/character-page.css', import.meta.url), 'utf8') });
    const box = page.getByRole('status');
    const results = await box.evaluate(async (el, sentence) => {
      el.textContent = sentence;
      await document.fonts.ready;
      return [263, 254, 320].map(width => {
        el.style.width = width + 'px';
        const lines = new Map<number, string>(), range = document.createRange();
        for (let i = 0; i < sentence.length; ++i) {
          range.setStart(el.firstChild!, i);
          range.setEnd(el.firstChild!, i + 1);
          const y = Math.round(range.getBoundingClientRect().top);
          lines.set(y, (lines.get(y) ?? '') + sentence[i]);
        }
        return { width, lines: [...lines.values()], overflow: el.scrollWidth > el.clientWidth };
      });
    }, String(reason));
    for (const { width, lines, overflow } of results) {
      assert.equal(overflow, false);
      assert.equal(lines.join(''), reason);
      assert.equal(lines.length, width === 320 ? 1 : 2);
      assert.ok(lines.at(-1)!.endsWith('世界书。'), JSON.stringify({ width, lines }));
    }
  } finally { await browser.close(); }
});
