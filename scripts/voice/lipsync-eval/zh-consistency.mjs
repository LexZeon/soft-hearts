// I-286 general calibration: the Chinese labels come from one SAPI voice (Huihui) and cannot be cross-checked against a second source like
// the English ones. A different check is available: the same sentence is in every Chinese Fish voice, so the labels of voice A can be moved
// onto voice B too (huihui -> A -> B). Where that chained label disagrees with the direct one (huihui -> B), the alignment is not to be
// trusted on that frame, and it is set to "skip" (id 5). Frames kept need to agree with at least `need` of the chains.
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/zh-consistency.mjs --from <fishDir> --to <newDir> [--need 2] [--chains 3]
// The new directory is a full copy with only the Chinese json files rewritten; the original set stays as it was.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet } from './score.mjs';
import { transferSentence } from './dtw.mjs';
import { truthIdsAt } from './dtw-validate.mjs';

const SKIP = 5;

/** Keep ids[f] where at least `need` of the chain id lists agree with it, otherwise skip. Frames outside a chain (shorter list) count as disagreeing. */
export function keepAgreed(ids, chains, need) {
  return ids.map((id, f) => (id === SKIP || chains.filter((c) => c[f] === id).length >= need ? id : SKIP));
}

function eventsOf(ids, hop = 10) {
  const evs = []; let s = 0;
  for (let k = 1; k <= ids.length; k++) if (k === ids.length || ids[k] !== ids[s]) { evs.push([s * hop + 7.5, ids[s], (k - s) * hop, k < ids.length ? ids[k] : 0]); s = k; }
  return evs;
}

export function filterZh(fromDir, toDir, { need = 2, chains = 3, log = console.log } = {}) {
  fs.mkdirSync(toDir, { recursive: true });
  for (const f of fs.readdirSync(fromDir)) { const p = path.join(fromDir, f); if (fs.statSync(p).isFile()) fs.copyFileSync(p, path.join(toDir, f)); }
  const raw = (s) => JSON.parse(fs.readFileSync(path.join(fromDir, `${s.id}.json`), 'utf8')).visemes;
  const set = loadSet(fromDir, { policy: 'legacy' }).filter((s) => s.lang === 'zh' && s.kind === 'sentence');
  const byNo = new Map();
  for (const s of set) { const n = s.id.match(/(\d+)$/)[1]; (byNo.get(n) ?? byNo.set(n, []).get(n)).push(s); }
  let total = 0, skipped = 0;
  for (const [, group] of byNo) {
    for (const t of group) {
      const others = group.filter((o) => o !== t && !o.exam).slice(0, chains);
      if (others.length < need) continue;
      const lists = others.map((o) => transferSentence(o.samples, o.sampleRate, raw(o), t.samples, t.sampleRate, truthIdsAt).ids);
      const direct = truthIdsAt(raw(t), lists[0].length, 10, 7.5); // the same frame grid as the chains
      const kept = keepAgreed(direct, lists, need);
      const nSkip = kept.filter((x, i) => x === SKIP && direct[i] !== SKIP).length;
      total += direct.length; skipped += nSkip;
      const file = path.join(toDir, `${t.id}.json`);
      const meta = JSON.parse(fs.readFileSync(path.join(fromDir, `${t.id}.json`), 'utf8'));
      fs.writeFileSync(file, JSON.stringify({ ...meta, visemes: eventsOf(kept) }));
    }
  }
  log(`Chinese: ${skipped} of ${total} frames set to skip (${((100 * skipped) / Math.max(1, total)).toFixed(1)}%)`);
  return { total, skipped };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  if (!opt('from') || !opt('to')) { console.error('--from and --to are required'); process.exit(2); }
  filterZh(path.resolve(opt('from')), path.resolve(opt('to')), { need: Number(opt('need', 2)), chains: Number(opt('chains', 3)) });
}
