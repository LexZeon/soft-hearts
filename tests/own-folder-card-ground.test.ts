// Her card beside her in the small window (I-247). It stands over her and the desktop: it must bring its own ground, or its words lie on her
// clothes and cannot be read. And an answered card goes by itself: 「好的，不建了」 stayed on her until something else came.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ANSWERED_CARD_MS, HerOwnFolderCards } from '../src/initiative/her-own-folder-card';
import { testBrowser } from './helpers/test-browser';

const css = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');

test('the card and the note have a ground of their own, and their words can be read on it, light and dark', async t => {
  const browser = await testBrowser();
  if (!browser) { t.skip('No test browser'); return; }
  try {
    const page = await browser.newPage({ offline: true });
    await page.setContent('<div class="pet-chat" style="background:transparent"><section class="take-me-there her-own-folder-card"><p class="her-own-folder-card__title">title</p></section>' // no-pet-ok: the existing class of the small window's bar
      + '<section class="take-me-there her-folder-note"><span class="her-folder-note__text">note</span></section></div>');
    for (const file of ['foundation/theme.css', 'initiative/take-me-there.css', 'initiative/her-folder.css']) await page.addStyleTag({ content: css(file) });
    for (const dark of [false, true]) {
      const seen = await page.evaluate(`(() => {
        document.documentElement.dataset.theme = ${JSON.stringify(dark ? 'dark' : 'light')};
        const rgb = value => (value.match(/[\\d.]+/g) ?? []).map(Number);
        const light = ([r, g, b]) => { const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
        return [['.her-own-folder-card', '.her-own-folder-card__title'], ['.her-folder-note', '.her-folder-note__text']].map(([box, words]) => {
          const ground = rgb(getComputedStyle(document.querySelector(box)).backgroundColor), ink = rgb(getComputedStyle(document.querySelector(words)).color);
          const a = light(ground), b = light(ink);
          return { box, alpha: ground.length === 3 ? 1 : ground[3], contrast: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) };
        });
      })()`) as Array<{ box: string; alpha: number; contrast: number }>;
      for (const one of seen) {
        assert.equal(one.alpha, 1, `${one.box} ${dark ? 'dark' : 'light'}: what is behind it must not show through`);
        assert.ok(one.contrast >= 4.5, `${one.box} ${dark ? 'dark' : 'light'}: ${one.contrast.toFixed(2)}`);
      }
    }
  } finally { await browser.close(); }
});

class El { children: El[] = []; className = ''; textContent = ''; type = ''; disabled = false; dataset: Record<string, string> = {}; parent: El | null = null; onclick: (() => void) | null = null;
  get childElementCount() { return this.children.length; } setAttribute() {} append(...nodes: El[]) { for (const node of nodes) { node.parent = this; this.children.push(node); } }
  replaceChildren(...nodes: El[]) { this.children = []; this.append(...nodes); } remove() { if (this.parent) this.parent.children = this.parent.children.filter(node => node !== this); this.parent = null; } }

function shown() {
  const bar = new El(), waiting: Array<{ run: () => void; ms: number }> = [];
  const cards = new HerOwnFolderCards({ answer: async () => true, container: () => bar as never, later: (run, ms) => { waiting.push({ run, ms }); } }, { createElement: () => new El() } as never);
  const say = (state: string, cardId = 'a') => cards.present({ kind: 'her-own-folder-card', version: 1, cardId, name: 'Her', path: 'C:\\Users\\me\\Desktop\\Her', state });
  return { bar, waiting, say };
}

test('an answered card goes by itself; an open one waits for the tap', () => {
  const { bar, waiting, say } = shown();
  say('open');
  assert.equal(waiting.length, 0, 'nothing takes an unanswered card away');
  say('declined');
  assert.equal(bar.children.length, 1, 'the answer is read first');
  assert.deepEqual(waiting.map(item => item.ms), [ANSWERED_CARD_MS.declined]);
  waiting[0]!.run();
  assert.equal(bar.children.length, 0);
});

test('a made folder keeps its button for a while; the clock of an old card does not touch the next one', () => {
  const { bar, waiting, say } = shown();
  say('open'); say('created');
  assert.deepEqual(waiting.map(item => item.ms), [ANSWERED_CARD_MS.created]);
  assert.ok(ANSWERED_CARD_MS.created > ANSWERED_CARD_MS.declined * 5);
  say('open', 'b');
  waiting[0]!.run();
  assert.equal(bar.children.length, 1, 'the new card stays');
  assert.equal(bar.children[0]!.dataset.state, 'open');
});
