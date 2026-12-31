// I-299 default: what making her voice costs in each play style, on the window's thread. Prints, per instrument and style: the
// notes, the mean cost per note (ms) and the largest block of work with no yield (ms; say-sentence.ts gives the window back every ~6 ms, only at a yield).
//   node node_modules/tsx/dist/cli.mjs scripts/dev/i299-default-measure.ts [--json]
import { instrumentVoiceSteps } from '../../src/voice/instrument/synthesize';
import { playOptionsOf } from '../../src/voice/instrument/reply-voice';
import { INSTRUMENTS } from '../../src/voice/instrument/types';
import { INSTRUMENT_PLAY_CHOICES } from '../../shared/foundation/instrument-voice';

const TEXTS = ['今天的云很软，我在窗边看了好一会儿。', '你今天过得怎么样？要不要一起坐一会儿？', 'I found a quiet corner by the window, and the light was lovely.', '好呀！我们慢慢走，路上说起很多从前的事情，天一点一点暗下来了，风也变得很软很软。'];
const profile = { classId: 'neutral' as const, seed: 'measure' };
interface Row { instrument: string; style: string; tailS: number; notes: number; msPerNote: number; maxBlockMs: number; totalMs: number }
const rows: Row[] = [];
for (const instrument of INSTRUMENTS) for (const style of INSTRUMENT_PLAY_CHOICES) {
  let notes = 0, total = 0, worst = 0, tail = 0;
  const round = (record: boolean) => {
    for (const [i, text] of TEXTS.entries()) {
      const steps = instrumentVoiceSteps(text, { instrument, ...playOptionsOf({ play: style, melodyProfile: profile }, { index: i, count: TEXTS.length }) });
      let last = performance.now(), blocks = 0;
      for (;;) {
        const step = steps.next(), now = performance.now();
        if (record) { worst = Math.max(worst, now - last); blocks++; }
        last = now;
        if (step.done) { if (record) { notes += step.value.notes.length; tail += step.value.durationSec - (step.value.notes.at(-1)?.endSec ?? 0); } break; }
      }
    }
  };
  round(false); round(false); // warm up the engine
  const t0 = performance.now(); round(true); total = performance.now() - t0;
  rows.push({ instrument, style, tailS: tail / TEXTS.length, notes, msPerNote: total / Math.max(1, notes), maxBlockMs: worst, totalMs: total });
}
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1));
else for (const r of rows) console.log(`${r.instrument.padEnd(8)} ${r.style.padEnd(8)} quiet after the last note ${r.tailS.toFixed(2)} s  notes ${String(r.notes).padStart(3)}  ${r.msPerNote.toFixed(2)} ms/note  biggest block ${r.maxBlockMs.toFixed(1)} ms  total ${r.totalMs.toFixed(0)} ms`);
