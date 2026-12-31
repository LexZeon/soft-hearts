// The pasted lines of an exam, pasted for real: a page in headless Edge / Chromium with the app's own recorder (src/foundation/pasted-words.ts) on a
// text box, what stands before the paste typed, the rest put in with Ctrl+C / Ctrl+V (the headless browser's own clipboard, not the computer's).
// The marks are what the recorder says; nothing here writes them.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import type { PastedMarks } from '../../../shared/foundation/pasted-marks';
import { testBrowser } from '../../../tests/helpers/test-browser';

export interface PastedLine { key: string; text: string; pasted: string }

/** The marks of each line, by key. `pasted` has to stand in `text` once. */
export async function pastedMarks(items: readonly PastedLine[]): Promise<Map<string, PastedMarks | undefined>> {
  const marks = new Map<string, PastedMarks | undefined>();
  if (!items.length) return marks;
  const code = await build({ stdin: { loader: 'ts', resolveDir: path.dirname(fileURLToPath(import.meta.url)), contents: `
import { pastedIn, watchPastes } from '../../../src/foundation/pasted-words';
const box = document.getElementById('box') as HTMLTextAreaElement;
watchPastes(box);
(window as any).take = () => { const pasted = pastedIn(box, box.value.trim()); box.value = ''; return pasted ?? null; };` }, bundle: true, write: false, format: 'iife', platform: 'browser', logLevel: 'silent' });
  const browser = await testBrowser();
  if (!browser) throw new Error('no Edge and no Playwright Chromium: the pasted lines cannot be pasted');
  try {
    const page = await browser.newPage();
    await page.setContent('<textarea id="box"></textarea><textarea id="other"></textarea>');
    await page.addScriptTag({ content: code.outputFiles[0].text });
    for (const { key, text, pasted } of items) {
      const [before, after, more] = text.split(pasted);
      if (after === undefined || more !== undefined) throw new Error(`${key}: the pasted part does not stand in the line once`);
      const type = async (words: string) => { for (const [n, part] of words.split('\n').entries()) { if (n) await page.keyboard.press('Enter'); if (part) await page.keyboard.insertText(part); } };
      await page.focus('#box'); await type(before);
      await page.fill('#other', pasted); await page.focus('#other'); await page.keyboard.press('Control+A'); await page.keyboard.press('Control+C');
      await page.focus('#box'); await page.keyboard.press('Control+V'); await type(after);
      if (await page.inputValue('#box') !== text) throw new Error(`${key}: the box does not hold the line`);
      marks.set(key, await page.evaluate(() => (window as never as { take(): PastedMarks | null }).take()) ?? undefined);
    }
  } finally { await browser.close(); }
  return marks;
}
