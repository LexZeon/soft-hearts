// I-026: the developer part of 「模型与动作」 sits behind one line; nothing is taken away and the window remembers whether it was opened.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { DEV_TOOLS_KEY, developerTools, markFiltering } from '../src/actions/motion-dev-tools';

class Element {
  children: Element[] = []; className = ''; textContent = ''; open = false; ontoggle: (() => void) | null = null;
  constructor(readonly tagName: string) {}
  append(...nodes: Element[]) { this.children.push(...nodes); }
}
function page(t: TestContext) {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { value: { createElement: (tag: string) => new Element(tag) }, configurable: true });
  t.after(() => { if (old) Object.defineProperty(globalThis, 'document', old); else Reflect.deleteProperty(globalThis, 'document'); });
}
function store() { const kept = new Map<string, string>(); return { kept, getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => { kept.set(key, value); } }; }
const make = (content: Element, memory: ReturnType<typeof store> | null) => developerTools(content as unknown as HTMLElement, memory) as unknown as Element;

test('one closed line holds the block itself, and opening it is remembered', t => {
  page(t);
  const memory = store(), content = new Element('section'), first = make(content, memory);
  assert.equal(first.tagName, 'details');
  assert.equal(first.open, false);
  assert.equal(first.children[0].tagName, 'summary', 'a summary: Tab reaches it and Enter or Space opens it');
  assert.match(first.children[0].textContent, /开发者工具/);
  assert.equal(first.children[1], content, 'the block is moved in, not copied: everything it could do it still does');
  first.open = true; first.ontoggle!();
  assert.equal(memory.kept.get(DEV_TOOLS_KEY), 'open');
  const again = make(new Element('section'), memory);
  assert.equal(again.open, true);
  again.open = false; again.ontoggle!();
  assert.equal(make(new Element('section'), memory).open, false);
});

test('a window without storage, or whose storage throws, starts closed and still opens', t => {
  page(t);
  assert.equal(make(new Element('section'), null).open, false);
  const broken = make(new Element('section'), { kept: new Map(), getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } });
  assert.equal(broken.open, false);
  broken.open = true;
  assert.doesNotThrow(() => broken.ontoggle!());
});

test('the library uses the fold, and the buttons under each pack go with it', () => {
  const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  assert.match(read('src/actions/MotionLibrary.ts'), /trackCoverage\.folded\(\)/);
  assert.match(read('src/actions/MotionTrackCoverage.ts'), /folded\(\)[^\n]*developerTools\(this\.element\)/);
  assert.match(read('src/settings/readable.css'), /\.motion-library-section:has\(\.motion-dev-tools:not\(\[open\]\)\) \.motion-track-pack \{ display: none; \}/);
});

test('a track filter left on is named on the closed line, and the words go when it is off', t => {
  page(t);
  const line = make(new Element('section'), null);
  const summary = () => line.children[0].textContent;
  const details = Object.assign(line, { firstElementChild: line.children[0] }) as unknown as HTMLElement;
  markFiltering(details, true);
  assert.match(summary(), /开发者工具.*正在按轨道筛选/);
  markFiltering(details, false);
  assert.doesNotMatch(summary(), /筛选/);
  assert.match(readFileSync(new URL('../src/actions/MotionTrackCoverage.ts', import.meta.url), 'utf8'), /updateSummary\(\):void\{markFiltering\(this\.fold,this\.filtering\);/);
});
