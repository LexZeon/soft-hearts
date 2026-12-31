// Round 3D (Codex T-1962, taken over by Claude): the small window accepted her wave for a reply and is still loading its clip when the user starts
// a new conversation with the same character. An action belongs to the conversation that asked for it: nothing of the old conversation's wave
// plays in the new one, whichever moment the change falls in. Four moments kept apart: the cue sent (the window asks for its clip), the clip
// loaded, its first written frame, its receipt. Two ways in: the chat window's 新对话 (its chat is cleared at once, the host's view of the new
// conversation follows) and the companion's newConversation called directly (only the host's view). Her mood token stays in both: before
// round 3D the stage keyed the conversation by the token, and the direct way left the old wave to play.
import test from 'node:test';
import assert from 'node:assert/strict';
import { HER_ACTION_DETAILS } from '../shared/actions/her-actions';
import { turnHandsRun, type TurnHandsCase, type TurnHandsRun } from './helpers/turn-hands-run';

const waveFrames = (r: TurnHandsRun) => r.frames.filter(x => x.wav > 0).length;
const told = (r: TurnHandsRun) => r.reports.map(x => `${x.status}/${x.how ?? ''}/${x.detail}`);
const GONE = `busy/dropped/${HER_ACTION_DETAILS.turnGone}`;

for (const fps of [30, 60] as const) {
  const k = fps / 30, sent = 6 * k, load = 6 * k, loaded = sent + load; // the cue at 0.2 s; its clip comes back `load` frames later
  const base: TurnHandsCase = { fps, beat: null, waveAt: 0.2, waveTurn: 'reply-old', loadFrames: load, seconds: 5 };

  test(`${fps} fps: the four moments of the wave alone (sent F${sent}, loaded F${loaded}, first write, receipt)`, async () => {
    const r = await turnHandsRun({ ...base, scope: { frame: 10_000, via: 'direct' } });
    assert.deepEqual(r.requested?.map(x => x.f), [sent], 'sent: the window asks for the clip when the cue arrives');
    assert.equal(r.waveFrom, loaded, 'its first written frame is the frame the clip came back');
    assert.deepEqual(r.reports.map(x => `${x.status}@F${x.f}`), [`played@F${loaded}`], 'the receipt goes back on the first written frame');
    assert.ok(waveFrames(r) >= 111 * k, `the whole wave (${waveFrames(r)} frames)`);
  });

  for (const via of ['user', 'direct'] as const) {
    const moments: { name: string; scope: NonNullable<TurnHandsCase['scope']> }[] = [
      { name: 'while it loads', scope: { frame: sent + 2 * k, via } },
      { name: 'the frame it comes back, before it does', scope: { frame: loaded, via, ...(via === 'user' ? { viewLag: 0 } : {}) } },
      // The player took the clip: its receipt (FirstWriteReceipt) answers, cancelling it before any frame is written (the same answer as at any other moment: c614 §8).
      { name: 'after it came back, before its first written frame', scope: { frame: loaded, via, atLoad: true, ...(via === 'user' ? { viewLag: 0 } : {}) } },
      { name: 'before its cue reached the window (a late cue)', scope: { frame: sent - 2 * k, via } },
    ];
    for (const m of moments) {
      test(`${fps} fps, new conversation (${via}) ${m.name}: the old wave never plays, answered busy once`, async () => {
        const r = await turnHandsRun({ ...base, scope: m.scope });
        assert.equal(waveFrames(r), 0, `no frame of the old conversation's wave (${waveFrames(r)})`);
        assert.deepEqual(told(r), [GONE], 'answered once: it was withdrawn, her new conversation began');
      });
    }

    test(`${fps} fps, new conversation (${via}) after its first written frame: the wave already started goes on to its end (never cut)`, async () => {
      const alone = await turnHandsRun({ ...base, scope: { frame: 10_000, via } });
      const r = await turnHandsRun({ ...base, scope: { frame: loaded + 1, via } });
      assert.equal(waveFrames(r), waveFrames(alone), 'the whole wave, as alone');
      assert.deepEqual(r.reports.map(x => x.status), ['played']);
      assert.deepEqual(r.frames.map(x => x.wav.toFixed(9)), alone.frames.map(x => x.wav.toFixed(9)), 'frame for frame as alone: nothing cut, nothing snaps');
    });
  }

  test(`${fps} fps, the controls: another character or a new reply while it loads withdraws it too`, async () => {
    for (const via of ['character', 'reply'] as const) {
      const r = await turnHandsRun({ ...base, scope: { frame: sent + 2 * k, via } });
      assert.equal(waveFrames(r), 0, via);
      assert.deepEqual(told(r), [GONE], `${via}: answered once (before round 3D another character left it unanswered)`);
    }
  });
}
