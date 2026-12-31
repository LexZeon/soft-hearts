// I-286 step 1: score a lip-sync predictor against the SAPI ground truth made by generate.ps1.
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/score.mjs [--dir .local/lipsync-eval] [--predictor ./my.mjs]
//        [--threshold 0.15] [--no-ease] [--shift 0] [--json out.json] [--matrix]
// --predictor: a module whose default export is a predictor (see score-core.mjs). Without it the baselines run: current mouth + majority.
// Run it through tsx: the "current" baseline imports the real TypeScript of the mouth.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CLASSES, STEP_MS, truthFrames, toClasses, agreement, addAgreement, zeroAgreement, majority, timing, poolTiming, alignmentCheck,
} from './score-core.mjs';
import { currentMouth, DEFAULT_OPEN_SHARE } from './baselines.mjs';
import { refineSapiVisemes, classOfPolicy } from './viseme-policy.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Read a 16-bit PCM mono RIFF wav into a Float32Array in -1..1. */
export function readWav(file) {
  const b = fs.readFileSync(file);
  let p = 12, rate = 24000, data = null;
  while (p + 8 <= b.length) {
    const tag = b.toString('ascii', p, p + 4), size = b.readUInt32LE(p + 4);
    if (tag === 'fmt ') rate = b.readUInt32LE(p + 12);
    if (tag === 'data') { data = b.subarray(p + 8, Math.min(b.length, p + 8 + size)); break; }
    p += 8 + size + (size & 1);
  }
  if (!data) throw new Error(`no data chunk in ${file}`);
  const n = data.length >> 1, out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = data.readInt16LE(i * 2) / 32768;
  return { samples: out, sampleRate: rate };
}

/**
 * Load every sentence (wav + timeline json) in a folder, sorted by id. `policy` ('legacy' | 'strict', see viseme-policy.mjs) decides what
 * SAPI viseme 1 (ae ah ax) counts as; each sentence carries its `classOf`, which every scoring function below passes to truthFrames.
 */
export function loadSet(dir, { policy = 'legacy' } = {}) {
  const classOf = classOfPolicy(policy);
  return fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const { samples, sampleRate } = readWav(path.join(dir, f.replace(/\.json$/, '.wav')));
    // generate.ps1 found SAPI's event start times 1.5x too large at 24 kHz; scale them to real time (the durations are already true).
    const scale = Number.isFinite(meta.positionScale) ? meta.positionScale : 1;
    const refined = refineSapiVisemes(meta.visemes, meta.phonemes, meta.lang);
    return { ...meta, visemesRaw: meta.visemes, visemes: refined.map((v) => [v[0] * scale, v[1], v[2], v[3]]), samples, sampleRate, classOf, policy };
  });
}

/** Score one predictor over a loaded set. Returns per-voice and per-language pooled results. */
export function scoreSet(set, predictor, { shiftMs = 0, stepMs = STEP_MS } = {}) {
  const groups = new Map(); // key -> { all: agreement, timings: [] }
  const bump = (key, ag, tm) => { const g = groups.get(key) ?? { ag: zeroAgreement(), tm: [] }; g.ag = addAgreement(g.ag, ag); g.tm.push(tm); groups.set(key, g); };
  for (const s of set) {
    const durationMs = (s.samples.length / s.sampleRate) * 1000;
    const truth = truthFrames(s.visemes, durationMs, stepMs, shiftMs, s.classOf);
    const frames = truth.cls.length;
    const predicted = toClasses(predictor(s.samples, s.sampleRate, { stepMs, frames, sentence: s }), frames);
    const ag = agreement(truth, predicted), tm = timing(truth.cls, predicted, stepMs);
    bump(`voice:${s.voice}`, ag, tm); bump(`lang:${s.lang}`, ag, tm); bump('all', ag, tm);
  }
  const out = {};
  for (const [key, g] of groups) out[key] = { ...g.ag, timing: poolTiming(g.tm) };
  return out;
}

/** Chance level per group: always say the truth's majority class. */
export function majoritySet(set, { shiftMs = 0, stepMs = STEP_MS } = {}) {
  const lists = new Map();
  const add = (k, t) => lists.set(k, [...(lists.get(k) ?? []), t]);
  for (const s of set) {
    const t = truthFrames(s.visemes, (s.samples.length / s.sampleRate) * 1000, stepMs, shiftMs, s.classOf);
    add(`voice:${s.voice}`, t); add(`lang:${s.lang}`, t); add('all', t);
  }
  return Object.fromEntries([...lists].map(([k, v]) => [k, majority(v)]));
}

const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : 'n/a');
const ms = (x) => (x === null ? 'n/a' : `${x > 0 ? '+' : ''}${Math.round(x)}`);

export function formatTable(name, res, maj) {
  const lines = [`## ${name}`, '', '| group | frames | 4-class all | vowel frames | open/closed | majority (all / vowel) | timing median ms (matched) |', '|---|---|---|---|---|---|---|'];
  for (const key of Object.keys(res).sort()) {
    const r = res[key], m = maj?.[key];
    lines.push(`| ${key} | ${r.all} | ${pct(r.allOk, r.all)} | ${pct(r.vowelOk, r.vowel)} (${r.vowel}) | ${pct(r.openClosedOk, r.all)} | ${m ? `${(100 * m.allShare).toFixed(1)}% ${m.allClass} / ${(100 * m.vowelShare).toFixed(1)}% ${m.vowelClass}` : '-'} | ${ms(r.timing.medianMs)} (${r.timing.matched}/${r.timing.truthChanges}) |`);
  }
  return lines.join('\n');
}

export function formatMatrix(title, matrix) {
  const lines = [`${title} (rows: truth, columns: predicted)`, '', `| truth \\ pred | ${CLASSES.join(' | ')} |`, `|---|${CLASSES.map(() => '---').join('|')}|`];
  for (const t of CLASSES) lines.push(`| ${t} | ${CLASSES.map((p) => matrix[t][p]).join(' | ')} |`);
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const dir = path.resolve(opt('dir', path.join(HERE, '..', '..', '..', '.local', 'lipsync-eval')));
  if (!fs.existsSync(dir)) { console.error(`no evaluation set in ${dir}; run generate.ps1 first`); process.exit(2); }
  const shiftMs = Number(opt('shift', 0));
  const set = loadSet(dir);
  const maj = majoritySet(set, { shiftMs });
  const results = {};
  const custom = opt('predictor', null);
  if (custom) results[`predictor ${path.basename(custom)}`] = scoreSet(set, (await import(pathToFileURL(path.resolve(custom)).href)).default, { shiftMs });
  else {
    const share = Number(opt('threshold', DEFAULT_OPEN_SHARE));
    results[`current mouth (loudness, あ shape; open above ${share} of FLAP_PEAK${args.includes('--no-ease') ? ', no easing' : ', eased'})`] =
      scoreSet(set, currentMouth({ openShare: share, ease: !args.includes('--no-ease') }), { shiftMs });
  }
  for (const [name, res] of Object.entries(results)) {
    console.log(formatTable(name, res, maj)); console.log();
    if (args.includes('--matrix')) for (const k of Object.keys(res).sort()) { console.log(formatMatrix(`${name} / ${k}`, res[k].matrix)); console.log(); }
  }
  const align = set.map((s) => alignmentCheck(s.visemes, s.samples, s.sampleRate));
  const lags = align.map((a) => a.bestLagMs).sort((a, b) => a - b);
  console.log(`alignment check (truth vs audio energy): best lag median ${lags[lags.length >> 1]} ms, agreement at lag 0 mean ${(100 * align.reduce((s, a) => s + a.agreementAtZero, 0) / align.length).toFixed(1)}%, at best lag ${(100 * align.reduce((s, a) => s + a.bestAgreement, 0) / align.length).toFixed(1)}%`);
  const jsonOut = opt('json', null);
  if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify({ results, majority: maj, alignment: align }, null, 1));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
