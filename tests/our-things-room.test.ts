// 我们的小东西 with more room (2026-12-25, docs/claude/2026-12-25-small-leftovers-stores.md): 64 MB of pictures a character, the oldest
// going first when full; the first hand-holding and your gesture are never the ones pushed out by the count; and the page reads a picture
// only when its row comes near the view.
import assert from 'node:assert/strict';
import test from 'node:test';
import { OUR_THINGS_FILES_MAX_BYTES, OUR_THING_PICTURE_MAX_BYTES, addOurThing, ourThing, type OurThing } from '../shared/initiative/our-things';
import { OurThingsPanel } from '../src/memory/OurThingsPanel';

const picture = (at: number): OurThing => ourThing({ id: `p${at}`, at, dir: 'gave', kind: 'picture', file: `p${at}.png`, bytes: OUR_THING_PICTURE_MAX_BYTES })!;

test('a character keeps 64 MB of pictures; over that the oldest picture goes', () => {
  assert.equal(OUR_THINGS_FILES_MAX_BYTES, 64 * 1024 * 1024);
  const room = Math.floor(OUR_THINGS_FILES_MAX_BYTES / OUR_THING_PICTURE_MAX_BYTES);
  const full = Array.from({ length: room }, (_, i) => picture(i + 1));
  const { dropped } = addOurThing(full, picture(room + 1));
  assert.deepEqual(dropped.map(item => item.id), ['p1']);
});

test('the count limit never pushes out the first time you held hands, or your gesture', () => {
  const first = ourThing({ id: 'first', at: 1, dir: 'gave', kind: 'first-hold' })!, gesture = ourThing({ id: 'ours', at: 2, dir: 'gave', kind: 'our-gesture', name: 'pinky' })!;
  const { list, dropped } = addOurThing([first, gesture, picture(3)], picture(4), { max: 3, bytes: OUR_THINGS_FILES_MAX_BYTES });
  assert.deepEqual(dropped.map(item => item.id), ['p3']);
  assert.deepEqual(list.map(item => item.id), ['first', 'ours', 'p4']);
});

class Node {
  children: Node[] = []; textContent = ''; className = ''; hidden = false; type = ''; src = ''; alt = '';
  onclick: (() => void) | null = null;
  append(...nodes: Node[]) { this.children.push(...nodes); }
  replaceChildren(...nodes: Node[]) { this.children = nodes; }
}

test('the page asks for a picture when its row comes near the view, not all of them at once', async () => {
  const watched: Node[] = []; let see: (targets: Node[]) => void = () => {};
  const globals = globalThis as unknown as Record<string, unknown>, before = { document: globals.document, observer: globals.IntersectionObserver };
  globals.document = { createElement: () => new Node() };
  globals.IntersectionObserver = class {
    constructor(callback: (entries: { target: Node; isIntersecting: boolean }[]) => void) { see = targets => callback(targets.map(target => ({ target, isIntersecting: true }))); }
    observe(node: Node) { watched.push(node); } unobserve() {} disconnect() {}
  };
  try {
    const asked: string[] = [];
    const items = Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, at: i + 1, dir: 'gave' as const, kind: 'picture' as const, name: '', line: '', picture: true }));
    new OurThingsPanel(new Node() as unknown as HTMLElement, { get: async () => ({ characterId: 'gene', items }), picture: async id => { asked.push(id); return 'data:x'; },
      remove: async () => ({ characterId: 'gene', items: [] }), save: async () => true, changed: () => () => {}, error: () => {} });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(asked, []);
    assert.equal(watched.length, 40);
    see(watched.slice(0, 3));
    assert.equal(asked.length, 3);
  } finally { globals.document = before.document; globals.IntersectionObserver = before.observer; }
});
