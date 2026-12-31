// I-299: renders the melody audition page: for each of the four instruments, her voice as it is now, the new melodic style, the melodic style with a light
// harmony, and the per-character style; three neutral lines in two moods; a section that shows the class idea (three bundled characters, one line, one
// instrument); and a three-sentence reply. Every sound is a WAV made by the real synth code, with a piano-roll picture and its numbers.
//
//   node node_modules/tsx/dist/cli.mjs scripts/dev/i299-audition.ts [outFolder]     (default: .local/i299-melody under the current folder)
//   add --json to print the numbers only (nothing is written)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { INSTRUMENT_MELODY_KNOBS, type MelodyClassId } from '../../shared/behaviors/instrument-melody/knobs';
import { melodyClassOfCard } from '../../shared/voice/instrument-melody-class';
import { CELLO_STYLE } from '../../src/voice/instrument/cello';
import { composeMelody } from '../../src/voice/instrument/melody/engine';
import { brightnessOf } from '../../src/voice/instrument/melody/play';
import { MODES } from '../../src/voice/instrument/melody/scale';
import type { InstrumentPlayStyle, MelodyContext } from '../../src/voice/instrument/melody/types';
import { measureLoudness } from '../../src/voice/instrument/loudness';
import { moodShape } from '../../src/voice/instrument/mood';
import { INSTRUMENT_DEFAULTS, synthesizeInstrumentVoice } from '../../src/voice/instrument/synthesize';
import type { Instrument, InstrumentSpeech } from '../../src/voice/instrument/types';
import { edgeStepRatio } from '../../tests/helpers/cello-measure';
import { wav } from './audio-files';
import { pianoRoll, type RollNote } from './i299-roll';

const DEFAULT_OUT = '.local/i299-melody'; // relative to the folder it runs from (the repo root)
const OUT = path.resolve(process.argv.find((a, i) => i >= 2 && !a.startsWith('--')) ?? DEFAULT_OUT);
const JSON_ONLY = process.argv.includes('--json');
const INSTRUMENTS_ORDER: readonly Instrument[] = ['cello', 'ocarina', 'hum', 'square'];
const NAME: Record<Instrument, string> = { square: '方波（8bit）', hum: '哼哼', ocarina: '陶笛', cello: '大提琴' };
const LINES = [
  { id: 'zh', label: '中文陈述', text: '今天的云很软，我在窗边看了好一会儿。' },
  { id: 'en', label: 'English', text: 'I found a quiet corner by the window, and the light was lovely.' },
  { id: 'q', label: '中文问句', text: '你今天过得怎么样？要不要一起坐一会儿？' },
];
const MOODS = [{ id: 'calm', label: '平静', tone: null }, { id: 'happy', label: '开心', tone: { rate: 0.6, pitch: 0.6 } }] as const;
type Tone = { rate: number; pitch: number } | null;
const VERSIONS: readonly { id: string; label: string; note: string; style: InstrumentPlayStyle; harmony?: boolean }[] = [
  { id: 'now', label: '现在', note: '现在的声音：一个字一个音，五声音阶上随机走', style: 'speech' },
  { id: 'melody', label: '新·旋律', note: '按乐句写的旋律：音都在音阶上，往上走到高点再落下，句尾按标点收，长短有别，有一点空间感', style: 'melody' },
  { id: 'harmony', label: '新·旋律+和声', note: '同上，长音底下多一层很轻的三度和声', style: 'melody', harmony: true },
  { id: 'letters', label: '逐字', note: '不按旋律：一个字一个短声，音高几乎不动，标点处喘气，问句收尾略抬', style: 'letters' },
];

interface Row { id: string; label: string; note: string; wav: string; roll: string; stats: Stats }
interface Stats { seconds: number; notes: number; rmsDb: number; peak: number; makeMs: number; edge: number; firstSample: number; lastSample: number; offScale: number; stepShare: number }
const rows: Record<string, Row> = {};

function voiceFor(instrument: Instrument) { const d = INSTRUMENT_DEFAULTS[instrument]; return { instrument, base: instrument === 'cello' ? CELLO_STYLE.base : d.base, speed: instrument === 'cello' ? CELLO_STYLE.speed : d.speed }; }
const PENTA = [0, 2, 4, 7, 9];

function analyse(instrument: Instrument, style: InstrumentPlayStyle, text: string, tone: Tone, profile: { classId: MelodyClassId; seed: string }, harmony = false, context?: MelodyContext) {
  const t0 = performance.now();
  const speech = synthesizeInstrumentVoice(text, { instrument, tone, playStyle: style, melody: { profile, harmony, context } });
  const makeMs = performance.now() - t0;
  let grid = { tonicHz: voiceFor(instrument).base, steps: PENTA as readonly number[] }, ends = new Set<number>(), motif = new Set<number>(), degrees: number[] = [];
  if (style === 'melody') {
    const tune = composeMelody(text, voiceFor(instrument), moodShape(tone), brightnessOf(tone), profile, 0, context);
    grid = { tonicHz: tune.tonicHz, steps: tune.mode.steps };
    ends = new Set(tune.phrases.map(p => p.first + p.count - 1));
    for (const p of tune.phrases) for (let k = 0; k < p.motifNotes; k++) motif.add(p.first + k);
    degrees = tune.notes.map(n => n.degree ?? 0);
  }
  return { speech, makeMs, grid, ends, motif, degrees };
}

function statsOf(speech: InstrumentSpeech, makeMs: number, grid: { tonicHz: number; steps: readonly number[] }, degrees: number[]): Stats {
  const loud = measureLoudness(speech.pcm, speech.sampleRate), n = speech.notes;
  const edge = edgeStepRatio(speech.pcm, n.flatMap(x => [x.startSec, x.endSec]));
  const off = n.filter(x => { const st = ((12 * Math.log2(x.freq / grid.tonicHz)) % 12 + 12) % 12; return !grid.steps.some(s => Math.abs(st - s) < 0.01 || Math.abs(st - s - 12) < 0.01); }).length;
  const jumps = degrees.length > 1 ? degrees.slice(1).map((d, i) => Math.abs(d - degrees[i])) : [];
  return { seconds: speech.durationSec, notes: n.length, rmsDb: loud.rmsDb, peak: loud.peak, makeMs, edge, firstSample: speech.pcm[0] ?? 0, lastSample: speech.pcm.at(-1) ?? 0, offScale: n.length ? off / n.length : 0, stepShare: jumps.length ? jumps.filter(j => j <= 1).length / jumps.length : 0 };
}

function save(id: string, label: string, note: string, a: ReturnType<typeof analyse>, extra?: { wavPcm?: InstrumentSpeech }) {
  const speech = extra?.wavPcm ?? a.speech;
  const stats = statsOf(speech, a.makeMs, a.grid, a.degrees);
  const rollNotes: RollNote[] = a.speech.notes.map((n, i) => ({ startSec: n.startSec, endSec: n.endSec, freq: n.freq, phraseEnd: a.ends.has(i), motif: a.motif.has(i), gain: 0.9 }));
  if (!JSON_ONLY) {
    writeFileSync(path.join(OUT, 'audio', `${id}.wav`), wav(speech.pcm, speech.sampleRate));
    writeFileSync(path.join(OUT, 'roll', `${id}.png`), pianoRoll(rollNotes, a.grid, speech.pcm, speech.sampleRate, speech.durationSec));
  }
  rows[id] = { id, label, note, wav: `audio/${id}.wav`, roll: `roll/${id}.png`, stats };
}

if (!JSON_ONLY) { mkdirSync(path.join(OUT, 'audio'), { recursive: true }); mkdirSync(path.join(OUT, 'roll'), { recursive: true }); }
const NEUTRAL = { classId: 'neutral' as MelodyClassId, seed: 'audition' };

// Warm up the compiler once so the first timing is not the engine starting.
for (const style of ['speech', 'melody', 'letters'] as const) synthesizeInstrumentVoice('你好呀，今天怎么样？', { instrument: 'cello', playStyle: style });

// A: the four instruments x four versions x three lines x two moods.
for (const instrument of INSTRUMENTS_ORDER) for (const line of LINES) for (const mood of MOODS) for (const v of VERSIONS) {
  const id = `${instrument}-${line.id}-${mood.id}-${v.id}`;
  save(id, v.label, v.note, analyse(instrument, v.style, line.text, mood.tone, NEUTRAL, v.harmony));
}

// B: the class idea: three bundled characters, one line, one instrument.
const PRESETS = [{ id: 'gene', label: 'Gene', file: 'gene-balanced-card' }, { id: 'mumi', label: 'Mumi', file: 'mumi-card' }, { id: 'one', label: 'One', file: 'one-card' }];
const classOf: Record<string, MelodyClassId> = {};
for (const p of PRESETS) {
  const card = JSON.parse(readFileSync(path.resolve('shared/cards/presets', `${p.file}.json`), 'utf8')).card;
  classOf[p.id] = melodyClassOfCard(card);
  for (const instrument of ['cello', 'ocarina'] as const) for (const mood of MOODS) {
    save(`class-${instrument}-${p.id}-${mood.id}`, `${p.label}（${INSTRUMENT_MELODY_KNOBS.classes[classOf[p.id]].name}）`, `${p.label} 的卡数值归到「${INSTRUMENT_MELODY_KNOBS.classes[classOf[p.id]].name}」`,
      analyse(instrument, 'melody', LINES[0].text, mood.tone, { classId: classOf[p.id], seed: p.id }));
  }
}

// C: a three-sentence reply in the melodic style, each sentence answering the one before, closing only at the end.
const REPLY = ['窗边的光很好看。', '你今天过得怎么样？', '我在这儿陪你，慢慢说。'];
for (const instrument of INSTRUMENTS_ORDER) {
  const parts: InstrumentSpeech[] = [], roll: RollNote[] = [], ends = new Set<number>(), motif = new Set<number>();
  let at = 0, firstGrid: ReturnType<typeof analyse>['grid'] | null = null, ms = 0, previousEnd: MelodyContext['previousEnd'];
  REPLY.forEach((text, index) => {
    const a = analyse(instrument, 'melody', text, null, NEUTRAL, false, { index, count: REPLY.length, previousEnd });
    previousEnd = index === 0 ? 'period' : 'question'; ms += a.makeMs; firstGrid ??= a.grid;
    a.speech.notes.forEach((n, i) => { if (a.ends.has(i)) ends.add(roll.length); if (a.motif.has(i)) motif.add(roll.length); roll.push({ startSec: n.startSec + at, endSec: n.endSec + at, freq: n.freq, phraseEnd: a.ends.has(i), motif: a.motif.has(i) }); });
    parts.push(a.speech); at += a.speech.durationSec;
  });
  const pcm = new Float32Array(parts.reduce((n, p) => n + p.pcm.length, 0)); let o = 0; for (const p of parts) { pcm.set(p.pcm, o); o += p.pcm.length; }
  const joined: InstrumentSpeech = { pcm, sampleRate: parts[0].sampleRate, durationSec: pcm.length / parts[0].sampleRate, nextSec: 0, notes: roll.map(n => ({ startSec: n.startSec, endSec: n.endSec, freq: n.freq, vowel: 'a' as const, text: '' })) };
  const grid = firstGrid!; const a = { speech: joined, makeMs: ms, grid, ends, motif, degrees: [] as number[] };
  save(`reply-${instrument}`, NAME[instrument], REPLY.join(' '), a);
}

const table = Object.values(rows);
if (JSON_ONLY) { console.log(JSON.stringify({ classOf, rows: Object.fromEntries(table.map(r => [r.id, r.stats])) }, null, 1)); process.exit(0); }

const esc = (s: string) => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]!));
const sample = (r: Row) => `<figure><figcaption><b>${esc(r.label)}</b> <span class="n">${esc(r.note)}</span></figcaption><audio controls preload="none" src="${r.wav}"></audio><details><summary>音高图 · ${r.stats.seconds.toFixed(1)} 秒 · ${r.stats.notes} 个音</summary><img loading="lazy" src="${r.roll}" alt="音高图"></details></figure>`;
let html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>I-299 乐器声：旋律试听</title><style>
body{font:15px/1.5 system-ui,"Microsoft YaHei",sans-serif;margin:24px auto;max-width:1100px;color:#222;padding:0 16px}h1{font-size:22px}h2{font-size:18px;margin-top:36px;border-bottom:1px solid #ddd;padding-bottom:4px}h3{font-size:15px;margin:18px 0 6px;color:#555}
.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}figure{margin:0;padding:8px;border:1px solid #e3e3e3;border-radius:8px;background:#fafafa}figcaption{font-size:13px;margin-bottom:4px}.n{display:block;color:#777;font-size:12px}audio{width:100%;height:34px}details{font-size:12px;color:#555;margin-top:4px}img{max-width:100%}
.hint{background:#f4f7ff;border:1px solid #d9e2ff;border-radius:8px;padding:10px 14px;font-size:13px}.cols3{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}@media(max-width:900px){.grid{grid-template-columns:repeat(2,1fr)}.cols3{grid-template-columns:1fr}}</style>
<h1>I-299 乐器声：更美、更有旋律（试听）</h1>
<p class="hint">四种乐器，每种四个版本：<b>现在</b>（现在的声音）、<b>新·旋律</b>、<b>新·旋律+和声</b>、<b>逐字</b>（不按旋律，每个字一个短声）。三句话（中文陈述、English、中文问句）× 两种心情（平静、开心）。试听只是试听，不改她现在的声音。每个声音下面可以展开音高图：浅蓝线是音阶，橙线是主音，红条是乐句的最后一个音，绿条是她自己的小动机。<br>
你主要听这几件事：旋律是不是顺耳、乐句最后落得对不对（陈述句落稳，问句停在高处没落完，“……”悬着）、长短音有没有、各乐器是不是更好听。</p>`;
for (const instrument of INSTRUMENTS_ORDER) {
  html += `<h2>${NAME[instrument]}</h2>`;
  for (const line of LINES) for (const mood of MOODS) {
    html += `<h3>${esc(line.label)}：${esc(line.text)}　（${mood.label}）</h3><div class="grid">${VERSIONS.map(v => sample(rows[`${instrument}-${line.id}-${mood.id}-${v.id}`])).join('')}</div>`;
  }
}
html += `<h2>同一句话，不同角色的"类"</h2><p class="hint">旋律权重按角色卡里的数值分类：Gene → ${INSTRUMENT_MELODY_KNOBS.classes[classOf.gene].name}，Mumi → ${INSTRUMENT_MELODY_KNOBS.classes[classOf.mumi].name}，One → ${INSTRUMENT_MELODY_KNOBS.classes[classOf.one].name}。同一句、同一个乐器，三个角色各自的旋律；心情在她这一类里面再挪（开心更亮更快，平静居中）。</p>`;
for (const instrument of ['cello', 'ocarina'] as const) for (const mood of MOODS) {
  html += `<h3>${NAME[instrument]}（${mood.label}）：${esc(LINES[0].text)}</h3><div class="cols3">${PRESETS.map(p => sample(rows[`class-${instrument}-${p.id}-${mood.id}`])).join('')}</div>`;
}
html += `<h2>一条回复里的三句话（旋律）</h2><p class="hint">“${esc(REPLY.join(''))}”：前一句像陈述，后一句问句停在高处，最后一句才完全落定。</p><div class="grid">${INSTRUMENTS_ORDER.map(i => sample(rows[`reply-${i}`])).join('')}</div>`;
writeFileSync(path.join(OUT, 'index.html'), html + '</html>');
writeFileSync(path.join(OUT, 'numbers.json'), JSON.stringify({ classOf, rows: Object.fromEntries(table.map(r => [r.id, r.stats])) }, null, 1));
console.log(`wrote ${table.length} samples to ${OUT}`);
