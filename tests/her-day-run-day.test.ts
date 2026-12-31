// I-287 step 1d: the tool that puts a scenario day through the app's own her-day host (scripts/her-day/lib/run-day.ts): scenario -> host -> result file -> the judge's
// mechanical checks. Answers come from the fixture (no model). Four days of different shapes: a night with the app closed, a window hidden for two hours, three
// days closed, a whole day on the screen; plus a series that shares one host folder, a stop that ends the calls, and the temporary folder that must be gone afterwards.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import os from 'node:os';
import test from 'node:test';
import { cardFor } from '../scripts/her-day/lib/cards';
import { fixtureAnswer } from '../scripts/her-day/lib/fixture-answers';
import { loadScenarios } from '../scripts/her-day/lib/load';
import { buildReport } from '../scripts/her-day/lib/report';
import { readResult } from '../scripts/her-day/lib/result';
import { RunStop, runDays, type RunDayInput } from '../scripts/her-day/lib/run-day';
import { deriveBlocks, readScenario, type ScenarioScript } from '../scripts/her-day/lib/scenario';
import geneZhWorld from '../scripts/her-day/fixtures/world-gene-zh.json';
import oneZhWorld from '../scripts/her-day/fixtures/world-one-zh.json';

const { scenarios } = loadScenarios();
const byId = (id: string): ScenarioScript => scenarios.find(s => s.id === id)!;
const HIDDEN_TWO_HOURS = readScenario({
  id: 'x-hidden-two-hours', title: 'hidden', purpose: 'her window hidden for two hours', card: { preset: 'gene', language: 'zh' }, timezone: 'Asia/Shanghai', date: '2026-12-10', spanDays: 1, realerEmotions: false, userMood: 'normal',
  visibility: [{ at: '09:00', event: 'start' }, { at: '12:00', event: 'hide' }, { at: '14:00', event: 'show' }, { at: '18:00', event: 'quit' }],
  userSays: [{ at: '09:30', text: '早' }], interactions: [], herProactive: [],
  herLife: [{ activity: 'humming', from: '10:00', to: '10:40' }, { activity: 'thinking', from: '15:00', to: '15:30' }], specifics: [], forbidden: [], addressAllowed: ['你'],
}).scenario!;

const tempFolders = () => readdirSync(os.tmpdir()).filter(name => name.startsWith('her-day-run-')).length;
async function run(scenariosToRun: ScenarioScript[], card: Awaited<ReturnType<typeof cardFor>>, world: unknown, extra: Partial<RunDayInput> = {}) {
  let salt = 0;
  return runDays({ scenarios: scenariosToRun, card, world, answer: async (prompt, call) => fixtureAnswer(prompt, call.language, salt++), ...extra });
}

/** What the judge's own reading would do with the result: it reads, every entry hangs on a real block, and the mechanical rows are made. */
function checkWithJudge(scenario: ScenarioScript, result: unknown) {
  const read = readResult(JSON.parse(JSON.stringify(result)));
  assert.ok(read.result, read.error);
  assert.equal(read.dropped, 0, 'nothing the tool wrote is a row the judge throws away');
  const keys = new Set(deriveBlocks(scenario).map(b => b.key));
  for (const entry of read.result!.entries) {
    assert.ok(entry.source === 'chat' || entry.source === 'evening' || keys.has(entry.blockKey), `${entry.id} hangs on a block of the scenario (${entry.blockKey})`);
    if (entry.source === 'return') assert.match(entry.blockKey, /^unseen:/u, 'what she wrote on coming back is about a stretch nobody saw');
    if (entry.source === 'inner-loop') assert.match(entry.blockKey, /^seen:/u, 'what she wrote as she went is about her own screen time');
  }
  const report = buildReport([{ scenario, result: read.result! }], null, { modelAsked: false });
  assert.ok(report.rows.length >= 9, 'the score table is made');
  return { result: read.result!, report };
}

test('a night with the app closed: she writes about it when she is seen again, and the judge reads it', async () => {
  const before = tempFolders();
  const scenario = byId('s07-closed-overnight');
  const out = await run([scenario], await cardFor(scenario.card), oneZhWorld);
  const { result } = checkWithJudge(scenario, out.results[0]);
  const back = result.entries.filter(e => e.source === 'return');
  assert.ok(back.length >= 2, `both the evening before the first start and the night itself were written about (${back.length})`);
  assert.ok(out.calls.every(call => call.error === null && call.prompt.length > 1000), 'every call is the real prompt of the app');
  assert.ok(out.calls.filter(call => call.kind === 'return').length >= 2, 'one call on each coming back');
  assert.equal(out.stopped, null);
  assert.equal(tempFolders(), before, 'the temporary folder of the run is gone');
});

test('her window hidden for two hours: the stretch is written when she comes back, with the reason the app knows', async () => {
  const card = await cardFor(HIDDEN_TWO_HOURS.card);
  const out = await run([HIDDEN_TWO_HOURS], card, geneZhWorld);
  const { result } = checkWithJudge(HIDDEN_TWO_HOURS, out.results[0]);
  const hidden = deriveBlocks(HIDDEN_TWO_HOURS).find(b => b.kind === 'unseen' && b.reason === 'hidden')!;
  const aboutIt = result.entries.filter(e => e.blockKey === hidden.key);
  assert.equal(aboutIt.length, 1, 'one entry for a two-hour stretch');
  const call = out.calls.find(c => c.kind === 'return' && c.prompt.includes('12:00'))!;
  assert.ok(call, 'the call that carries the hidden stretch');
  assert.match(call.prompt, /12:00-14:00|12:00 到/u);
  assert.ok(result.entries.some(e => e.source === 'inner-loop' && e.blockKey === 'seen:0' || e.source === 'inner-loop' && e.blockKey === 'seen:1'), 'her own screen time was written about too');
});

test('three days closed: every local day of it gets its piece, the pointer is not stuck', async () => {
  const scenario = byId('s06-three-days-closed');
  const out = await run([scenario], await cardFor(scenario.card), geneZhWorld);
  const { result } = checkWithJudge(scenario, out.results[0]);
  const dates = new Set(out.calls.filter(c => c.kind === 'return').map(c => c.at));
  assert.ok(dates.size >= 2, 'more than one call came back for the long stretch (the next calls ask about the next stretch)');
  const unseenWritten = new Set(result.entries.filter(e => e.source === 'return').map(e => e.blockKey));
  const longOnes = deriveBlocks(scenario).filter(b => b.kind === 'unseen' && b.to - b.from >= 24 * 60 - 1).map(b => b.key);
  assert.ok(longOnes.length >= 2 && longOnes.every(key => unseenWritten.has(key)), `each whole day away has an entry (${[...unseenWritten].join(',')} of ${longOnes.join(',')})`);
});

test('a whole day on the screen: only her own screen time is written about, up to the day\'s limit', async () => {
  const scenario = byId('s13-whole-day-ignored');
  const out = await run([scenario], await cardFor(scenario.card), oneZhWorld);
  const { result } = checkWithJudge(scenario, out.results[0]);
  const screen = result.entries.filter(e => e.source === 'inner-loop');
  assert.ok(screen.length >= 3 && screen.length <= 6, `entries about the screen: ${screen.length}`);
  assert.ok(out.calls.filter(c => c.kind === 'screen').length >= screen.length);
});

test('only the calls after coming back with `returnsOnly`; the calls stop at the limit; a stop from the answer ends the run', async () => {
  const scenario = byId('s07-closed-overnight');
  const card = await cardFor(scenario.card);
  const onlyReturns = await run([scenario], card, oneZhWorld, { returnsOnly: true });
  assert.ok(onlyReturns.calls.length > 0 && onlyReturns.calls.every(c => c.kind === 'return'));
  assert.equal(onlyReturns.results[0].entries.filter(e => e.source === 'inner-loop').length, 0);
  const limited = await run([scenario], card, oneZhWorld, { maxCalls: 1 });
  assert.equal(limited.calls.length, 1);
  let asked = 0;
  const stopped = await runDays({ scenarios: [scenario], card, world: oneZhWorld, answer: async () => { asked++; throw new RunStop('no more calls'); } });
  assert.equal(stopped.stopped, 'no more calls');
  assert.equal(asked, 1, 'nothing is asked after the stop');
});

test('a series shares one folder: each day\'s result has only its own days, and the second day goes on from the first', async () => {
  const days = scenarios.filter(s => s.series?.id === 'exam-week').sort((a, b) => a.series!.day - b.series!.day).slice(0, 2);
  const out = await run(days, await cardFor(days[0].card), geneZhWorld, { returnsOnly: true });
  assert.equal(out.results.length, 2);
  for (const [i, day] of days.entries()) checkWithJudge(day, out.results[i]);
  assert.ok(out.results[0].entries.length > 0 && out.results[1].entries.length > 0);
  assert.ok(out.results[0].entries.every(e => /^2026-/u.test(e.id)), 'entries are named by their date');
  assert.equal(new Set(out.results.flatMap(r => r.entries.map(e => e.id))).size, out.results.flatMap(r => r.entries).length, 'no entry is in two days');
});
