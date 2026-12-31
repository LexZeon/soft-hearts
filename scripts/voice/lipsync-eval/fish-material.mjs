// I-286 general calibration: what to ask Fish to say, and what the truth is.
//  - zh and en: the same sentences as the SAPI set (sentences.json); the truth comes from DTW against SAPI (build-fish-set.mjs).
//  - ja, es, ko (no SAPI voice): small constructed lists of single syllables whose vowels are known from the text
//    ("a, i, u, e, o", "ma, mi, mu, me, mo", "pa, pi, pu, pe, po"...). The truth comes from the construction: each spoken syllable is one
//    energy segment, its steady part has the vowel of the text, the gaps are silence (CLOSED).
// Pure functions only (no file reads except in planFish), so tests can import it.
import fs from 'node:fs';
import path from 'node:path';

/** vowel order and the mouth class of each vowel (the reader's a / i,e / u,o grouping). */
export const VOWEL_CLASS = Object.freeze({ a: 'OPEN', i: 'SPREAD', e: 'SPREAD', u: 'ROUND', o: 'ROUND' });
/** SAPI-style viseme id for a constructed vowel, so every set shares one format (2 aa, 6 iy, 4 eh, 7 uw, 8 ow; 0 silence). */
export const VOWEL_VISEME = Object.freeze({ a: 2, i: 6, e: 4, u: 7, o: 8 });

// Syllable grids: row name -> the five syllables in the order of the vowels in `order`.
const GRIDS = {
  ja: { order: 'aiueo', sep: '、', end: '。', rows: { '': 'あいうえお', k: 'かきくけこ', m: 'まみむめも', p: 'ぱぴぷぺぽ', b: 'ばびぶべぼ', s: 'さしすせそ', n: 'なにぬねの' } },
  es: { order: 'aeiou', sep: ', ', end: '.', rows: { '': 'a e i o u', m: 'ma me mi mo mu', p: 'pa pe pi po pu', b: 'ba be bi bo bu', l: 'la le li lo lu', t: 'ta te ti to tu' } },
  ko: { order: 'aiueo', sep: ', ', end: '.', rows: { '': '아 이 우 에 오', m: '마 미 무 메 모', p: '파 피 푸 페 포', b: '바 비 부 베 보', n: '나 니 누 네 노', k: '카 키 쿠 케 코' } },
};
export const CONSTRUCTED_LANGS = Object.keys(GRIDS);

/** Small seeded generator so the lists are the same on every run. */
function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

/** The constructed lines of one language: [{ tokens: [{ syl, vowel, row }], text }]. */
export function constructedLines(lang) {
  const g = GRIDS[lang]; if (!g) return [];
  const rows = Object.entries(g.rows).map(([row, s]) => ({ row, syl: (s.includes(' ') ? s.split(' ') : [...s]) }));
  const rand = rng(lang.charCodeAt(0) * 131 + lang.charCodeAt(1));
  const tok = (r, v) => ({ syl: r.syl[v], vowel: g.order[v], row: r.row });
  const lines = [];
  for (const r of rows) {
    lines.push([0, 1, 2, 3, 4].map((v) => tok(r, v)));
    const perm = [0, 1, 2, 3, 4].sort(() => rand() - 0.5);
    lines.push(perm.map((v) => tok(r, v)));
  }
  // mixed lines: syllables from different rows; two with bilabial rows
  const bil = rows.filter((r) => r.row === 'm' || r.row === 'p' || r.row === 'b');
  for (let k = 0; k < 4; k++) {
    const pool = k < 2 ? bil : rows;
    lines.push(Array.from({ length: 5 }, () => tok(pool[Math.floor(rand() * pool.length)], Math.floor(rand() * 5))));
  }
  return lines.map((tokens) => ({ tokens, text: tokens.map((t) => t.syl).join(g.sep) + g.end }));
}

/** Frame energy (dB) of 10 ms steps, for segmentation. */
export function stepDb(samples, sampleRate, stepMs = 10) {
  const size = Math.max(1, Math.round((sampleRate * stepMs) / 1000)), out = [];
  for (let s = 0; s + size <= samples.length; s += size) {
    let e = 0; for (let i = s; i < s + size; i++) e += samples[i] * samples[i];
    out.push(10 * Math.log10(e / size + 1e-12));
  }
  return out;
}

/**
 * Cut the audio of one constructed line into energy segments: runs of steps within `floorDb` of the loudest step, with gaps shorter than
 * `joinMs` closed and runs shorter than `minMs` dropped. Returns [{ from, to }] in step indices (to exclusive).
 */
export function energySegments(db, { floorDb = 30, joinMs = 40, minMs = 60, stepMs = 10 } = {}) {
  const peak = Math.max(...db), on = db.map((x) => x > peak - floorDb);
  let runs = []; let s = -1;
  for (let i = 0; i <= on.length; i++) { if (i < on.length && on[i]) { if (s < 0) s = i; } else if (s >= 0) { runs.push({ from: s, to: i }); s = -1; } }
  const merged = [];
  for (const r of runs) { const last = merged[merged.length - 1]; if (last && (r.from - last.to) * stepMs < joinMs) last.to = r.to; else merged.push({ ...r }); }
  return merged.filter((r) => (r.to - r.from) * stepMs >= minMs);
}

/**
 * Truth for a constructed line, or null when the audio does not split into exactly as many segments as there are syllables.
 * Steps inside a segment that are within `steadyDb` of that segment's own peak carry the syllable's vowel (viseme id of the vowel);
 * the rest of the segment (consonant onset, fade) is left to the neighbours (no event: it is simply not listed, so it takes the
 * vowel that came before) -- so instead we emit an explicit "skip" viseme 5 (er, a skipped class) for it. Gaps and the ends are
 * silence (viseme 0). Events are [startMs, id, durMs, nextId] at true time.
 */
export function constructedTruth(db, tokens, { steadyDb = 10, edgeSteps = 4, stepMs = 10, ...segOpt } = {}) {
  const segs = energySegments(db, segOpt);
  if (segs.length !== tokens.length) return { ok: false, segments: segs.length, expected: tokens.length };
  // Gaps are silence (a pause holding a steady noise floor still has the mouth shut); the edgeSteps next to a segment are not trusted
  // (fades, release bursts), so where exactly the segmentation line was drawn does not decide the open/closed score.
  const ids = new Array(db.length).fill(0);
  for (const seg of segs) for (let i = Math.max(0, seg.from - edgeSteps); i < Math.min(db.length, seg.to + edgeSteps); i++) ids[i] = 5;
  segs.forEach((seg, k) => {
    let peak = -Infinity; for (let i = seg.from; i < seg.to; i++) peak = Math.max(peak, db[i]);
    for (let i = seg.from; i < seg.to; i++) ids[i] = db[i] >= peak - steadyDb ? VOWEL_VISEME[tokens[k].vowel] : 5;
  });
  const events = []; let last = -1;
  for (let i = 0; i < ids.length; i++) if (ids[i] !== last) { events.push([i * stepMs, ids[i], stepMs, 0]); last = ids[i]; }
  return { ok: true, events, segments: segs.length, expected: tokens.length };
}

/**
 * Plan the Fish lines. voices: fish-voices.json `fit` entries (+ optional exam entries { key, id, lang: 'zh' }).
 * Returns { lines: [{ id, text, voice }], meta: Map(id -> { id, voiceKey, lang, kind, text, tokens? }) }.
 */
export function planFish(voices, sentences, { perVoice = Infinity } = {}) {
  const lines = [], meta = new Map();
  for (const v of voices) {
    const items = v.kind === 'constructed' || CONSTRUCTED_LANGS.includes(v.lang)
      ? constructedLines(v.lang).map((c) => ({ text: c.text, tokens: c.tokens, kind: 'constructed' }))
      : (sentences[v.lang] ?? []).map((s) => ({ text: s.text, kind: 'sentence' }));
    items.slice(0, perVoice).forEach((it, i) => {
      const id = `${v.key}-${v.lang}-${String(i + 1).padStart(2, '0')}`;
      lines.push({ id, text: it.text, voice: v.id ?? '' });
      meta.set(id, { id, voiceKey: v.key, lang: v.lang, kind: it.kind, text: it.text, tokens: it.tokens });
    });
  }
  return { lines, meta };
}

export function writePlan(plan, workDir, name) {
  fs.mkdirSync(path.join(workDir, 'meta'), { recursive: true }); fs.mkdirSync(path.join(workDir, 'work'), { recursive: true });
  for (const [id, m] of plan.meta) fs.writeFileSync(path.join(workDir, 'meta', `${id}.meta.json`), JSON.stringify(m));
  const file = path.join(workDir, 'work', `${name}.lines.json`);
  fs.writeFileSync(file, JSON.stringify(plan.lines));
  return { file, bytes: plan.lines.reduce((s, l) => s + Buffer.byteLength(l.text), 0) };
}
