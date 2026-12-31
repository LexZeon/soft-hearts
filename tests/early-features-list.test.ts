// The list of early features (src/settings/early-features-panel.ts): 29 rows were taller than three screens, the first group open pushed the other
// four out of sight, and every line carried a date.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EARLY_FEATURES } from '../shared/foundation/early-features';
import { EARLY_GROUPS, EarlyFeaturesPanel, earlyRowHint } from '../src/settings/early-features-panel';

class Node0 { children: Node0[] = []; textContent = ''; className = ''; title = ''; open = false; id = ''; attributes = new Map<string, string>(); ontoggle: (() => void) | null = null;
  constructor(readonly tag: string) {} get ownerDocument() { return { createElement: (tag: string) => new Node0(tag) }; }
  append(...nodes: Node0[]) { this.children.push(...nodes); } replaceChildren(...nodes: Node0[]) { this.children = nodes; } setAttribute(name: string, value: string) { this.attributes.set(name, value); }
  all(tag: string): Node0[] { return this.children.flatMap(node => [...(node.tag === tag ? [node] : []), ...node.all(tag)]); } }

test('all folded at first, every group in sight; a row says what to notice and at most one short thing more; a group you unfold stays open', async () => {
  const root = new Node0('div'), view = { broken: false, rows: EARLY_FEATURES.map(item => ({ id: item.id, on: true, since: '2026-12-24', restart: true })) };
  new EarlyFeaturesPanel(root as never, view as never, async () => view as never, () => {});
  const groups = () => root.all('details');
  assert.ok(groups().length >= EARLY_GROUPS.length); assert.ok(groups().every(group => !group.open)); assert.equal(root.all('label').length, EARLY_FEATURES.length);
  for (const row of view.rows) { const hint = earlyRowHint(row as never); assert.doesNotMatch(hint, /\d{4}-\d\d/u); assert.ok(hint.endsWith('开关后要重开软件')); }
  assert.ok(root.all('label').every(label => /2026-12-24/u.test(label.title)));
  groups()[1]!.open = true; groups()[1]!.ontoggle!();
  await (root.all('input')[0] as unknown as { onchange(): void }).onchange(); await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(groups().map(group => group.open), groups().map((_, i) => i === 1));
});
