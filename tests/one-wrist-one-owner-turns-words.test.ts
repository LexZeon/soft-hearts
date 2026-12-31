// One wrist, one owner, third round: a newer reply with words only (no hand beat) in full screen (Codex T-1848, T-1860, T-1856). Its first
// piece reaches the page while the opening beat may still hold its words back (about half a second); the page sees the reply there
// (src/unbound/bubble-link.ts), not when the words come out, so an older wave still on its way is withdrawn at once. A control window's
// local answer (a clarification) is such a reply; the older reply's own words may reach the page after it (T-1856) and change nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fullTurnRun, type FullTurnCase, type FullTurnRun } from './helpers/turn-hands-full';

const say = (line: string) => { if (process.env.TURN_HANDS_REPORT === '1') console.log(line); };
const base = (over: Partial<FullTurnCase> = {}): FullTurnCase => ({ fps: 30, beat: 'hand-cheek', waveAt: 0.8, seconds: 14, loadFrames: 6, ...over });
const writes = (r: FullTurnRun, id: string) => r.frames.filter(x => x.act === id).length;
const span = (r: FullTurnRun, id: string) => { const f = r.frames.filter(x => x.act === id); return f.length ? f.at(-1)!.f - f[0].f + 1 : 0; };
const answersOf = (r: FullTurnRun, id: string) => r.reports.filter(x => x.cueId === id);

test('words only: every frame from the wait to the old wave\'s first write withdraws it the frame the reply reaches the page', async () => {
  const alone = await fullTurnRun(base());
  const asked = alone.requested![0].f, rows: string[] = [];
  for (let frame = asked - 2; frame < alone.waveFrom; frame++) {
    const r = await fullTurnRun(base({ next: { frame, text: '你是说调整呼吸吗？轻一点还是重一点？' } }));
    const a = answersOf(r, 'cue-wave');
    rows.push(`F${frame}:${writes(r, 'cue-wave')}/F${a[0]?.f}`);
    assert.equal(writes(r, 'cue-wave'), 0, `B at F${frame}: the old wave never writes`);
    assert.deepEqual(a.map(x => [x.f, x.status, x.how]), [[frame, 'busy', 'dropped']], `B at F${frame}: answered that frame, once`);
  }
  say(`  words only (A asked F${asked}, alone starts F${alone.waveFrom}, words held about ${alone.wordsAt} frames into a reply): ${rows.join(' ')}`);
});

test('a local answer first, the older reply\'s words after it (Codex T-1856): the older reply is not the newest again; the new reply\'s wave plays', async () => {
  const alone = await fullTurnRun(base());
  const frame = alone.requested![0].f + 1;
  const r = await fullTurnRun(base({ next: { frame, waveAfter: 1.6, done: false }, lateOld: frame + 9 }));
  assert.equal(writes(r, 'cue-wave'), 0);
  assert.deepEqual(answersOf(r, 'cue-wave').map(x => [x.f, x.how]), [[frame, 'dropped']]);
  assert.deepEqual(answersOf(r, 'cue-wave-b').map(x => x.status), ['played'], 'the older reply\'s late words did not withdraw the new reply\'s wave');
  assert.equal(span(r, 'cue-wave-b'), span(alone, 'cue-wave'));
});
