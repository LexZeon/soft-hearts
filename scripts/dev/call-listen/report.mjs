// The numbers of one call-listen run (run.mjs): per line said over her, when her voice went quiet and what came next.
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** When her voice sounds, as [from, to] (ms, the window's clock): the stand-in system voice's utterances without their pauses, or the sound pieces. */
export function voiceSpans(raw) {
  const spans = [];
  if (raw.voice === 'system') for (const row of raw.speech) {
    if (!row.start) continue;
    let from = row.start;
    for (const [pause, resume] of row.pauses ?? []) { spans.push([from, pause]); from = resume ?? row.end ?? pause; if (resume === null) from = null; if (from === null) break; }
    if (from !== null) spans.push([from, row.end ?? from]);
  } else for (const row of raw.sounds) { const to = Math.min(row.at + row.ms, row.stopped ?? Infinity); if (to > row.at) spans.push([row.at, to]); }
  spans.sort((a, b) => a[0] - b[0]);
  const joined = [];
  for (const span of spans) { const last = joined.at(-1); if (last && span[0] - last[1] < 350) last[1] = Math.max(last[1], span[1]); else joined.push([...span]); }
  return joined;
}

export function linesOver(raw) {
  const voice = voiceSpans(raw), near = offset => span => raw.mic.find(([at]) => Math.abs(at - offset - span.fromMs) < 600);
  // The first line may have been missed: the offset that fits the most lines.
  const offset = raw.spans.map(span => raw.mic[0][0] - span.fromMs).sort((x, y) => raw.spans.filter(near(y)).length - raw.spans.filter(near(x)).length)[0];
  return raw.spans.map((span, index) => {
    const from = near(offset)(span)?.[0] ?? offset + span.fromMs, to = from + span.toMs - span.fromMs, next = raw.spans[index + 1] ? from + raw.spans[index + 1].fromMs - span.fromMs : Infinity;
    const talking = voice.find(([a, b]) => a <= from && b >= from), again = talking && voice.find(([a]) => a > talking[1] && a < next);
    const events = raw.events.filter(event => event.at >= from && event.at < next && ['reading-stop', 'row', 'held', 'unheard', 'start'].includes(event.type)).map(event => ({ after: Math.round(event.at - from), type: event.type, ...(event.type === 'row' ? { text: event.text } : {}) }));
    return { kind: span.kind, saidMs: Math.round(to - from), over: !!talking, quietAfterMs: talking ? talking[1] < next ? Math.round(talking[1] - from) : null : null, soundsAgainMs: again ? Math.round(again[0] - talking[1]) : null, stoppedAfterMs: events.find(event => event.type === 'reading-stop')?.after ?? null, events };
  });
}

export const report = raw => [`${raw.listen ? 'ON ' : 'OFF'} ${raw.voice}; page errors ${raw.pageErrors?.length ?? '-'}`,
  ...linesOver(raw).map(row => `${row.kind.padEnd(9)} said ${String(row.saidMs).padStart(5)} ms | her voice quiet after ${String(row.quietAfterMs ?? '-').padStart(6)} | sounds again ${String(row.soundsAgainMs ?? '-').padStart(6)} later | stopped after ${String(row.stoppedAfterMs ?? '-').padStart(6)} | ${JSON.stringify(row.events)}`)].join('\n');

if (process.argv[1]?.endsWith('report.mjs')) for (const directory of process.argv.slice(2)) console.log(report(JSON.parse(readFileSync(path.join(directory, 'raw.json'), 'utf8'))));
