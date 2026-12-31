// Finger ownership round 4, item 2a (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1946): her chat greeting (hello-wave) on a
// model whose right wrist is unclear (T-1946's 同肘同名) and whose left arm is whole plays the authored wave mirrored on her left hand, on the
// bundled Gene in full-screen Unbound's own frame order (tests/helpers/turn-hands-full.ts), instead of being refused for the right wrist; a whole
// right arm waves the right as before. The card and her chat offer it where the stage plays it. 30 and 60 fps.
// ui-zh-ok: MMD bone names below
import test from 'node:test';
import assert from 'node:assert/strict';
import { fullTurnRun } from './helpers/turn-hands-full';
import { moved, peak, say, twinRightWrist } from './helpers/other-hand-edits';
import { HER_ACTION_SPECS, herActionSupport } from '../shared/actions/her-actions';
import { buildModelProfile } from '../shared/stage/model-profile';
import { profileInput, toyModel } from './helpers/model-fixtures';

for (const fps of [30, 60] as const) {
  test(`${fps} fps: her greeting with the right wrist unclear plays on the left hand (mirrored), answered played; a whole right arm waves the right as before`, async () => {
    const r = await fullTurnRun({ fps, beat: null, waveAt: 0, seconds: 6, edit: twinRightWrist });
    say(`  ${fps} fps greeting, right wrist unclear: ${JSON.stringify(r.reports.map(x => [x.status, x.missing]))}, left ${moved(r.clipL)} frames peak ${peak(r.clipL).toFixed(2)}°, right ${r.frames.filter(x => x.wav > 0).length}`);
    assert.deepEqual(r.reports.map(x => x.status), ['played'], 'was missing: 右手腕（有重名骨骼）');
    assert.ok(moved(r.clipL) > 2 * fps, `the left wrist waves (${moved(r.clipL)} frames)`);
    assert.ok(peak(r.clipL) > 10, `a wave, not a twitch (${peak(r.clipL).toFixed(2)}°)`);
    const healthy = await fullTurnRun({ fps, beat: null, waveAt: 0, seconds: 6 });
    assert.deepEqual(healthy.reports.map(x => x.status), ['played']);
    assert.ok(healthy.frames.filter(x => x.wav > 0).length > 2 * fps, 'the right wrist waves');
    // The mirrored wave peaks where the authored one does: the same greeting on the other side.
    assert.ok(Math.abs(peak(r.clipL) - Math.max(...healthy.frames.map(x => x.wav))) < 0.5 * Math.max(...healthy.frames.map(x => x.wav)), `left ${peak(r.clipL).toFixed(2)}° against right ${Math.max(...healthy.frames.map(x => x.wav)).toFixed(2)}°`);
  });
}

test('the card and her chat offer the greeting where the stage plays it: the left hand when only it is whole; neither arm: refused, the right wrist named', () => {
  const twin = (sides: readonly ('左' | '右')[]) => {
    const data = toyModel({ pose: 'T', twist: true });
    for (const side of sides) { const elbow = data.bones.findIndex(bone => bone.name === side + 'ひじ'), wrist = data.bones.findIndex(bone => bone.name === side + '手首'); data.bones.push({ ...data.bones[wrist], name: side + '手首', parent: elbow, position: [side === '左' ? 3 : -3, 12, 0] }); }
    return herActionSupport(buildModelProfile(profileInput(data)));
  };
  assert.equal(twin(['右'])['hello-wave'].ok, true, 'offered (was: 右手腕（有重名骨骼）)');
  assert.deepEqual(twin(['右'])['hello-wave'].missing, []);
  assert.equal(twin(['右'])['goodbye-wave'].ok, true);
  assert.deepEqual(twin(['左', '右'])['hello-wave'].missing, ['右手腕（有重名骨骼）'], 'neither arm whole: the right arm\'s part, as before');
  assert.equal(twin(['右']).point.ok, false, 'pointing keeps its hand (its index finger is the action)');
  assert.equal(HER_ACTION_SPECS['hello-wave'].parts, '右臂和右手', 'the spec itself is unchanged');
});
