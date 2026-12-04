// I-246 step 1, proof 3: which Claude-edition names a run under a made-up edition still shows, and whether each is on the allow-list
// (scripts/dev/edition-leftovers.json). Pure, so the guard itself is tested (tests/edition-fake.test.ts).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const LEFTOVERS_FILE = 'scripts/dev/edition-leftovers.json';
const AGENT = /\bClaude\b/;
const PRODUCT = /soft hearts next|soft-hearts-next|soft-hearts-claude|io\.softhearts\.next/;

export interface LeftoverRule { id: string; names: 'agent' | 'product' | 'any'; where: string[]; listedIn?: string; why: string }
export interface Leftover { where: string; kind: 'agent' | 'product'; text: string }

export const readRules = (root = ROOT): LeftoverRule[] => JSON.parse(readFileSync(path.join(root, LEFTOVERS_FILE), 'utf8')).rules;

/** Every string of the collected words that still names the Claude edition. `ui` counts in full; `launchers` and `data` are proven by
 *  the copies test (tests/edition-file.test.ts); in `exports` only product names count (an agent name there comes from a literal that
 *  `rendered` already attributes to its file). */
export function leftovers(words: Record<string, any>): Leftover[] {
  const out: Leftover[] = [];
  const add = (where: string, text: unknown, kinds: ('agent' | 'product')[] = ['agent', 'product']) => {
    if (typeof text !== 'string') return;
    if (kinds.includes('agent') && AGENT.test(text)) out.push({ where, kind: 'agent', text });
    if (kinds.includes('product') && PRODUCT.test(text)) out.push({ where, kind: 'product', text });
  };
  const walk = (where: string, value: unknown, kinds?: ('agent' | 'product')[]) => {
    if (typeof value === 'string') add(where, value, kinds);
    else if (value && typeof value === 'object') for (const inner of Object.values(value)) walk(where, inner, kinds);
  };
  for (const [key, pair] of Object.entries({ ...(words.ui?.named ?? {}), ...(words.ui?.other ?? {}) }))
    for (const text of pair as string[]) add('ui:' + key, text);
  for (const [file, value] of Object.entries(words.exports ?? {})) walk('exports:' + file, value, ['product']);
  for (const [file, value] of Object.entries(words.rendered ?? {})) walk('rendered:' + file, value);
  walk('channel', words.channel);
  return out;
}

const matches = (pattern: string, where: string) => pattern.includes('*')
  ? new RegExp('^' + pattern.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + '$').test(where)
  : where === pattern || where.startsWith(pattern);

/** The leftovers no rule allows, and the rules no leftover uses. */
export function checkLeftovers(found: Leftover[], rules: LeftoverRule[], root = ROOT): { unallowed: Leftover[]; unused: string[] } {
  const listed = new Map<string, Set<string>>();
  const listOf = (file: string) => {
    if (!listed.has(file)) listed.set(file, new Set(Object.keys(JSON.parse(readFileSync(path.join(root, file), 'utf8')).files ?? {})));
    return listed.get(file)!;
  };
  const used = new Set<string>();
  const unallowed: Leftover[] = [];
  for (const item of found) {
    const rule = rules.find(r => (r.names === 'any' || r.names === item.kind) && r.where.some(p => matches(p, item.where))
      && (!r.listedIn || listOf(r.listedIn).has(item.where.replace(/^rendered:/, ''))));
    if (rule) used.add(rule.id); else unallowed.push(item);
  }
  return { unallowed, unused: rules.map(r => r.id).filter(id => !used.has(id)) };
}
