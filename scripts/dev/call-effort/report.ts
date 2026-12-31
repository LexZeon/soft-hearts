// The numbers and the blind sheet from DIR/calls.jsonl (run.ts): I-257 thinking strength, or two chat models (--arm-b-model). No calls.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/call-effort/report.ts DIR
// Writes DIR/summary.json, DIR/blind-sheet.md (30 items, reply X and reply Y in a seeded order) and DIR/blind-key.json (which arm is which).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CHARACTERS } from './lines';

const dir = process.argv[2];
if (!dir) { console.error('say the folder of calls.jsonl'); process.exit(2); }
type Row = Record<string, any>;
const rows: Row[] = readFileSync(path.join(dir, 'calls.jsonl'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line));
const good = rows.filter(row => !row.error);
const lines = good.filter(row => row.kind === 'line'), warm = good.filter(row => row.kind === 'warm-up');

const sorted = (values: number[]) => [...values].sort((a, b) => a - b);
const median = (values: number[]) => { if (!values.length) return null; const s = sorted(values), mid = s.length >> 1; return Math.round(s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2); };
const spread = (values: number[]) => ({ n: values.length, median: median(values), min: values.length ? Math.min(...values) : null, max: values.length ? Math.max(...values) : null });
const of = (list: Row[], pick: (row: Row) => number | null | undefined) => list.map(pick).filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
const modeOf = (row: Row): 'call' | 'typed' => row.turnMode ?? 'call';
const METRICS: Record<string, (row: Row) => number | null> = {
  firstDeltaMs: row => row.firstDeltaMs, audibleMs: row => row.audibleMs, sentenceMs: row => row.sentenceMs ?? null, endMs: row => row.endMs, chars: row => row.chars,
  outputTokens: row => row.usage?.output ?? null,
};
const perArm = (list: Row[]) => Object.fromEntries(['A', 'B'].map(arm => [arm, Object.fromEntries(Object.entries(METRICS)
  .map(([name, pick]) => [name, spread(of(list.filter(row => row.arm === arm), pick))]))]));

const pairs = [...new Set(lines.map(row => row.pair as number))].sort((a, b) => a - b)
  .map(pair => ({ pair, A: lines.find(row => row.pair === pair && row.arm === 'A'), B: lines.find(row => row.pair === pair && row.arm === 'B') }))
  .filter((item): item is { pair: number; A: Row; B: Row } => !!item.A && !!item.B);
type Pair = (typeof pairs)[number];
const paired = (list: Pair[]) => Object.fromEntries(Object.entries(METRICS).map(([name, pick]) => {
  const diffs = list.map(item => { const a = pick(item.A), b = pick(item.B); return a === null || b === null ? null : b - a; }).filter((v): v is number => v !== null);
  return [name, { n: diffs.length, medianDiff: median(diffs), lower: diffs.filter(d => d < 0).length, higher: diffs.filter(d => d > 0).length, same: diffs.filter(d => d === 0).length }];
}));
const correlation = (x: number[], y: number[]) => {
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length, mx = mean(x), my = mean(y);
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < x.length; i++) { xy += (x[i] - mx) * (y[i] - my); xx += (x[i] - mx) ** 2; yy += (y[i] - my) ** 2; }
  return xx && yy ? Math.round(100 * xy / Math.sqrt(xx * yy)) / 100 : null;
};
const slim = (row: Row) => ({ character: row.character, arm: row.arm, kind: row.kind, mode: modeOf(row), line: row.line, order: row.order, firstDeltaMs: row.firstDeltaMs, audibleMs: row.audibleMs, sentenceMs: row.sentenceMs,
  endMs: row.endMs, chars: row.chars, output: row.usage?.output, input: row.usage?.input, cacheRead: row.usage?.cacheRead, cacheWrite: row.usage?.cacheWrite,
  thinking: row.thinkingBlocks, openingOk: row.openingOk, leadChars: row.leadChars, tailOk: row.tailOk, cpu: row.cpu, inputChars: row.inputChars, sessionTurn: row.sessionTurn });
const counts = (arm: string) => {
  const list = rows.filter(row => row.arm === arm);
  return { calls: list.length, errors: list.filter(row => row.error).length, openingMissing: list.filter(row => !row.openingOk).length,
    tailMissing: list.filter(row => !row.tailOk).length, tailNotLast: list.filter(row => row.tailOk && !row.tailAtEnd).length,
    withThinking: list.filter(row => row.thinkingBlocks > 0).length, models: [...new Set(list.map(row => row.model))], processes: [...new Set(list.map(row => row.process))],
    legs: [...new Set(list.map(row => row.leg))] };
};

const summary = {
  commit: rows[0]?.commit, mode: rows[0]?.mode, from: rows[0]?.at, to: rows.at(-1)?.at, calls: rows.length, pairs: pairs.length,
  marks: { A: counts('A'), B: counts('B') },
  lines: perArm(lines), paired: paired(pairs),
  byCharacter: Object.fromEntries(CHARACTERS.map(c => [c.id, { arms: perArm(lines.filter(row => row.character === c.id)), paired: paired(pairs.filter(item => item.A.character === c.id)) }])),
  warmUp: perArm(warm), firstLine: paired(pairs.filter(item => item.A.line === 1)), laterLines: paired(pairs.filter(item => item.A.line > 1)),
  firstLineArms: perArm(lines.filter(row => row.line === 1)), laterArms: perArm(lines.filter(row => row.line > 1)),
  byOrder: { first: perArm(lines.filter(row => row.order === 1)), second: perArm(lines.filter(row => row.order === 2)),
    pairedAFirst: paired(pairs.filter(item => item.A.order === 1)), pairedBFirst: paired(pairs.filter(item => item.B.order === 1)) },
  length: {
    charsVsAudible: correlation(of(lines, row => row.chars), of(lines, row => row.audibleMs)),
    charsVsEnd: correlation(of(lines, row => row.chars), of(lines, row => row.endMs)),
    diffCharsVsDiffAudible: correlation(pairs.map(item => item.B.chars - item.A.chars), pairs.map(item => item.B.audibleMs - item.A.audibleMs)),
    diffCharsVsDiffEnd: correlation(pairs.map(item => item.B.chars - item.A.chars), pairs.map(item => item.B.endMs - item.A.endMs)),
    audibleMinusFirstDelta: Object.fromEntries(['A', 'B'].map(arm => [arm, spread(of(lines.filter(row => row.arm === arm), row => row.audibleMs - row.firstDeltaMs))])),
  },
  cache: Object.fromEntries(['A', 'B'].map(arm => [arm, { read: median(of(lines.filter(row => row.arm === arm), row => row.usage?.cacheRead)),
    write: median(of(lines.filter(row => row.arm === arm), row => row.usage?.cacheWrite)), input: median(of(lines.filter(row => row.arm === arm), row => row.usage?.input)),
    inputChars: median(of(lines.filter(row => row.arm === arm), row => row.inputChars)), dispatchMs: median(of(lines.filter(row => row.arm === arm), row => row.dispatchMs)) }])),
  cpu: spread(of(lines, row => row.cpu)), waitedMs: of(lines.filter(row => row.order === 1), row => row.waitedMs).reduce((a, b) => a + b, 0),
  slowest: [...lines].sort((a, b) => b.audibleMs - a.audibleMs).slice(0, 8).map(slim),
  fastest: [...lines].sort((a, b) => a.audibleMs - b.audibleMs).slice(0, 4).map(slim),
  pairRows: pairs.map(item => ({ pair: item.pair, character: item.A.character, line: item.A.line, mode: modeOf(item.A), A: item.A.audibleMs, B: item.B.audibleMs, diff: item.B.audibleMs - item.A.audibleMs,
    sentenceA: item.A.sentenceMs, sentenceB: item.B.sentenceMs, endA: item.A.endMs, endB: item.B.endMs, charsA: item.A.chars, charsB: item.B.chars })),
  byMode: Object.fromEntries((['call', 'typed'] as const).map(mode => [mode, { arms: perArm(lines.filter(row => modeOf(row) === mode)), paired: paired(pairs.filter(item => modeOf(item.A) === mode)),
    warmUp: perArm(warm.filter(row => modeOf(row) === mode)) }])),
};
// With and without a thinking block; how sure the paired difference is (bootstrap over the pairs, fixed seed); how often a reply was late.
let draw = 7;
const uniform = () => { draw = (draw * 48271) % 2147483647; return draw / 2147483647; };
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const interval = (values: number[], of95: (sample: number[]) => number) => {
  const all = sorted(Array.from({ length: 20_000 }, () => of95(values.map(() => values[Math.floor(uniform() * values.length)]))));
  return [Math.round(all[500]), Math.round(all[19_499])];
};
const extra = {
  byThinking: Object.fromEntries(['A', 'B'].flatMap(arm => [false, true].map(thought => {
    const list = lines.filter(row => row.arm === arm && row.thinkingBlocks > 0 === thought);
    return [arm + (thought ? ' thought' : ' no thought'), { n: list.length, firstDeltaMs: median(of(list, row => row.firstDeltaMs)), audibleMs: median(of(list, row => row.audibleMs)),
      endMs: median(of(list, row => row.endMs)) }];
  }))),
  sure: Object.fromEntries(['firstDeltaMs', 'audibleMs', 'sentenceMs', 'endMs'].filter(name => pairs.every(item => typeof item.A[name] === 'number' && typeof item.B[name] === 'number')).map(name => {
    const diffs = pairs.map(item => item.B[name] - item.A[name]);
    return [name, { meanDiff: Math.round(mean(diffs)), mean95: interval(diffs, mean), median95: interval(diffs, sample => median(sample)!),
      fasterBy500: diffs.filter(d => d < -500).length, slowerBy500: diffs.filter(d => d > 500).length }];
  })),
  late: Object.fromEntries(['A', 'B'].map(arm => [arm, { over2500: lines.filter(row => row.arm === arm && row.audibleMs > 2500).length,
    over3500: lines.filter(row => row.arm === arm && row.audibleMs > 3500).length }])),
  actionMarks: Object.fromEntries(['A', 'B'].map(arm => [arm, rows.filter(row => row.arm === arm).reduce((n, row) => n + (String(row.raw).match(/⟦/gu)?.length ?? 0), 0)])),
  sheetHasMarks: lines.some(row => /[⟦⟧]|<sh-/u.test(row.visible)),
};
// What each arm's processes were started with and what was reported; the format misses by line; thinking by mode.
const names = new RegExp(CHARACTERS.map(c => c.name).join('|'), 'gu');
const misses = (row: Row) => {
  const out: string[] = [], visible = String(row.visible), stray = visible.replace(names, '').match(/[A-Za-z][A-Za-z'_-]*/gu);
  if (row.error) out.push('error');
  if (!row.openingOk) out.push(String(row.raw).includes('<sh-open>') ? `opening marker not first (${row.leadChars} chars before)` : 'no opening marker');
  const asked = row.tailAsked ?? modeOf(row) === 'call';
  if (asked && !row.tailOk) out.push('private note missing or unreadable');
  if (asked && row.tailOk && !row.tailAtEnd) out.push('text after the private note');
  if (!asked && String(row.raw).includes('<sh-state-')) out.push('a private note nobody asked for');
  if (/<sh-|<\/sh-|[⟦⟧⟪⟫{}]|"delta"|"confidence"/u.test(visible)) out.push('private marks in the visible text');
  if (stray) out.push('Latin letters in the visible text: ' + [...new Set(stray)].join(' '));
  return out;
};
const uniq = (values: unknown[]) => [...new Set(values.filter(Boolean))];
Object.assign(extra, {
  format: rows.map(row => ({ arm: row.arm, mode: modeOf(row), character: row.character, line: row.line, misses: misses(row) })).filter(item => item.misses.length),
  formatOk: Object.fromEntries(['A', 'B'].map(arm => [arm, { calls: rows.filter(row => row.arm === arm).length, clean: rows.filter(row => row.arm === arm && !misses(row).length).length,
    tailAsked: rows.filter(row => row.arm === arm && (row.tailAsked ?? modeOf(row) === 'call')).length }])),
  started: Object.fromEntries(['A', 'B'].map(arm => { const list = rows.filter(row => row.arm === arm); return [arm, {
    modelArgs: uniq(list.flatMap(row => row.modelArgs ?? [])), argsRest: uniq(list.flatMap(row => row.argsRest ?? [])), initModels: uniq(list.flatMap(row => row.initModels ?? [])),
    replyModels: uniq(list.flatMap(row => row.replyModels ?? [])), billed: Object.assign({}, ...list.map(row => row.billed ?? {})),
    stderr: uniq(list.flatMap(row => row.stderr ?? [])), stderrLines: list.reduce((n, row) => n + (row.stderr?.length ?? 0), 0) }]; })),
  thinkingByMode: Object.fromEntries((['call', 'typed'] as const).map(mode => [mode, Object.fromEntries(['A', 'B'].map(arm => { const list = lines.filter(row => row.arm === arm && modeOf(row) === mode);
    return [arm, { calls: list.length, thought: list.filter(row => row.thinkingBlocks > 0).length, thinkingChars: median(of(list, row => row.thinkingChars)),
      firstThinkingMs: median(of(list, row => row.firstThinkingMs)), output: median(of(list, row => row.usage?.output)), cacheRead: median(of(list, row => row.usage?.cacheRead)),
      cacheWrite: median(of(list, row => row.usage?.cacheWrite)), input: median(of(list, row => row.usage?.input)) }]; }))])),
});
Object.assign(summary, extra);
writeFileSync(path.join(dir, 'summary.json'), JSON.stringify(summary, null, 1));

// ---- the blind sheet: half the items show arm A as X, half as Y, decided by a seeded shuffle
let seed = 1222;
const random = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const aIsX = pairs.map((_, i) => i < Math.ceil(pairs.length / 2));
for (let i = aIsX.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [aIsX[i], aIsX[j]] = [aIsX[j], aIsX[i]]; }
const clean = (text: string) => String(text).replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu, '[邮箱]').split(/\r?\n/u).map(line => line.trim()).filter(Boolean).join(' / ');
const ordered = [...pairs].sort((a, b) => a.A.line - b.A.line || CHARACTERS.findIndex(c => c.id === a.A.character) - CHARACTERS.findIndex(c => c.id === b.A.character));
const mixed = pairs.some(item => modeOf(item.A) === 'typed');
const sheet = [mixed ? '# 回复盲测卷' : '# 通话回复盲测卷', '',
  mixed ? '每题是同一个角色、同一句话的两条回复。有的题是在打语音电话（回复会被念出来），有的是打字聊天（回复显示在气泡里），每题写明是哪一种。'
    : '每题是同一个角色、同一句话的两条回复。角色在和用户打语音电话，回复会被念出来。',
  '每题判两件事，各填 X、Y 或"差不多"：',
  '1. 哪条更像这个角色本人。', mixed ? '2. 你更想收到哪条（接得住话、自然、不答非所问、不编造）。' : '2. 打电话时你更想听到哪条（接得住话、自然、不答非所问）。',
  '某条明显有问题（出戏、编造、漏出内部内容、没法念）另记一句。', '',
  '注意：每条回复之前，她和用户已经聊过几句，两条各自接着自己那边的前文，所以偶尔会提到对方没提到的事。', ''];
const key: Record<string, unknown>[] = [];
ordered.forEach((item, index) => {
  const character = CHARACTERS.find(c => c.id === item.A.character)!, x = aIsX[index] ? item.A : item.B, y = aIsX[index] ? item.B : item.A;
  const kind = mixed ? (modeOf(item.A) === 'typed' ? '（打字）' : '（打电话）') : '';
  sheet.push(`## 第 ${index + 1} 题　${character.name}${kind}`, '', `她是谁：${character.about}`, '', `用户${modeOf(item.A) === 'typed' ? '打字' : '说'}：${item.A.user}`, '',
    `- 回复 X：${clean(x.visible)}`, `- 回复 Y：${clean(y.visible)}`, '', '更像她：______　更想听：______　备注：', '');
  key.push({ item: index + 1, character: character.id, mode: modeOf(item.A), line: item.A.line, X: x.arm, Y: y.arm });
});
writeFileSync(path.join(dir, 'blind-sheet.md'), sheet.join('\n'));
const armB = rows.find(row => row.arm === 'B');
writeFileSync(path.join(dir, 'blind-key.json'), JSON.stringify({ seed: 1222, arms: { A: 'as the app starts it today',
  B: armB?.armModel ? `the same with --model ${armB.armModel}` : 'the same plus --effort low' }, items: key }, null, 1));
console.log(JSON.stringify({ ...summary, pairRows: undefined, byCharacter: undefined }, null, 1));
console.log(JSON.stringify(summary.byCharacter));
for (const row of summary.pairRows) console.log(JSON.stringify(row));
