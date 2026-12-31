// One wrist, one owner, third round (docs/claude/2026-12-20-one-wrist-one-owner.md 第三轮; Codex T-1822, T-1826, T-1863): the small window's
// real frame loop. Reply A puts her hand at her cheek and picks a wave 0.4 s later; the wave waits for the hand to come down, then asks the
// host for its clip, which comes back `loadFrames` later. Reply B begins somewhere in that time (the window's chat start names it). An old
// wave that has not started is withdrawn the moment B is seen, wherever it is on its way; one that started is kept. Bundled Gene (30 and 60
// fps), Mumi, and Gene with a hidden right hand's fingers or a hidden right forearm (model-general).
import test from 'node:test';
import assert from 'node:assert/strict';
import { HER_ACTION_DETAILS } from '../shared/actions';
import { FAKE_RIG_PREFIX, turnHandsRun, type TurnHandsCase, type TurnHandsRun } from './helpers/turn-hands-run';

const say = (line: string) => { if (process.env.TURN_HANDS_REPORT === '1') console.log(line); };
const A = 'reply-a', B = 'reply-b';
const base = (fps: 30 | 60, over: Partial<TurnHandsCase> = {}): TurnHandsCase => ({ fps, beat: 'hand-cheek', waveAt: 0.4, beatTurn: A, waveTurn: A, seconds: 9, loadFrames: Math.round(fps / 5), ...over });
/** Frames her right wrist was written by the arm layer for a positive request (her beats' hands) after frame `from`. */
const armAfter = (r: TurnHandsRun, from: number) => r.frames.filter(x => x.f >= from && x.wrote).length;
const oldWrites = (r: TurnHandsRun) => r.frames.filter(x => x.act === 'cue-wave').length;
const answersOf = (r: TurnHandsRun, id = 'cue-wave') => r.reports.filter(x => x.cueId === id);
const hide = (part: RegExp) => (data: { bones: { name: string }[] }) => { for (const b of data.bones) if (part.test(b.name)) b.name = FAKE_RIG_PREFIX + b.name; };
const noFingers = hide(/^右(親指|人指|中指|薬指|小指)/), oneArm = hide(/^右(腕捩|ひじ|手捩|手首|親指|人指|中指|薬指|小指)/);

for (const fps of [30, 60] as const) {
  test(`${fps} fps: a newer reply withdraws the old wave still loading, at once and once; the new reply's cheek is whole (Codex T-1822 group 3, T-1826)`, async () => {
    const alone = await turnHandsRun(base(fps));
    const asked = alone.requested!.find(x => x.cueId === 'cue-wave')!.f, began = alone.waveFrom;
    assert.ok(began > asked, 'fixture: the clip comes back a few frames after it was asked for');
    const cheekAlone = await turnHandsRun(base(fps, { waveAt: null, next: { at: (asked + 1) / fps, turn: B, beat: 'hand-cheek' } }));
    for (const at of [asked, asked + 1, began - 1]) {
      const r = await turnHandsRun(base(fps, { next: { at: at / fps, turn: B, beat: 'hand-cheek' } }));
      const told = answersOf(r);
      say(`  ${fps} fps, B at F${at} (asked F${asked}, alone it starts F${began}): old wave wrote ${oldWrites(r)} frames, answers ${JSON.stringify(told.map(x => [x.f, x.status, x.how, x.detail]))}, B cheek ${armAfter(r, at)} frames (alone ${armAfter(cheekAlone, asked + 1)})`);
      assert.equal(oldWrites(r), 0, `B at F${at}: the old wave never writes`);
      assert.equal(told.length, 1, 'answered once');
      assert.equal(told[0].status, 'busy');
      assert.equal(told[0].how, 'dropped');
      assert.equal(told[0].f, at, 'answered the frame B was seen');
      assert.ok([HER_ACTION_DETAILS.turnGone, HER_ACTION_DETAILS.turnHand].includes(told[0].detail as never));
      assert.equal(armAfter(r, at), armAfter(cheekAlone, asked + 1), 'B\'s cheek is whole');
      assert.equal(r.dropped.length, 0, 'nothing of B left out');
    }
  });
}

// Finger ownership round 4 (DeepSeek c611 §5): the new reply's cheek no longer asks for the hand the wave holds (it was left out there): it
// goes to her free left hand. The old wave is still never cut.
test('30 fps: an old wave that already started is kept; the new reply\'s cheek goes to her free left hand (round 4; never cut)', async () => {
  const alone = await turnHandsRun(base(30));
  const at = alone.waveFrom + 2;
  const r = await turnHandsRun(base(30, { next: { at: at / 30, turn: B, beat: 'hand-cheek' } }));
  assert.equal(oldWrites(r), oldWrites(alone), 'the old wave writes all its frames');
  assert.deepEqual(answersOf(r).map(x => x.status), ['played']);
  assert.deepEqual(r.dropped.map(x => x.pose), [], 'nothing left out: the cheek never asked for the held hand');
  const left = r.frames.filter(x => x.f >= at && x.wroteLeft).length;
  say(`  round 4: B's cheek on the left hand ${left} frames while the wave holds the right`);
  assert.ok(left > 15, `the left hand makes it (${left} frames)`);
});

test('30 fps: the edge between waiting for the hand and loading (Codex T-1863): every frame from the wait to the first write withdraws it', async () => {
  const alone = await turnHandsRun(base(30));
  const asked = alone.requested![0].f;
  const rows: string[] = [];
  for (let at = asked - 2; at < alone.waveFrom; at++) {
    const r = await turnHandsRun(base(30, { next: { at: at / 30, turn: B } }));
    rows.push(`F${at}:${oldWrites(r)}/${answersOf(r).map(x => x.how).join(',')}`);
    assert.equal(oldWrites(r), 0, `B at F${at}`);
    assert.deepEqual(answersOf(r).map(x => [x.status, x.how]), [['busy', 'dropped']], `B at F${at}: once`);
  }
  say(`  edge (asked F${asked}, alone starts F${alone.waveFrom}): ${rows.join(' ')}`);
});

test('30 fps: an old reply\'s wave cue that arrives after the new reply began never starts (answered at once)', async () => {
  const r = await turnHandsRun(base(30, { waveAt: 70 / 30, loadFrames: 0, next: { at: 2, turn: B, beat: 'hand-cheek' } }));
  const cheekAlone = await turnHandsRun(base(30, { waveAt: null, loadFrames: 0, next: { at: 2, turn: B, beat: 'hand-cheek' } }));
  assert.equal(oldWrites(r), 0);
  assert.deepEqual(answersOf(r).map(x => [x.f, x.status, x.how, x.detail]), [[70, 'busy', 'dropped', HER_ACTION_DETAILS.turnGone]]);
  assert.equal(armAfter(r, 60), armAfter(cheekAlone, 60), 'the new cheek is whole');
});

test('model-general: Mumi, a right hand without fingers, no right forearm: the withdrawal reads only the reply order', async () => {
  for (const [name, over] of [['Mumi', { model: 'Mumi' }], ['no fingers', { edit: noFingers }], ['one arm', { edit: oneArm }]] as const) {
    const alone = await turnHandsRun(base(30, over));
    const asked = alone.requested?.find(x => x.cueId === 'cue-wave')?.f;
    if (asked === undefined) { // no right forearm: the wave is missing before anything is asked; nothing is on its way
      assert.deepEqual(alone.reports.map(x => x.status), ['missing'], name);
      const r = await turnHandsRun(base(30, { ...over, next: { at: 1, turn: B, beat: 'hand-cheek' } }));
      assert.deepEqual(r.reports.map(x => x.status), ['missing'], `${name}: answered as before, once`);
      continue;
    }
    const r = await turnHandsRun(base(30, { ...over, next: { at: (asked + 1) / 30, turn: B, beat: 'hand-cheek' } }));
    say(`  ${name}: asked F${asked}, alone starts F${alone.waveFrom}; B at F${asked + 1}: old wave wrote ${oldWrites(r)}, answers ${JSON.stringify(answersOf(r).map(x => [x.f, x.how]))}`);
    assert.equal(oldWrites(r), 0, name);
    assert.deepEqual(answersOf(r).map(x => [x.status, x.how]), [['busy', 'dropped']], name);
  }
});
