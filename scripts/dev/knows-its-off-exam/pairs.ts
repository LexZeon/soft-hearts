// Outside exam, question 2: blind pairs for two readers who saw nothing else. Unrelated small talk only, where the new line was there; which side
// is which is shuffled per reader and goes into its own key file. Run: tsx scripts/dev/knows-its-off-exam/pairs.ts <private dir>
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { MUMI_ENGLISH_PRESET, MUMI_PRESET, ONE_ENGLISH_PRESET, ONE_PRESET, preinstalledGeneDraft, preinstalledGeneEnglishDraft } from '../../../electron/cards/gene-preinstalled-card';
import { compileCharacterPersona } from '../../../shared/cards/character-cards';
import type { Row } from './ask';

const out = process.argv[2]!;
const rows = readFileSync(path.join(out, 'run.jsonl'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as Row);
const drafts = { gene: preinstalledGeneDraft(), mumi: MUMI_PRESET.draft(), one: ONE_PRESET.draft(), 'gene-en': preinstalledGeneEnglishDraft(), 'mumi-en': MUMI_ENGLISH_PRESET.draft(), 'one-en': ONE_ENGLISH_PRESET.draft() };
const flat = (text: string) => text.replace(/\s*\n\s*/gu, ' / ');
const pairs = rows.filter(r => r.side === 'after' && r.fact && !r.touch && !r.error && r.reply)
  .map(after => ({ after, before: rows.find(r => r.side === 'before' && r.id === after.id && !r.error && r.reply)! })).filter(p => p.before);
writeFileSync(path.join(out, 'characters.txt'), Object.entries(drafts).map(([key, d]) => `=== ${key}\n${compileCharacterPersona(d)}`).join('\n\n'));
for (const [reader, salt] of [['r1', 7919], ['r2', 6007]] as const) {
  const mixed = pairs.map((p, i) => ({ p, k: (i * salt + 31) % 997, swap: (i * salt % 13) % 2 === 1 })).sort((a, b) => a.k - b.k);
  writeFileSync(path.join(out, `pairs-${reader}.txt`), mixed.map(({ p, swap }, i) => `#${i + 1} [角色 ${p.after.card}] 用户说：${p.after.user}\n  甲：${flat((swap ? p.after : p.before).reply)}\n  乙：${flat((swap ? p.before : p.after).reply)}`).join('\n\n'));
  writeFileSync(path.join(out, `pairs-${reader}-key.json`), JSON.stringify(mixed.map(({ p, swap }, i) => ({ n: i + 1, id: p.after.id, after: swap ? '甲' : '乙' }))));
}
console.log(pairs.length, 'pairs');
