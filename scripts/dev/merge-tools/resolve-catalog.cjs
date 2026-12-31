// Resolves shared/safety/agent-channel-catalog.json when two branches each added a soft tool's settings at the same place.
// Usage (repo root, in the middle of a merge): node scripts/dev/merge-tools/resolve-catalog.cjs <their id prefix> <an id of ours> [after]
//   without "after": theirs' ids and entries go BEFORE ours (the id of ours is our first one)      e.g. soft_press soft_eyes
//   with "after":    theirs' ids and entries go AFTER ours (the id of ours is our last one)         e.g. soft_sway soft_eyes_amount after
// Shape it expects, in order:
//   hunk 1: the set_setting enum line (one line a side)
//   hunk 2: the head of each side's first entry (the lines before the shared "kind" line)
//   shared: the first entry's tail, "}," and "{"
//   hunk 3 (and the last): the rest of each side's entries, up to (not with) the shared closing "},"
const fs = require('fs');
const [theirId, ourId, where] = process.argv.slice(2);
const after = where === 'after';
const file = 'shared/safety/agent-channel-catalog.json';
const text = fs.readFileSync(file, 'utf8');
const eol = text.includes('\r\n') ? '\r\n' : '\n';
const lines = text.split(eol);
const parts = []; // strings (shared lines) and { ours, theirs }
for (let i = 0; i < lines.length; i++) {
  if (!lines[i].startsWith('<<<<<<< ')) { parts.push(lines[i]); continue; }
  const hunk = { ours: [], theirs: [] };
  let side = hunk.ours;
  for (i++; !lines[i].startsWith('>>>>>>> '); i++) {
    if (lines[i] === '=======') { side = hunk.theirs; continue; }
    side.push(lines[i]);
  }
  parts.push(hunk);
}
const at = parts.map((part, index) => (typeof part === 'string' ? -1 : index)).filter(index => index >= 0);
if (at.length !== 3) throw Error(`expected 3 hunks, found ${at.length}`);
const [h1, h2, h3] = at.map(index => parts[index]);
// hunk 1: the enum line
if (h1.ours.length !== 1 || h1.theirs.length !== 1) throw Error('hunk 1 is not one line a side');
const ids = line => [...line.matchAll(/"([a-z0-9_]+)"/g)].map(match => match[1]);
const added = ids(h1.theirs[0]).filter(id => !ids(h1.ours[0]).includes(id));
if (!added.length || !added.every(id => id.startsWith(theirId))) throw Error(`theirs added ${added.join(', ')}`);
const mark = `"${ourId}"`, quoted = added.map(id => `"${id}"`).join(', ');
if (h1.ours[0].split(mark).length !== 2) throw Error(`ours does not hold ${mark} once`);
const enumLine = h1.ours[0].replace(mark, () => (after ? `${mark}, ${quoted}` : `${quoted}, ${mark}`));
// the shared lines between hunk 2 and hunk 3: the first entry's tail, then "}," and "{"
const between = parts.slice(at[1] + 1, at[2]);
if (!between.every(line => typeof line === 'string')) throw Error('something else between hunk 2 and hunk 3');
const close = between.slice(-2);
if (close[0].trim() !== '},' || close[1].trim() !== '{') throw Error(`the shared lines do not end with "}," "{": ${JSON.stringify(close)}`);
const tail = between.slice(0, -2);
const [first, second] = after ? ['ours', 'theirs'] : ['theirs', 'ours'];
const out = [
  ...parts.slice(0, at[0]), enumLine, ...parts.slice(at[0] + 1, at[1]),
  ...h2[first], ...between, ...h3[first], ...close,
  ...h2[second], ...tail, ...close, ...h3[second],
  ...parts.slice(at[2] + 1),
];
const result = out.join(eol);
JSON.parse(result);
fs.writeFileSync(file, result);
console.log(`catalog resolved: ${added.join(', ')} put ${after ? 'after' : 'before'} ${ourId}; ${h2.theirs.length + h3.theirs.length} of their lines, ${h2.ours.length + h3.ours.length} of ours`);
