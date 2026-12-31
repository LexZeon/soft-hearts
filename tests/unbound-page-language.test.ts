/**
 * 2026-12-22: the full-screen page was never told the interface language, so in the English interface its game buttons and her picture
 * card were Chinese (docs/claude/2026-12-22-control-window-leftovers.md). The host puts the running language in the page's address and
 * the page sets it before it builds anything. A new choice counts from the next start, out there as in every other window.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { setUiLanguage, t } from '../shared/foundation/ui-language';
import { notAppeared, takePageLanguage } from '../src/unbound/page-language';
import { RpsOverlay } from '../src/initiative/RpsOverlay';
import { GiveOverlay } from '../src/initiative/GiveOverlay';
import { SaidLine, SensesLight } from '../src/unbound/bubbles';

class Element {
  textContent = ''; className = ''; hidden = false; type = ''; title = ''; alt = ''; src = '';
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; attributes: Record<string, string> = {}; children: Element[] = [];
  ownerDocument = { createElement: (_tag: string) => new Element() };
  append(...nodes: Element[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: Element[]) { this.children = nodes; }
  setAttribute(name: string, value: string) { this.attributes[name] = value; }
  classList = { add() {}, remove() {}, toggle() {} };
  words(): string[] { return [this.textContent, this.title, this.alt, ...Object.values(this.attributes), ...this.children.flatMap(child => child.words())].filter(Boolean); }
}

/** Everything the page writes by itself: the game's buttons, her picture card, the sense light and the line you said. */
function pageWords(): string[] {
  const root = new Element(), document = root.ownerDocument;
  const api = { rpsGet: async () => null, rpsThrow: async () => '', rpsRespond: async () => true, rpsEvents: () => () => {} };
  new RpsOverlay(root as never, api, { document: document as never });
  new GiveOverlay(root as never, {} as never, {} as never, { document: document as never });
  new SensesLight(root as never).set({ camera: true, microphone: true, screen: true, audio: true });
  const said = new SaidLine(root as never);
  said.show('hello');
  clearTimeout((said as unknown as { timer: ReturnType<typeof setTimeout> }).timer); // its hide timer would keep the test process alive
  return root.words();
}
const chinese = (words: string[]) => words.filter(word => /[一-鿿]/.test(word));

test('the page told "en" shows none of its own lines in Chinese', () => {
  const html = { lang: 'zh-CN' };
  try {
    takePageLanguage('?lang=en', html);
    assert.equal(html.lang, 'en');
    const words = pageWords();
    assert.deepEqual(chinese(words), []);
    for (const line of ["Let's play!", 'Next time', 'Save', 'Take it', 'A picture she left you', 'You: hello', 'Camera']) assert.ok(words.includes(line), line);
    assert.equal(notAppeared(new Error('还没有选模型。')), 'She could not appear: No model is chosen yet.');
  } finally { setUiLanguage('zh-CN'); }
});

test('in the Chinese interface the page reads as before', () => {
  takePageLanguage('?lang=zh-CN', null);
  const words = pageWords();
  for (const line of ['来！', '下次吧', '存下来', '你：hello', '摄像头']) assert.ok(words.includes(line), line);
  assert.equal(notAppeared(new Error('boom')), '她没能出现：boom');
});

test('an address without a language, or with a made-up one, changes nothing', () => {
  setUiLanguage('en');
  try { takePageLanguage('?perf=low&lang=xx', null); takePageLanguage('', null); assert.equal(t('存下来'), 'Save'); }
  finally { setUiLanguage('zh-CN'); }
});

test('the module reads the address as it is imported, before the page builds its overlays', () => {
  const main = readFileSync('src/unbound/main.ts', 'utf8');
  assert.match(main, /^import \{ notAppeared \} from '\.\/page-language';.*\r?\nimport /m);
});

/** window.ts needs Electron only to make the window; loading a page needs none of it. */
async function loadWindowModule() {
  const directory = mkdtempSync(path.join(tmpdir(), 'soft-page-language-'));
  const outfile = path.join(directory, 'window.mjs');
  await build({ stdin: { contents: "export { loadUnboundPage } from './electron/unbound/window'; export { setUiLanguage } from './shared/foundation/ui-language';", resolveDir: process.cwd(), loader: 'ts' },
    bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'silent',
    plugins: [{ name: 'no-electron', setup(b) {
      b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const BrowserWindow = class {}; export const app = {}; export const screen = {}; export const ipcMain = {};', loader: 'js' }));
      b.onResolve({ filter: /^\.\.\/stage$/ }, () => ({ path: 'stage', namespace: 'stage' }));
      b.onLoad({ filter: /.*/, namespace: 'stage' }, () => ({ contents: 'export const applyPetTopmost = () => {}, joinEverySpace = () => {}, raisePet = () => {}, floatingWindowOptions = () => ({});', loader: 'js' })); // no-pet-ok: the stage part's existing function names
    } }] });
  try { return await import(pathToFileURL(outfile).href); } finally { rmSync(directory, { recursive: true, force: true }); }
}

test('the host loads the page with the language the app is running in, for the built page and the dev server', async () => {
  const { loadUnboundPage, setUiLanguage: hostLanguage } = await loadWindowModule();
  const loads: unknown[] = [];
  const win = { loadFile: async (file: string, options: unknown) => { loads.push(options); }, loadURL: async (url: string) => { loads.push(url); } };
  hostLanguage('en');
  await loadUnboundPage(win, { distDir: 'dist', electronDir: 'e' });
  await loadUnboundPage(win, { distDir: 'dist', electronDir: 'e', devUrl: 'http://127.0.0.1:5173' }, { perf: 'low' });
  hostLanguage('zh-CN');
  await loadUnboundPage(win, { distDir: 'dist', electronDir: 'e' });
  assert.deepEqual(loads, [{ query: { lang: 'en' } }, 'http://127.0.0.1:5173/src/unbound/index.html?lang=en&perf=low', { query: { lang: 'zh-CN' } }]);
});

test('the full-screen page names a sans family, so an English page does not fall back to a serif face', () => {
  assert.match(readFileSync('src/unbound/index.html', 'utf8'), /body \{ font-family: [^}]*sans-serif; \}/);
});
