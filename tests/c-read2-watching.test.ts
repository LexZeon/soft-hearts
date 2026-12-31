// What she is about to say has to match what is on now (docs/claude/2026-12-26-read2-watching.md): a "it stopped" line that the
// film overtook is taken back, and another film is not told as the one before. Real ListenTogether host, fake clock, fake model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { WatchTogether } from '../electron/senses/watch-notes/wiring';
import { flush, LINES, NOTE, rig } from './helpers/watching-rig';

const MIN = 60_000;

test('film-1: the film goes on before her line about the pause: that line is not started', async t => {
  const r = await rig(t);
  await r.paused();
  assert.ok(r.comments.nextSourceObservation(), 'her pause point waits');
  await r.resumed();
  assert.equal(r.comments.nextSourceObservation(), undefined);
});

test('film-1: the film goes on while the line is being written, or before it shows: it never comes', async t => {
  const r = await rig(t);
  let release!: (value: string) => void;
  r.say(() => new Promise<string>(resolve => { release = resolve; }));
  await r.paused();
  r.comments.observe(r.cue()); await flush();
  assert.equal(r.prompts.length, 1);
  await r.resumed();
  release('{"comment":"停下来啦"}'); await flush();
  assert.deepEqual(r.offers, []);

  const offered = await rig(t);
  await offered.paused();
  offered.comments.observe(offered.cue()); await flush();
  assert.equal(offered.offers.length, 1);
  await offered.resumed();
  assert.equal(offered.comments.awaitingPresentation(1, offered.offers[0]), null);
  assert.equal(await offered.comments.acknowledge(1, offered.offers[0]), null);
});

test('film-1: a line already on the screen stays hers when the film goes on', async t => {
  const r = await rig(t);
  await r.paused();
  r.comments.observe(r.cue()); await flush();
  const shown = await r.comments.acknowledge(1, r.offers[0]);
  assert.ok(shown);
  await r.resumed();
  assert.equal(shown.text, '停下来啦');
});

test('film-1: a note written after the film went on makes no pause point', async t => {
  const r = await rig(t);
  let release!: (value: string) => void;
  (r.listen.core as unknown as { deps: { note: () => Promise<string> } }).deps.note = () => new Promise<string>(resolve => { release = resolve; });
  await r.paused();
  await r.resumed();
  release(NOTE); await flush();
  assert.equal(r.listen.core.notesFor('card-a').length, 1, 'the note is still written');
  assert.equal(r.comments.nextSourceObservation(), undefined);
});

test('film-4: another title from the same player starts another viewing; the last film is not "what came before"', async t => {
  const r = await rig(t);
  await r.kind('show'); r.hear(LINES); await r.step(2 * MIN);
  assert.equal(r.listen.core.askTurn('好看', 'scope', true).block.length > 0, true);
  r.listen.watchSummary('灯塔守夜人在等一封信', 'scope');
  assert.match(r.listen.core.askTurn('好看', 'scope', true).block, /灯塔守夜人/u);
  r.play('菜市场的一天');
  await r.step(9000);
  assert.equal(r.segments().length, 2);
  assert.notEqual(r.segments()[0].endedAt, null);
  assert.equal(r.segments()[1].endedAt, null);
  assert.equal(r.newTitles.length, 1);
  r.hear('老板，这个番茄怎么卖？');
  assert.doesNotMatch(r.listen.core.askTurn('好看', 'scope', true).block, /灯塔守夜人在等一封信/u);
});

test('film-4: pause and play of the same title, a counter in the title, a song app: still one viewing', async t => {
  const r = await rig(t);
  await r.kind('show'); r.hear(LINES); await r.step(MIN);
  r.play('(3) 灯塔 第一部'); await r.step(9000);
  r.play('一首歌', 'spotify'); await r.step(9000);
  r.play('灯塔 第一部', 'chrome'); await r.step(9000);
  await r.kind('music'); r.play('另一首歌'); await r.step(9000);
  assert.equal(r.segments().filter(s => s.kind === 'show').length, 1);
  assert.equal(r.newTitles.length, 0);
});

test('film-4: a new title while her pause line waits: nothing says it stopped', async t => {
  const r = await rig(t);
  await r.paused();
  r.play('菜市场的一天');
  await r.resumed();
  if (r.comments.nextSourceObservation()) r.comments.observe(r.cue()); // the finished film may still be spoken of, as finished
  await flush();
  assert.equal(r.prompts.filter(prompt => prompt.includes('停下来了')).length, 0);
});

test('film-4: the watch timeline of the last film goes with it', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'watching-notes-'));
  const watch = new WatchTogether({ directory, characterId: () => 'card-a', conditions: () => ({ watch: true, screen: true }),
    capture: async () => null, prepare: () => null, readListenNote: () => null });
  t.after(async () => { await watch.dispose(); await rm(directory, { recursive: true, force: true }); });
  await watch.session.tick();
  watch.session.heard('灯塔里的油撑不到天亮了', Date.now());
  assert.equal(watch.session.timelineSize, 1);
  watch.listenPorts().newTitle!();
  assert.equal(watch.session.timelineSize, 0);
});
