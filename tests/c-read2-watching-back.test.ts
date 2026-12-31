// Second pass on the watching fix (docs/claude/2026-12-26-read2-watching.md): after a real pause the film's dialogue comes back as
// "talk", not "show" (the pause was long enough to be quiet, which ends the stretch), and a film started long after the last one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ListenKindJudge } from '../electron/senses/listen-kind-source';
import { flush, LINES, NOTE, rig } from './helpers/watching-rig';

test('the listen kind after a pause: a film\'s dialogue comes back as talk, not as the show it was', () => {
  const judge = new ListenKindJudge();
  let now = 1_000_000_000;
  const run = (seconds: number, music: 'sound' | 'silent', beat: number) => {
    let view = judge.current();
    for (let i = 0; i < seconds; i++) view = judge.observe(now += 1000, { hearing: true, stage: { music, beat } as never });
    return view.kind;
  };
  run(20, 'sound', 0.8);
  assert.equal(run(60, 'sound', 0.1), 'show');
  assert.equal(run(40, 'silent', 0), 'quiet');
  assert.equal(run(40, 'sound', 0.1), 'talk');
});

for (const kind of ['talk', 'music', 'unsure'] as const) {
  test(`the player says the film plays again, heard as ${kind}: the line about it having stopped is taken back`, async t => {
    const r = await rig(t);
    await r.paused();
    assert.ok(r.comments.nextSourceObservation(), 'her pause point waits');
    r.status(4); await r.kind(kind); await r.step(9000);
    assert.equal(r.comments.nextSourceObservation(), undefined);
  });
}

test('the film plays again before the thirty seconds are up, heard as talk: no line about it having stopped', async t => {
  const r = await rig(t);
  await r.kind('show'); r.hear(LINES); await r.step(2 * 60_000);
  r.status(5); await r.kind('quiet'); await r.step(16_000);
  r.status(4); await r.kind('talk'); await r.step(40_000);
  assert.equal(r.comments.nextSourceObservation(), undefined);
});

test('a note that lands after the player went on (heard as talk) makes no pause point; a second pause still does', async t => {
  const r = await rig(t);
  let release!: (value: string) => void;
  r.note(() => new Promise<string>(resolve => { release = resolve; }));
  await r.paused();
  r.status(4); await r.kind('talk'); await r.step(9000);
  release(NOTE); await flush();
  assert.equal(r.comments.nextSourceObservation(), undefined);

  const again = await rig(t);
  await again.paused(); await again.resumed(); await again.step(60_000);
  again.status(5); await again.kind('quiet'); await again.step(32_000);
  assert.ok(again.comments.nextSourceObservation(), 'it stopped again: that is true again');
});

test('a call taken while the film stays paused: what she was about to say is still so', async t => {
  const r = await rig(t);
  await r.paused();
  await r.kind('talk'); await r.step(20_000);
  assert.ok(r.comments.nextSourceObservation());
});

test('another film after a long break: one viewing for it, with its first words', async t => {
  const r = await rig(t);
  await r.kind('show'); r.hear(LINES); await r.step(2 * 60_000);
  r.status(0); await r.kind('quiet'); await r.step(11 * 60_000);
  r.play('菜市场的一天'); r.status(4); await r.step(9000);
  r.hear('老板，这个番茄怎么卖？');
  await r.kind('show'); await r.step(9000);
  const segments = r.segments();
  assert.equal(segments.length, 2);
  assert.equal(segments[1].endedAt, null);
  assert.match(segments[1].pieces.map(p => p.text).join(''), /番茄/u);
});
