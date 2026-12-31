// Compares a re-recorded golden with the one at HEAD: flattens both, replaces digits in keys with '#', and compares the multisets of
// "key = value". Prints what only one side has (first lines), so "only numbering moved, plus the new tool's rows" can be read off.
// Usage (repo root, before committing the re-recorded file): node scripts/dev/merge-tools/golden-compare.cjs <path> [word to count among the new rows]
const fs = require('fs');
const { execFileSync } = require('child_process');
const [file, word] = process.argv.slice(2);
const flat = (value, key, out) => {
  if (value !== null && typeof value === 'object') { for (const [k, v] of Object.entries(value)) flat(v, key ? `${key}.${k}` : k, out); return out; }
  out.push(`${key.replace(/\d+/g, '#')} = ${JSON.stringify(value)}`);
  return out;
};
const count = list => list.reduce((map, line) => map.set(line, (map.get(line) ?? 0) + 1), new Map());
const before = count(flat(JSON.parse(execFileSync('git', ['show', `HEAD:${file}`], { maxBuffer: 1 << 28 }).toString('utf8')), '', []));
const after = count(flat(JSON.parse(fs.readFileSync(file, 'utf8')), '', []));
const gone = [], came = [];
for (const [line, n] of before) { const m = after.get(line) ?? 0; if (m < n) gone.push([line, n - m]); }
for (const [line, n] of after) { const m = before.get(line) ?? 0; if (m < n) came.push([line, n - m]); }
const total = list => list.reduce((sum, [, n]) => sum + n, 0);
console.log(`${file}: ${[...before.values()].reduce((a, b) => a + b, 0)} entries before, ${[...after.values()].reduce((a, b) => a + b, 0)} after; gone ${total(gone)}, new ${total(came)}`);
if (word) console.log(`  new rows that hold "${word}": ${total(came.filter(([line]) => line.includes(word)))}; that do not: ${total(came.filter(([line]) => !line.includes(word)))}`);
for (const [line, n] of gone.slice(0, 12)) console.log(`  - (${n}) ${line.slice(0, 260)}`);
for (const [line, n] of came.filter(([line]) => !word || !line.includes(word)).slice(0, 14)) console.log(`  + (${n}) ${line.slice(0, 260)}`);
