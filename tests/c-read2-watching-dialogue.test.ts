// The third pass on the watching fix (docs/claude/2026-12-26-read2-gaps.md): after a pause the dialogue keeps coming back as "talk".
// While the player says that very film runs again, the viewing is not ended. What is heard as talk stays in the ten-minute memory
// as before: a meeting or a call can sound while the film plays, and talk is never written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { LINES, rig } from './helpers/watching-rig';

const MIN = 60_000;
const AFTER = '守夜人终于收到了那封信，可是信封上写的不是他的名字，他站在灯下看了很久。';
const CALL = '喂，王经理，下周二的预算会议改到三点，合同的金额先不要对外说。';
const text = (r: Awaited<ReturnType<typeof rig>>) => r.segments().flatMap(s => s.pieces.map(p => p.text)).join('');
/** A pause long enough for her pause point, then the play key; the sound after it is judged talk. */
async function back(r: Awaited<ReturnType<typeof rig>>) { await r.paused(); r.status(4); await r.kind('talk'); await r.step(9000); }

test('the film runs again and its dialogue is heard as talk: the same viewing goes on past ten minutes', async t => {
  const r = await rig(t);
  await back(r);
  r.hear(AFTER); await r.step(9000);
  assert.equal(r.listen.core.recentHeard()!.split('收到了那封信').length - 1, 1, 'heard once, not twice');
  await r.step(12 * MIN);
  const segments = r.segments();
  assert.equal(segments.length, 1);
  assert.equal(segments[0].endedAt, null, 'not closed as finished while it plays');
  assert.match(text(r), /守夜人说/u);
  assert.doesNotMatch(text(r), /收到了那封信/u, 'heard as talk: not written');
  assert.equal(r.comments.nextSourceObservation(), undefined, 'nothing about it having ended');
});

test('it is paused a second time: that is a pause again', async t => {
  const r = await rig(t);
  await back(r);
  r.hear(AFTER.repeat(4)); await r.step(12 * MIN);
  r.status(5); await r.kind('quiet'); await r.step(40_000);
  assert.ok(r.comments.nextSourceObservation());
  assert.equal(r.segments()[0].endedAt, null, 'ten minutes count from this pause');
});

test('a call taken while the film is paused stays a call, also before the player is read again', async t => {
  const r = await rig(t);
  await back(r);
  r.status(5); r.hear(CALL);
  r.listen.core.tick(); // the core looks again while the last report still says playing
  await r.step(20_000);
  r.hear(CALL); await r.step(20_000);
  assert.doesNotMatch(text(r), /王经理/u);
  r.status(4); await r.step(20_000);
  assert.doesNotMatch(text(r), /王经理/u, 'nor once the film runs again');
});

test('a call during the first pause, with no play key since, is not added to the film', async t => {
  const r = await rig(t);
  await r.paused();
  await r.kind('talk'); r.hear(CALL); await r.step(20_000);
  assert.doesNotMatch(text(r), /王经理/u);
  await r.step(12 * MIN);
  assert.notEqual(r.segments()[0].endedAt, null, 'the paused viewing ends as before');
});

test('a film that was never paused by the player: talk after it is only talk', async t => {
  const r = await rig(t);
  await r.kind('show'); r.hear(LINES); await r.step(2 * MIN);
  await r.kind('talk'); r.hear(CALL); await r.step(20_000);
  assert.doesNotMatch(text(r), /王经理/u);
});

test('another title takes the player after the film ran again: its talk is not added to the film', async t => {
  const r = await rig(t);
  await back(r);
  r.play('周会录音'); await r.step(9000);
  r.hear(CALL); await r.step(20_000);
  assert.doesNotMatch(text(r), /王经理/u);
});

// The person who checked: "just talk is never written" (the user, 2026-11-07; the switch says so) holds however long the film is on.
for (const heard of ['talk', 'unsure'] as const) test(`a meeting while the film is still playing, heard as ${heard}: none of it is written`, async t => {
  const r = await rig(t);
  await back(r);
  await r.kind(heard); await r.step(2 * MIN);
  r.hear(CALL); await r.step(20_000);
  await r.listen.core.flush();
  assert.doesNotMatch(text(r), /王经理/u);
  r.status(5); await r.kind('quiet'); await r.step(12 * MIN);
  assert.doesNotMatch(text(r), /王经理/u);
  assert.doesNotMatch(await readFile(path.join(r.directory, 'listen-together.json'), 'utf8'), /王经理/u);
});
