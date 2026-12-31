// Resolves a file's conflict hunks one by one from a spec, for a merge where two branches each added their rows at the same places
// (two soft-layer tools made in parallel: docs/claude/2026-12-04-soft-layer-batches-3-4-merge.md).
// Usage (from the repo root, in the middle of a merge): node scripts/dev/merge-tools/resolve-hunks.cjs <spec.json>
// spec-press.json and spec-sway.json beside this file are the two specs that were used; a new merge writes its own.
// Nothing is written unless every file's rules fit. Goldens are not resolved here: take main's and re-record them.
// spec: { "<file>": [rule, rule, ...] } with one rule per hunk, in order. Rules:
//   "T" | "O"                 theirs only | ours only
//   "T+O" | "O+T"             both, in that order
//   { "chain": " };" }        theirs with that closer at the end of its last line turned into ",", then ours
//   { "chainHead": " } };" }  theirs' FIRST line with that closer turned into ",", then ours, then the rest of theirs
//   { "between": [..lines] }  theirs, the given lines, ours
//   { "dropLastBoth": "x" }   theirs without its last line, ours without its last line, then the line x
//   { "sub": [from, to] }     ours with `from` (exactly once) replaced by `to`
//   { "subT": [[from, to]..] } theirs with each `from` (exactly once) replaced by `to`
// Ours first (2026-12-04, sway after press and eyes):
//   { "chainO": " };" }                   ours with that closer at the end of its last line turned into ",", then theirs
//   { "chainO": " };", "then": [..lines] } the same, then the given lines in place of theirs
//   { "chainOAt": [index, " } };"] }      ours up to line `index` (0-based) with that line's closer turned into ",", theirs, the rest of ours
//   { "betweenO": [..lines] }             ours, the given lines, theirs
//   { "dropLastBothO": "x" }              ours without its last line, theirs without its last line, then the line x
//   { "subO": [[from, to]..] }            ours with each `from` (exactly once) replaced by `to`
const fs = require('fs');
const spec = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const once = (text, from, to, what) => {
  const n = text.split(from).length - 1;
  if (n !== 1) throw Error(`${what}: expected "${from}" once, found ${n}`);
  return text.replace(from, () => to);
};
const closed = (line, closer, what) => {
  if (!line.endsWith(closer)) throw Error(`${what}: the line does not end with "${closer}": ${line.slice(-60)}`);
  return line.slice(0, line.length - closer.length) + ',';
};
const plans = [];
for (const [file, rules] of Object.entries(spec)) {
  const text = fs.readFileSync(file, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(eol), out = [];
  let hunk = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].startsWith('<<<<<<< ')) { out.push(lines[i]); continue; }
    const ours = [], theirs = [];
    let side = ours;
    for (i++; !lines[i].startsWith('>>>>>>> '); i++) {
      if (lines[i].startsWith('||||||| ')) { side = []; continue; }
      if (lines[i] === '=======') { side = theirs; continue; }
      side.push(lines[i]);
    }
    const rule = rules[hunk++], what = `${file} hunk ${hunk}`;
    if (rule === undefined) throw Error(`${what}: no rule`);
    if (rule === 'T') out.push(...theirs);
    else if (rule === 'O') out.push(...ours);
    else if (rule === 'T+O') out.push(...theirs, ...ours);
    else if (rule === 'O+T') out.push(...ours, ...theirs);
    else if (rule.chain) out.push(...theirs.slice(0, -1), closed(theirs[theirs.length - 1], rule.chain, what), ...ours);
    else if (rule.chainHead) out.push(closed(theirs[0], rule.chainHead, what), ...ours, ...theirs.slice(1));
    else if (rule.between) out.push(...theirs, ...rule.between, ...ours);
    else if (rule.dropLastBoth) out.push(...theirs.slice(0, -1), ...ours.slice(0, -1), rule.dropLastBoth);
    else if (rule.sub) out.push(...once(ours.join(eol), rule.sub[0], rule.sub[1], what).split(eol));
    else if (rule.subT) out.push(...rule.subT.reduce((joined, [from, to]) => once(joined, from, to, what), theirs.join(eol)).split(eol));
    else if (rule.chainO) out.push(...ours.slice(0, -1), closed(ours[ours.length - 1], rule.chainO, what), ...(rule.then ?? theirs));
    else if (rule.chainOAt) { const [at, closer] = rule.chainOAt; out.push(...ours.slice(0, at), closed(ours[at], closer, what), ...theirs, ...ours.slice(at + 1)); }
    else if (rule.betweenO) out.push(...ours, ...rule.betweenO, ...theirs);
    else if (rule.dropLastBothO) out.push(...ours.slice(0, -1), ...theirs.slice(0, -1), rule.dropLastBothO);
    else if (rule.subO) out.push(...rule.subO.reduce((joined, [from, to]) => once(joined, from, to, what), ours.join(eol)).split(eol));
    else throw Error(`${what}: unknown rule ${JSON.stringify(rule)}`);
  }
  if (hunk !== rules.length) throw Error(`${file}: ${hunk} hunks, ${rules.length} rules`);
  plans.push([file, out.join(eol), hunk]);
}
// Nothing is written unless every file's rules fit.
for (const [file, text, hunk] of plans) { fs.writeFileSync(file, text); console.log(`${file}: ${hunk} hunks resolved`); }
