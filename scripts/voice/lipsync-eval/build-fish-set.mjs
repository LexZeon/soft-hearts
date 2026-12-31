// I-286 general calibration: turn the Fish wav files in <fishDir> into scorer sentences (<id>.json next to <id>.wav, the same format the
// SAPI set uses), with the truth made one of two ways:
//   sentences (zh, en): SAPI's viseme timeline of the same sentence moved onto the Fish audio by DTW (dtw.mjs). English sentences are moved from
//     both SAPI voices (David and Zira) and only frames where both transfers give the same viseme keep a label (the rest are "skip", id 5);
//     Chinese has one SAPI voice. Where the Fish audio is silent the label is silence, where it is loud but the label says silence it is skipped.
//     A sentence whose alignment cost is far above the others (the voice said something else, or ran on) is dropped.
//   constructed lines (ja, es, ko): the vowels are known from the text; energy segments give the places (fish-material.mjs).
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/build-fish-set.mjs --fish <fishDir> [--sapi .local/lipsync-eval]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet, readWav } from './score.mjs';
import { transferSentence } from './dtw.mjs';
import { truthIdsAt } from './dtw-validate.mjs';
import { stepDb, constructedTruth } from './fish-material.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SKIP = 5;
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Per-hop-frame loudness gate: ids where the audio is silent (relative to the sentence's loudest) become 0, loud frames labelled 0 are skipped. */
export function gateSilence(ids, samples, sampleRate, { hopMs = 10, winMs = 25, floorDb = 40 } = {}) {
  const hop = Math.round((sampleRate * hopMs) / 1000), win = Math.round((sampleRate * winMs) / 1000), db = [];
  for (let f = 0; f < ids.length; f++) { let e = 0; for (let n = 0; n < win; n++) { const x = samples[f * hop + n] ?? 0; e += x * x; } db.push(10 * Math.log10(e / win + 1e-12)); }
  const peak = Math.max(...db);
  return ids.map((id, f) => (db[f] < peak - floorDb ? 0 : id === 0 ? SKIP : id));
}

/** Keep a label only where every transfer gives the same viseme. */
export function consensus(idLists) {
  return idLists[0].map((id, f) => (idLists.every((l) => l[f] === id) ? id : SKIP));
}

export function buildFishSet(fishDir, sapiDir, { dropMad = 3, log = console.log } = {}) {
  const sapi = new Map(loadSet(sapiDir).map((s) => [s.id, s]));
  const metas = fs.readdirSync(path.join(fishDir, 'meta')).filter((f) => f.endsWith('.meta.json')).map((f) => JSON.parse(fs.readFileSync(path.join(fishDir, 'meta', f), 'utf8')));
  const made = [];
  for (const m of metas) {
    const wav = path.join(fishDir, `${m.id}.wav`);
    if (!fs.existsSync(wav)) continue;
    const { samples, sampleRate } = readWav(wav);
    const base = { id: m.id, voice: m.voiceKey, lang: m.lang, text: m.text, kind: m.kind, sampleRate, positionScale: 1, phonemes: [], exam: /^exam-/.test(m.voiceKey) };
    if (m.kind === 'constructed') {
      const t = constructedTruth(stepDb(samples, sampleRate), m.tokens);
      made.push({ ...base, ok: t.ok, visemes: t.events ?? [], note: t.ok ? '' : `${t.segments} segments for ${t.expected} syllables` });
      continue;
    }
    const n = m.id.match(/(\d+)$/)[1];
    const sources = (m.lang === 'en' ? ['david', 'zira'] : ['huihui']).map((v) => sapi.get(`${v}-${n}`)).filter(Boolean);
    if (!sources.length) { made.push({ ...base, ok: false, visemes: [], note: 'no SAPI source' }); continue; }
    const res = sources.map((s) => transferSentence(s.samples, s.sampleRate, s.visemes, samples, sampleRate, truthIdsAt));
    let ids = res.length > 1 ? consensus(res.map((r) => r.ids)) : res[0].ids;
    ids = gateSilence(ids, samples, sampleRate);
    const hop = 10, evs = []; let s = 0;
    for (let k = 1; k <= ids.length; k++) if (k === ids.length || ids[k] !== ids[s]) { evs.push([s * hop + 7.5, ids[s], (k - s) * hop, k < ids.length ? ids[k] : 0]); s = k; }
    made.push({ ...base, ok: true, visemes: evs, cost: Math.max(...res.map((r) => r.cost)), stretch: Math.max(...res.map((r) => r.stretch)) });
  }
  // drop sentences whose alignment is far worse than their language's median
  for (const lang of ['en', 'zh']) {
    const rows = made.filter((x) => x.kind === 'sentence' && x.lang === lang && x.ok);
    if (rows.length < 5) continue;
    const med = median(rows.map((x) => x.cost)), mad = median(rows.map((x) => Math.abs(x.cost - med))) || 0.1;
    for (const x of rows) if (x.cost > med + dropMad * 1.4826 * mad) { x.ok = false; x.note = `alignment cost ${x.cost.toFixed(2)} (median ${med.toFixed(2)})`; }
  }
  let kept = 0;
  for (const x of made) {
    const file = path.join(fishDir, `${x.id}.json`);
    if (x.ok) { fs.writeFileSync(file, JSON.stringify(x)); kept++; } else { if (fs.existsSync(file)) fs.unlinkSync(file); log(`dropped ${x.id}: ${x.note}`); }
  }
  log(`${kept} of ${made.length} sentences kept`);
  return made;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const fish = opt('fish'); if (!fish) { console.error('--fish is required'); process.exit(2); }
  const made = buildFishSet(path.resolve(fish), path.resolve(opt('sapi', path.join(HERE, '..', '..', '..', '.local', 'lipsync-eval'))));
  const by = {};
  for (const x of made) { const k = `${x.voice}`; by[k] ??= { total: 0, kept: 0 }; by[k].total++; if (x.ok) by[k].kept++; }
  console.log(Object.entries(by).map(([k, v]) => `${k}: ${v.kept}/${v.total}`).join('\n'));
}
