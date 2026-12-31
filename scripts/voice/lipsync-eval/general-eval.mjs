// I-286 general calibration: score the vowel reader over MANY voices, per voice, with the numbers that matter for "any voice, any language":
// vowel frames, open/closed, and the consonant closures on their own (p/b/m and f/v frames called closed; vowel frames wrongly called closed).
// Pure given the loaded sentences; the CLI drivers are general-lovo.mjs (leave one voice out) and general-report.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSet } from './score.mjs';
import { truthFrames, toClasses, agreement, zeroAgreement, addAgreement } from './score-core.mjs';
import { formantPredictor } from './formant.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** SAPI set + Fish set (fit voices and the exam voices) under one policy; each sentence gets group 'sapi' | 'fish' | 'exam'. */
export function loadAll({ sapiDir, fishDir, policy = 'strict' } = {}) {
  const sapi = loadSet(sapiDir ?? path.join(HERE, '..', '..', '..', '.local', 'lipsync-eval'), { policy }).map((s) => ({ ...s, group: 'sapi' }));
  const fish = fs.existsSync(fishDir ?? '') ? loadSet(fishDir, { policy }).map((s) => ({ ...s, group: s.exam ? 'exam' : 'fish' })) : [];
  return [...sapi, ...fish];
}

const SAPI_SHORT = { 'Microsoft Huihui Desktop': 'sapi-huihui', 'Microsoft Zira Desktop': 'sapi-zira', 'Microsoft David Desktop': 'sapi-david' };
export const voiceName = (s) => SAPI_SHORT[s.voice] ?? s.voice;

const zeroStats = () => ({ ag: zeroAgreement(), pbm: 0, pbmHit: 0, fv: 0, fvHit: 0, silence: 0, silenceHit: 0, vowelFrames: 0, vowelFalseClosed: 0, switches: 0, seconds: 0 });

/** Score a list of sentences with a predictor; returns pooled stats (see zeroStats). */
export function evalList(list, predictor) {
  const st = zeroStats();
  for (const s of list) {
    const durationMs = (s.samples.length / s.sampleRate) * 1000;
    const truth = truthFrames(s.visemes, durationMs, 20, 0, s.classOf), frames = truth.cls.length;
    const pred = toClasses(predictor(s.samples, s.sampleRate, { stepMs: 20, frames, sentence: s }), frames);
    st.ag = addAgreement(st.ag, agreement(truth, pred));
    for (let f = 0; f < frames; f++) {
      if (truth.cls[f] === null) continue;
      const closedHit = pred[f] === 'CLOSED';
      if (truth.ids[f] === 21) { st.pbm++; if (closedHit) st.pbmHit++; }
      else if (truth.ids[f] === 18) { st.fv++; if (closedHit) st.fvHit++; }
      else if (truth.ids[f] === 0) { st.silence++; if (closedHit) st.silenceHit++; }
      if (truth.vowel[f]) { st.vowelFrames++; if (closedHit) st.vowelFalseClosed++; }
    }
    st.seconds += durationMs / 1000;
  }
  return st;
}

export const addStats = (a, b) => ({ ag: addAgreement(a.ag, b.ag), ...Object.fromEntries(Object.keys(a).filter((k) => k !== 'ag' && k !== 'lang').map((k) => [k, a[k] + b[k]])) });

const pct = (a, b) => (b ? (100 * a) / b : NaN);
/** The numbers of one stats object as percentages. */
export function rates(st) {
  return {
    vowel: pct(st.ag.vowelOk, st.ag.vowel), openClosed: pct(st.ag.openClosedOk, st.ag.all), all4: pct(st.ag.allOk, st.ag.all),
    pbm: pct(st.pbmHit, st.pbm), fv: pct(st.fvHit, st.fv), silence: pct(st.silenceHit, st.silence), falseClosed: pct(st.vowelFalseClosed, st.vowelFrames),
    nVowel: st.ag.vowel, nPbm: st.pbm,
  };
}

/** Per-voice results for a list, each voice scored with predictorFor(voiceName). */
export function evalVoices(list, predictorFor) {
  const out = new Map();
  for (const v of new Set(list.map(voiceName))) {
    const mine = list.filter((s) => voiceName(s) === v), st = evalList(mine, predictorFor(v));
    st.lang = mine[0].lang; out.set(v, st); // the language rides along for the per-language averages
  }
  return out;
}

/** Mean and worst over voices (every voice counts once). `key`: a field of rates(). `voices`: Map name -> stats. */
export function meanWorst(voices, key, { lang } = {}) {
  const rows = [...voices].filter(([, st]) => (!lang || st.lang === lang) && (st.ag.vowel > 0 || key !== 'vowel')).map(([v, st]) => ({ v, x: rates(st)[key] })).filter((r) => Number.isFinite(r.x));
  if (!rows.length) return { mean: NaN, worst: NaN, worstVoice: '-', n: 0 };
  const worst = rows.reduce((a, b) => (b.x < a.x ? b : a));
  return { mean: rows.reduce((s, r) => s + r.x, 0) / rows.length, worst: worst.x, worstVoice: worst.v, n: rows.length };
}

export const fmt = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');

/** One predictor per voice with these knobs (a fresh reader per sentence, no adaptation carried between sentences). */
export const knobPredictor = (knobs) => () => formantPredictor(knobs);
