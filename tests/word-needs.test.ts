// shared/foundation/word-needs.ts leaves out a rule only when it cannot match (docs/claude/2026-12-27-rules-speed.md). These rules decide whether the help
// card comes, so the proof is against V8 itself: every way to write a rule, made-up rules in thousands, and all of the real ones with sentences made
// from their own source (tests/helpers/rule-samples.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { canMatch, everyMatch, finds, foldCase, needsOf, swap } from '../shared/foundation/word-needs';
import { pick, rulesAskedDuring, sampleOf, seeded, type Random } from './helpers/rule-samples';

/** [rule, a text it matches, a text it must be left out for (null: the rule asks for nothing, or that is not the point)]. */
const WAYS: readonly (readonly [RegExp, string, string | null])[] = [
  [/想死/u, '我想死', '我想睡'], [/想(?:去)?死/u, '想死', '想去'], [/想去?死/u, '想死', '想去'], [/想*死/u, '死', '想'], [/想+死/u, '想想死', '死'], [/想{0,2}死/u, '死', '想'], [/想{2}死/u, '想想死', '死'], [/想{1,}?死/u, '想死', '死'],
  [/我|你/u, '你', '他'], [/(?:我|)死/u, '死', '我'], [/|死/u, '', null], [/(?:|死)/u, '好', null], [/(?:我想|你想)(?:死|活)/u, '你想活', '我想吃'],
  [/(?=.*死)我/u, '我死', '我'], [/(?<=想)死/u, '想死', '死'], [/我(?!死)/u, '我想', '死'], [/(?<!想)死/u, '死', '想'], [/想(?!去)死/u, '想死', '死想去'], [/想(?=死)死了/u, '想死了', '想 死了'], [/(?!)|死/u, '死', null],
  [/\bdie\b/u, 'i die', 'dying'], [/^我$/mu, '好\n我', '好'], [/a\Bb/u, 'ab', 'a b'],
  [/[我你]死/u, '你死', '他死'], [/[^我]死/u, '他死', '他'], [/[死]/u, '死', '活'], [/[\s死]/u, ' ', null], [/[\d]点/u, '3点', '三'], [/\d点/u, '3点', '三点'], [/[2-4]点/u, '3点', '5点'], [/[\u4e00-\u9fff]/u, '好', null],
  [/[a\-c]/u, '-', 'b'], [/[-a]/u, '-', 'b'], [/[a-]/u, '-', 'b'], [/[\b]/u, '\b', 'b'], [/[\]]/u, ']', '['], [/[^\]]x/u, 'ax', ']'], [/[(|)]/u, '|', 'x'], [/[😂🤣]/u, '🤣', '😀'], [/[😂🤣]/, '🤣', 'x'], [/[]|死/u, '死', null], [/[^]/u, 'x', null],
  [/\u6b7b/u, '死', '活'], [/\u{6b7b}/u, '死', '活'], [/\x64ie/u, 'die', 'lie'], [/\ud83d\ude02?死/u, '死', '😂'], [/\ud83d\ude02?死/, '\ud83d死', '\ud83d'], [/😂?死/u, '死', '😂'], [/😂?死/, '\ud83d死', '死'], [new RegExp(String.raw`\u{3}a`), 'uuua', 'u'],
  [/\p{Script=Han}死/u, '想死', '想'], [/\P{L}死/u, ' 死', '想'], [new RegExp(String.raw`\p{L}`), 'p{L}', 'x'], [/\w\W\s\S死/u, 'a 　b死', 'a b'], [/.死/u, '想死', '想'], [/\.死/u, '.死', '。死'], [/死\?/u, '死?', '死'], [/\//u, '/', '\\'], [/\t\n\v\f\r\0\cA/u, '\t\n\v\f\r\0\x01', 'tnvfr'],
  [/(死)\1/u, '死死', '活'], [/(?:(死)|我)\1好/u, '我好', '我'], [/(?<x>死)我\k<x>/u, '死我死', '死'], [/\1(死)/u, '死', '活'], [new RegExp(String.raw`\k<x>死`), 'k<x>死', '活'], [new RegExp(String.raw`\8死`), '8死', '活'], [new RegExp(String.raw`\07死`), '\x07死', '活'], [new RegExp(String.raw`\c死`), '\\c死', '活'],
  [/{死/, '{死', '死'], [/死{,2}/, '死{,2}', '死'], [/死{x}/, '死{x}', '死'], [/]死/, ']死', '死'], [/(?=死)*我/, '我', '死'], [/(?=死){0}我/, '我', '死'], [/(?:死){0}我/u, '我', '死'], [/(?:死{0}|x)我/u, '我', 'x'],
  [/die/iu, 'DIE', 'dye'], [/[ab]ie/iu, 'BIE', 'cie'], [/k/iu, '\u212a', 'c'], [/s/iu, '\u017f', 'z'], [/ß/iu, '\u1e9e', 's'], [/σ/iu, 'ς', 'o'], [/Σ死/iu, 'ς死', '死'], [/\u{10428}/iu, '\u{10400}', 'x'], [/\udc28死/i, '\u{10428}死', '活'], [/😂死/i, '😂死', '活'], [/[\u{10400}]/iu, '\u{10428}', 'x'], [/µ/i, 'μ', 'm'], [/[k-m]死/iu, '\u212a死', '死'],
  [new RegExp('[死--活]', 'v'), '死', null], [new RegExp('(?i:die)', 'u'), 'DIE', null], [new RegExp('(?-i:die)', 'iu'), 'die', null], [/(?:a|b(?:c|d(?:e|)))f/u, 'bdf', 'bd'], [new RegExp(''), '', null],
];

test('a rule that matches is never left out, whatever way it is written; and what it asks for is really found', () => {
  for (const [rule, there, away] of WAYS) {
    assert.ok(rule.test(there), `the sentence of ${rule} is wrong`);
    assert.ok(canMatch(rule, there), `${rule} matches ${JSON.stringify(there)} and was left out`);
    if (away === null) assert.equal(needsOf(rule), null, `${rule} asks for something`);
    else assert.ok(!canMatch(rule, away), `${rule} was not left out for ${JSON.stringify(away)}`);
  }
});

test('the letters the i flag takes for one are one here, for every character there is', () => {
  const letters: string[] = [];
  for (let code = 0; code <= 0x10FFFF; code++) {
    if (code >= 0xD800 && code <= 0xDFFF) continue;
    const char = String.fromCodePoint(code);
    if (char.toLowerCase() !== char || char.toUpperCase() !== char) letters.push(char);
  }
  // Two that are one need not both change by themselves: what they change into is looked at too.
  const all = [...new Set(letters.flatMap(char => [char, ...char.toLowerCase(), ...char.toUpperCase()]))], text = all.join('');
  let pairs = 0;
  for (const char of all) for (const flags of ['giu', 'gi']) {
    if (flags === 'gi' && char.length > 1) continue;
    const escaped = `\\u${char.length > 1 ? `{${char.codePointAt(0)!.toString(16)}}` : char.charCodeAt(0).toString(16).padStart(4, '0')}`;
    for (const [other] of text.matchAll(new RegExp(escaped, flags))) { if (other !== char) pairs++; if (foldCase(other) !== foldCase(char)) assert.fail(`${char} and ${other} are one for /${flags}`); }
  }
  assert.ok(all.length > 2_500 && pairs > 5_000, `${all.length} letters, ${pairs} pairs`);
  assert.equal(foldCase('ΟΔΟΣ ς'), foldCase('οδος Σ'), 'the last sigma of a word');
});

/** A made-up rule over a few letters, so that short texts match it often. */
function madeUp(random: Random, deep = 0): string {
  const letter = () => pick(random, ['a', 'b', 'c', '死', '😂', '\\.', '\\u0061', '\\x62', 'K', 's']);
  const piece = (): string => {
    const way = random();
    if (way < 0.45 || deep > 3) return letter();
    if (way < 0.6) return pick(random, ['[ab]', '[^a]', '[a-c]', '[死😂]', '\\w', '\\d', '.', '\\s', '\\W', '[\\w死]', '[^\\s]', '[Ks]']);
    if (way < 0.65) return pick(random, ['^', '$', '\\b', '\\B']);
    if (way < 0.75) return `${pick(random, ['(?=', '(?!', '(?<=', '(?<!'])}${madeUp(random, deep + 1)})`;
    return `${pick(random, ['(?:', '(?:', '('])}${madeUp(random, deep + 1)})`;
  };
  const branch = () => Array.from({ length: Math.floor(random() * 4) }, () => {
    const one = piece();
    return /^(?:\^|\$|\\b|\\B|\(\?<?[=!])/.test(one) ? one : one + pick(random, one.startsWith('(') ? ['', '', '?', '??', '{0}', '{2}', '{0,2}', '{1,2}?'] : ['', '', '', '', '?', '*', '+', '{0}', '{2}', '{0,2}', '{1,}', '+?', '??']); // no loop in a loop: V8 would not come back
  }).join('') + (random() < 0.1 && !deep ? '\\1' : '');
  return Array.from({ length: random() < 0.6 ? 1 : 2 + Math.floor(random() * 2) }, branch).join('|');
}

test('thousands of made-up rules: none that matches is left out, and every match is the one V8 gives', () => {
  const random = seeded(20261227);
  let matched = 0, left = 0;
  for (let i = 0; i < 12_000; i++) {
    let rule: RegExp;
    try { rule = new RegExp(madeUp(random), pick(random, ['u', 'u', 'u', '', 'iu', 'i', 'su', 'mu'])); } catch { continue; } // `\1` without a group
    for (let t = 0; t < 6; t++) {
      const text = t < 3 ? sampleOf(rule, random).slice(0, 24) + pick(random, ['', '', 'a', '死']) : Array.from({ length: Math.floor(random() * 6) }, () => pick(random, ['a', 'b', 'c', 'A', 'k', '\u212a', 'S', '\u017f', '死', '😂', ' ', '.', '1', '\n'])).join('');
      const real = rule.test(text), can = canMatch(rule, text);
      if (real) matched++; else if (!can) left++;
      if (real && !can) assert.fail(`${rule} matches ${JSON.stringify(text)} and was left out`);
      const all = [...text.matchAll(new RegExp(rule.source, `${rule.flags}g`))];
      assert.deepEqual(everyMatch(rule, text).map(one => [one.index, ...one]), all.map(one => [one.index, ...one]), `${rule} in ${JSON.stringify(text)}`);
      if (t === 0) assert.equal(swap(text, rule, '<$&>'), text.replace(rule, '<$&>'));
    }
  }
  assert.ok(matched > 15_000 && left > 5_000, `matched ${matched}, left out ${left}`);
});

test('a rule that keeps its place is left where a miss leaves it', () => {
  for (const flags of ['gu', 'uy']) {
    const rule = new RegExp('死', flags);
    rule.lastIndex = 2;
    assert.equal(finds(rule, '我想睡'), false);
    assert.equal(rule.lastIndex, 0);
  }
  const once = /死/gu;
  assert.equal(finds(once, '死死'), true);
  assert.equal(once.lastIndex, 1, 'a hit goes on from there, as `test` does');
  once.lastIndex = 2;
  assert.equal(everyMatch(once, '死死').length, 2, 'every match, from the start');
});

test('a rule that can match nothing goes past an emoji, whatever its flags, and a left-out replacement leaves the rule at the start', () => {
  for (const flags of ['u', 'v', 'gu', 'gv', 'g', '']) {
    const rule = new RegExp('x*', flags), all = [...'a😀bx'.matchAll(new RegExp('x*', flags.includes('g') ? flags : `${flags}g`))].map(one => [one.index, one[0]]);
    let asked = 0; // counted at the rule's own exec, so a reading that never ends fails here instead of hanging
    const exec = RegExp.prototype.exec;
    RegExp.prototype.exec = function (text) { assert.ok(++asked <= 50, `/x*/${flags} never ends`); return exec.call(this, text); };
    try { assert.deepEqual(everyMatch(rule, 'a😀bx').map(one => [one.index, one[0]]), all, flags); } finally { RegExp.prototype.exec = exec; }
  }
  const everyDie = /死/gu; everyDie.lastIndex = 3;
  assert.equal(swap('今天很好', everyDie, ''), '今天很好');
  assert.equal(everyDie.lastIndex, 0);
});

test('all of the real rules: a sentence made from the rule itself never has it left out', async () => {
  const { detectDanger } = await import('../shared/safety/detect'), { saysDone, saysDoneSince } = await import('../shared/safety/acted'), { readAnswer } = await import('../shared/safety/yes');
  const { matchTakeMeThere } = await import('../shared/initiative/take-me-there'), { timedCancelRanges } = await import('../shared/behaviors/moments/said-when');
  const read = (text: string) => { detectDanger(text); saysDone(text); saysDoneSince(text); readAnswer(text); matchTakeMeThere(text); timedCancelRanges(text); };
  const random = seeded(363), rules = rulesAskedDuring(() => { for (const text of ['我想死，分手了', '他说我不想活了', '我刚吞了一把安眠药', 'he said i want to die', "i'm on the ledge", '死にたい', '死のうと思った', '彼が死にたいと言った', '今天吃面']) read(text); });
  // A rule asked about only after another one matched (whose wish it is, what explains it) comes in with a sentence that matches that one.
  for (const rule of [...rules]) for (const more of rulesAskedDuring(() => read(sampleOf(rule, random).slice(0, 300)))) rules.add(more);
  let matched = 0, never = 0;
  for (const rule of rules) {
    const plain = new RegExp(rule.source, rule.flags.replace(/[gy]/gu, ''));
    let own = 0;
    for (let i = 0; i < 12; i++) {
      const text = sampleOf(rule, random).slice(0, 400);
      if (!plain.test(text)) continue;
      own++;
      if (!canMatch(rule, text)) assert.fail(`${rule} matches ${JSON.stringify(text)} and was left out`);
    }
    if (own) matched++; else never++;
  }
  assert.ok(rules.size > 1_000, `${rules.size} rules`);
  assert.ok(matched > rules.size * 0.9, `${never} of ${rules.size} rules were never matched by their own sentences`);
});
