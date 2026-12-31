// I-286 general calibration: can DTW carry SAPI's viseme labels from one recording to another? Both SAPI English voices (David, Zira) have
// the true labels for the same 20 sentences, so move David's labels onto Zira's audio (and the other way round) and compare with Zira's own.
//   node scripts/voice/lipsync-eval/dtw-validate.mjs [--dir .local/lipsync-eval] [--policy legacy|strict] [--json out.json]
// Reported: frame agreement of the 4 classes (non-skip frames of the real truth), of vowel frames, and for the p/b/m closures (viseme 21)
// how many real closure frames the transferred label also calls closed (recall) and how many of the transferred closure frames are real (precision);
// next to a "no warping" baseline (the same labels stretched in proportion to the length) so the value of the warping is visible.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadSet } from './score.mjs';
import { truthFrames } from './score-core.mjs';
import { transferSentence, transferLabels, idsToEventsAt } from './dtw.mjs';
import { makeWarp, warpAudio, warpEvents } from './time-warp.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const truthIdsAt = (visemes, n, hopMs, centreMs) => truthFrames(visemes, n * hopMs, hopMs, -(centreMs - hopMs / 2)).ids;

/** Frame agreement of transferred events against the target's real events (20 ms frames, the scorer's own frames). */
export function compareTransfer(tgt, events, classOf) {
  const durationMs = (tgt.samples.length / tgt.sampleRate) * 1000;
  const real = truthFrames(tgt.visemes, durationMs, 20, 0, classOf), got = truthFrames(events, durationMs, 20, 0, classOf);
  const r = { all: 0, ok: 0, vowel: 0, vowelOk: 0, closure: 0, closureHit: 0, gotClosure: 0, gotClosureReal: 0, silence: 0, silenceOk: 0 };
  for (let f = 0; f < real.cls.length; f++) {
    const t = real.cls[f]; if (t === null) continue;
    r.all++; if (got.cls[f] === t) r.ok++;
    if (real.vowel[f]) { r.vowel++; if (got.cls[f] === t) r.vowelOk++; }
    if (real.ids[f] === 21) { r.closure++; if (got.cls[f] === 'CLOSED') r.closureHit++; }
    if (got.ids[f] === 21) { r.gotClosure++; if (real.ids[f] === 21) r.gotClosureReal++; }
    if (real.ids[f] === 0) { r.silence++; if (got.ids[f] === 0) r.silenceOk++; }
  }
  return r;
}
const add = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + b[k]]));
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : 'n/a');

export function validate(set, classOf, opt = {}) {
  const byId = new Map(set.map((s) => [s.id, s]));
  const pairs = [['david', 'zira'], ['zira', 'david']];
  const rows = [];
  for (const [from, to] of pairs) {
    let dtwSum = null, flatSum = null, costs = [], stretches = [];
    for (let n = 1; n <= 20; n++) {
      const id = String(n).padStart(2, '0'), src = byId.get(`${from}-${id}`), tgt = byId.get(`${to}-${id}`);
      if (!src || !tgt) continue;
      const res = transferSentence(src.samples, src.sampleRate, src.visemes, tgt.samples, tgt.sampleRate, truthIdsAt, opt);
      const cmp = compareTransfer(tgt, res.events, classOf);
      dtwSum = dtwSum ? add(dtwSum, cmp) : cmp; costs.push(res.cost); stretches.push(res.stretch);
      // baseline: the same labels, stretched in proportion to the length (a straight diagonal path)
      const nSrc = Math.floor(src.samples.length / ((src.sampleRate * 10) / 1000)), nTgt = res.frames;
      const diag = Array.from({ length: nTgt }, (_, j) => [Math.min(nSrc - 1, Math.round((j * nSrc) / nTgt)), j]);
      const flatIds = transferLabels(truthIdsAt(src.visemes, nSrc, 10, 12.5), diag, nTgt).ids;
      const flat = compareTransfer(tgt, idsToEventsAt(flatIds, 10, 12.5), classOf);
      flatSum = flatSum ? add(flatSum, flat) : flat;
    }
    rows.push({ from, to, dtw: dtwSum, flat: flatSum, meanCost: costs.reduce((a, b) => a + b, 0) / costs.length, maxStretch: Math.max(...stretches) });
  }
  return rows;
}

/**
 * The same transfer where the target is also pulled through a known uneven time warp (segments at 0.6x..1.6x speed), so the two
 * readings differ in pacing the way a Fish voice and SAPI do. The target's true labels are warped with the audio.
 */
export function validateWarped(set, classOf, opt = {}) {
  const byId = new Map(set.map((s) => [s.id, s]));
  const rows = [];
  for (const [from, to] of [['david', 'zira'], ['zira', 'david']]) {
    let sum = null, flat = null;
    for (let n = 1; n <= 20; n++) {
      const id = String(n).padStart(2, '0'), src = byId.get(`${from}-${id}`), tgt0 = byId.get(`${to}-${id}`);
      if (!src || !tgt0) continue;
      const knots = makeWarp((tgt0.samples.length / tgt0.sampleRate) * 1000, 1000 + n, opt.warp);
      const tgt = { samples: warpAudio(tgt0.samples, tgt0.sampleRate, knots), sampleRate: tgt0.sampleRate, visemes: warpEvents(tgt0.visemes, knots) };
      const res = transferSentence(src.samples, src.sampleRate, src.visemes, tgt.samples, tgt.sampleRate, truthIdsAt, opt);
      const cmp = compareTransfer(tgt, res.events, classOf); sum = sum ? add(sum, cmp) : cmp;
      const nSrc = Math.floor(src.samples.length / ((src.sampleRate * 10) / 1000)), nTgt = res.frames;
      const diag = Array.from({ length: nTgt }, (_, j) => [Math.min(nSrc - 1, Math.round((j * nSrc) / nTgt)), j]);
      const fl = compareTransfer(tgt, idsToEventsAt(transferLabels(truthIdsAt(src.visemes, nSrc, 10, 12.5), diag, nTgt).ids, 10, 12.5), classOf);
      flat = flat ? add(flat, fl) : fl;
    }
    rows.push({ from, to, dtw: sum, flat });
  }
  return rows;
}

export function formatValidation(rows) {
  const lines = ['| transfer | method | 4-class | vowel frames | p/b/m closure recall | closure precision | silence kept |', '|---|---|---|---|---|---|---|'];
  for (const r of rows) for (const [name, x] of [['DTW', r.dtw], ['no warping', r.flat]])
    lines.push(`| ${r.from} -> ${r.to} | ${name} | ${pct(x.ok, x.all)} | ${pct(x.vowelOk, x.vowel)} | ${pct(x.closureHit, x.closure)} (${x.closure}) | ${pct(x.gotClosureReal, x.gotClosure)} | ${pct(x.silenceOk, x.silence)} |`);
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const dir = path.resolve(opt('dir', path.join(HERE, '..', '..', '..', '.local', 'lipsync-eval')));
  const set = loadSet(dir, { policy: opt('policy', 'legacy') });
  const { classOf } = set[0];
  const rows = validate(set.filter((s) => s.lang === 'en'), classOf);
  console.log(formatValidation(rows));
  console.log();
  console.log('With an uneven known time warp on the target (0.6x-1.6x speed per 450 ms):');
  console.log(formatValidation(validateWarped(set.filter((s) => s.lang === 'en'), classOf)));
  console.log();
  for (const r of rows) console.log(`${r.from} -> ${r.to}: mean path cost ${r.meanCost.toFixed(3)}, largest local stretch ${r.maxStretch.toFixed(2)}`);
  if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify(rows));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
