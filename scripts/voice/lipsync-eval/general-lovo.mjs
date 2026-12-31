// I-286 general calibration: the headline test. Leave ONE VOICE OUT: refit the priors and the classifier on every other voice, score the voice
// the fit never heard. Also: the current weights on every voice (baseline), a fit on sentences 1-14 of all voices scored on 15-20 (held), and
// the final fit on all voices scored on the exam voices (the user's own character voices, never in a fit).
//   node node_modules/tsx/dist/cli.mjs scripts/voice/lipsync-eval/general-lovo.mjs --mode lovo|baseline|held|exam [--policy strict|legacy]
//        [--knobs '{...}'] [--ridge 0.1] [--json out.json] [--only voiceA,voiceB]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAll, evalVoices, evalList, meanWorst, rates, fmt, voiceName, knobPredictor } from './general-eval.mjs';
import { fitGeneral, applyFit } from './general-fit.mjs';
import { closureRows, fitLogistic } from './closure-fit.mjs';
import { formantPredictor } from './formant.mjs';
import { sentenceNo, TRAIN_MAX } from './split.mjs';
import { addAgreement, zeroAgreement } from './score-core.mjs';
import { formatMatrix } from './score.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LANGS = ['zh', 'en', 'ja', 'es', 'ko'];

export function table(title, voices) {
  const lines = [`## ${title}`, '', '| voice | lang | vowel frames | open/closed | p/b/m closed | f/v closed | vowel frames wrongly closed |', '|---|---|---|---|---|---|---|'];
  for (const [v, st] of [...voices].sort((a, b) => a[1].lang.localeCompare(b[1].lang) || a[0].localeCompare(b[0]))) {
    const r = rates(st);
    lines.push(`| ${v} | ${st.lang} | ${fmt(r.vowel)} | ${fmt(r.openClosed)} | ${fmt(r.pbm)} (${r.nPbm}) | ${fmt(r.fv)} | ${fmt(r.falseClosed)} |`);
  }
  const row = (name, mw) => `| ${name} | | ${fmt(mw.vowel.mean)} / ${fmt(mw.vowel.worst)} (${mw.vowel.worstVoice}) | ${fmt(mw.oc.mean)} / ${fmt(mw.oc.worst)} | ${fmt(mw.pbm.mean)} | | ${fmt(mw.fc.mean)} |`;
  const mwOf = (lang) => ({ vowel: meanWorst(voices, 'vowel', { lang }), oc: meanWorst(voices, 'openClosed', { lang }), pbm: meanWorst(voices, 'pbm', { lang }), fc: meanWorst(voices, 'falseClosed', { lang }) });
  lines.push(row('**mean / worst, all voices**', mwOf()));
  for (const l of LANGS) if ([...voices.values()].some((s) => s.lang === l)) lines.push(row(`mean / worst, ${l}`, mwOf(l)));
  return lines.join('\n');
}

export function summary(voices) {
  const out = { all: {}, byLang: {} };
  const of = (lang) => ({ vowelMean: meanWorst(voices, 'vowel', { lang }).mean, vowelWorst: meanWorst(voices, 'vowel', { lang }).worst, vowelWorstVoice: meanWorst(voices, 'vowel', { lang }).worstVoice, ocMean: meanWorst(voices, 'openClosed', { lang }).mean, pbmMean: meanWorst(voices, 'pbm', { lang }).mean, falseClosedMean: meanWorst(voices, 'falseClosed', { lang }).mean, n: meanWorst(voices, 'vowel', { lang }).n });
  out.all = of(); for (const l of LANGS) out.byLang[l] = of(l);
  return out;
}

/**
 * train(sentences) -> knobs: the priors and the vowel classifier fitted on those sentences and, with `closure` ({ p0, span }), the lip-closure
 * model fitted on the same sentences (its inputs are computed once for the whole fit set). Used by every mode below.
 */
export function makeTrainer(fitSet, base, fitOpts, closure) {
  const rows = closure ? closureRows(fitSet, base) : null;
  return (train) => {
    const f = fitGeneral(train, { ...fitOpts, knobs: base });
    let knobs = applyFit(base, f);
    if (closure) { const ids = new Set(train.map((s) => s.id)); knobs = { ...knobs, ...fitLogistic(rows.filter((r) => ids.has(r.sid))), closureP0: closure.p0, closureSpan: closure.span }; }
    return { knobs, fit: f };
  };
}

/** Leave-one-voice-out over the fit voices (SAPI + Fish fit voices). Returns Map voice -> stats. */
export function lovo(all, trainer, only) {
  const fitSet = all.filter((s) => s.group !== 'exam'), voices = [...new Set(fitSet.map(voiceName))].filter((v) => !only || only.includes(v));
  const out = new Map();
  for (const v of voices) {
    const mine = fitSet.filter((s) => voiceName(s) === v);
    const { knobs } = trainer(fitSet.filter((s) => voiceName(s) !== v));
    const st = evalList(mine, formantPredictor(knobs)); st.lang = mine[0].lang; out.set(v, st);
    console.error(`  ${v}: vowel ${fmt(rates(st).vowel)}`);
  }
  return out;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
  const policy = opt('policy', 'strict'), mode = opt('mode', 'lovo');
  const all = loadAll({ sapiDir: path.resolve(HERE, '..', '..', '..', '.local', 'lipsync-eval'), fishDir: path.resolve(opt('fishDir', path.join(HERE, '..', '..', '..', '.local', 'lipsync-eval-fish'))), policy });
  const oldKnobsPath = opt('oldKnobs', null);
  if (args.includes('--old') && !oldKnobsPath) console.error('note: --old turns scaleNorm/level/closure off but keeps the CURRENT featureMean/featureStd/classifier; for the old fitted weights pass --oldKnobs .local/lipsync-eval-fish/work/old-knobs.json (only the fixed-weight modes baseline/heldold/examold can use them; lovo refits them per fold)');
  const oldWeights = oldKnobsPath ? JSON.parse(fs.readFileSync(oldKnobsPath, 'utf8')) : {};
  const knobArg = opt('knobs', '{}'), base = { ...(args.includes('--old') ? { ...oldWeights, scaleNorm: 0, levelClosedDb: 0, levelOpenDb: 16, closureSpan: 0 } : {}), ...JSON.parse(knobArg.startsWith('@') ? fs.readFileSync(knobArg.slice(1), 'utf8') : knobArg) }, fitOpts = { ridge: Number(opt('ridge', 0.1)), priorPower: Number(opt('priorPower', 1)) };
  const closure = opt('closure') ? { p0: Number(opt('closure').split(',')[0]), span: Number(opt('closure').split(',')[1]) } : null;
  const only = opt('only') ? opt('only').split(',') : null;
  const fitSet = all.filter((s) => s.group !== 'exam'), exam = all.filter((s) => s.group === 'exam');
  const trainer = makeTrainer(all.filter((s) => s.group !== 'exam'), base, fitOpts, closure);
  let voices, title;
  if (mode === 'baseline') { title = `current weights, every voice (policy ${policy}; the SAPI voices were in their fit)`; voices = evalVoices(fitSet, knobPredictor(base)); }
  else if (mode === 'heldold') { title = `current weights, sentences 15-20 of every voice (policy ${policy})`; voices = evalVoices(fitSet.filter((s) => sentenceNo(s) > TRAIN_MAX), knobPredictor(base)); }
  else if (mode === 'examold') { title = `current weights, exam voices (policy ${policy})`; voices = evalVoices(exam, knobPredictor(base)); }
  else if (mode === 'lovo') { title = `leave one voice out (policy ${policy})`; voices = lovo(all, trainer, only); }
  else if (mode === 'held') {
    title = `fit on sentences 1-${TRAIN_MAX} of all voices, scored on 15-20 (policy ${policy})`;
    const { knobs } = trainer(fitSet.filter((s) => sentenceNo(s) <= TRAIN_MAX));
    voices = evalVoices(fitSet.filter((s) => sentenceNo(s) > TRAIN_MAX), knobPredictor(knobs));
  } else if (mode === 'exam') {
    title = `final fit on all voices (policy ${policy}), scored on the exam voices`;
    const { knobs, fit } = trainer(fitSet);
    voices = evalVoices(exam, knobPredictor(knobs));
    if (args.includes('--print-fit')) console.log(JSON.stringify({ ...knobs, voices: fit.voices }));
  } else throw new Error(`unknown mode ${mode}`);
  console.log(table(title, voices));
  if (args.includes('--matrix')) for (const lang of ['zh', 'en', 'ja', 'es', 'ko']) { const vs = [...voices.values()].filter((v) => v.lang === lang); if (vs.length) console.log('\n' + formatMatrix(lang + ' pooled over voices', vs.reduce((a, v) => addAgreement(a, v.ag), zeroAgreement()).matrix)); }
  if (opt('json')) fs.writeFileSync(opt('json'), JSON.stringify({ mode, policy, summary: summary(voices), voices: Object.fromEntries([...voices].map(([k, v]) => [k, { lang: v.lang, ...rates(v) }])) }));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
