// Finger ownership round 4, item 1 (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1945, T-1947): the thumb's last joint has no
// alias slot (RightThumb3), so thumb-joints.ts looks for it itself among the hand's bones; that scan still counted a bare joint hung alone on the
// wrist, which every lookup by name already leaves out (offChain, round 3). A whole 右親指１ → 右親指２ → RightThumb3 beside a bare 右親指３ then
// had two candidates and its real last joint stayed straight on a V (Codex: 0° against 43.54° on the healthy side); with the real last joint
// missing, the bare one was taken and turned 44.99°. The motion-file retarget's ordered thumb did the same scan over the whole skeleton.
// Now both read the hand's finger bones (HandOwnership.fingerBones, through handThumbJoints): the same as the control with the bare bone removed.
// ui-zh-ok: MMD bone names below
import assert from 'node:assert/strict';
import test from 'node:test';
import { HandOwnership } from '../shared/foundation/hand-ownership';
import { handThumbJoints } from '../shared/foundation/thumb-joints';
import { thirdRig, thirdVsign } from './helpers/thumb-third-joint';
import { thirdRetargetRig, thirdThumbRetarget } from './helpers/thumb-third-retarget';

const without = (turned: Record<string, unknown>) => Object.fromEntries(Object.entries(turned).filter(([role]) => role !== 'lone'));

test('T-1945: RightThumb3 ends a whole thumb beside a bare 右親指３ on the wrist: the V bends the real last joint exactly as without the bare one, never the bare one (30 / 60 Hz, both orders)', () => {
  for (const loneFirst of [false, true]) for (const fps of [30, 60]) {
    const run = thirdVsign(thirdRig(1, 'alias-end', loneFirst), fps), alone = thirdVsign(thirdRig(1, 'alias-end-alone'), fps), label = `${loneFirst ? 'lone first' : 'lone after'} @${fps}`;
    assert.equal(run.noSide, null, label);
    assert.deepEqual(run.thumbRows, ['root', 'mid', 'end'], `${label}: the real last joint is posed (was root and mid only)`);
    assert.equal(run.receipt, 'wrote', label);
    assert.ok(run.turned.end.peak > 20, `${label}: the real last joint bends (${JSON.stringify(run.turned.end)})`);
    assert.deepEqual(without(run.turned), alone.turned, `${label}: frame for frame the control's numbers`);
    assert.deepEqual(run.turned.lone, { peak: 0, frames: 0 }, `${label}: the bare joint on the wrist is never written`);
  }
});

test('T-1947: no real last joint, a bare 右親指３ on the wrist: the fallback no longer puts it back as the thumb\'s end (it turned 44.99°)', () => {
  for (const loneFirst of [false, true]) for (const fps of [30, 60]) {
    const run = thirdVsign(thirdRig(1, 'short', loneFirst), fps), alone = thirdVsign(thirdRig(1, 'short-alone'), fps), label = `${loneFirst ? 'lone first' : 'lone after'} @${fps}`;
    assert.deepEqual(run.thumbRows, ['root', 'mid'], label);
    assert.deepEqual(run.turned.lone, { peak: 0, frames: 0 }, `${label}: the bare joint stays still`);
    assert.deepEqual(without(run.turned), alone.turned, `${label}: the same as the short thumb alone`);
  }
});

test('numbered from 0 (the alias table names joint 2): already right before, unchanged; two real last joints still tie; a lone joint with no chain is still the thumb', () => {
  for (const fps of [30, 60]) {
    const run = thirdVsign(thirdRig(0, 'alias-end'), fps), alone = thirdVsign(thirdRig(0, 'alias-end-alone'), fps);
    assert.deepEqual(run.thumbRows, ['root', 'mid', 'end']);
    assert.deepEqual(without(run.turned), alone.turned);
  }
  // Two RightThumbN under the middle: the names cannot tell, neither is posed. Numbered from 0 both are joint 2 of the alias table (a duplicate:
  // the hand says its finger names are unclear, as before); numbered from 1 the first two joints are still posed.
  assert.equal(thirdVsign(thirdRig(0, 'fork'), 30).thumbRows, null);
  assert.deepEqual(thirdVsign(thirdRig(1, 'fork'), 30).thumbRows, ['root', 'mid']);
  for (const start of [0, 1] as const) {
    assert.deepEqual(thirdVsign(thirdRig(start, 'single'), 30).thumbRows, ['lone'], 'a bare joint alone, no chain anywhere: kept (round 3: nothing says it is out of place)');
  }
});

test('the rule itself: the hand\'s finger bones leave the bare joint out; the thumb reads the same from the arm reach\'s lookup and from the default one', () => {
  const rig = thirdRig(1, 'alias-end'), bones = rig.mesh.skeleton.bones, hands = new HandOwnership(bones);
  const role = (b: unknown) => rig.roles.get(b as never) ?? '?';
  const lone = [...rig.roles].find(([, r]) => r === 'lone')![0];
  assert.equal(hands.offChain(lone), true);
  assert.equal(hands.owns('right', lone), true, 'still below the wrist');
  assert.equal(hands.fingerBones('right').includes(lone), false);
  assert.deepEqual(handThumbJoints(hands, 'right').map(j => [role(j.bone), j.number]), [['root', 1], ['mid', 2], ['end', 3]]);
});

test('T-1950 (motion file): Gene renamed 1-2-3 with a bare 右親指３ on the wrist keeps its ordered thumb slots; the bare one gets no track', () => {
  const got = thirdThumbRetarget();
  assert.deepEqual(got.shift.slots, ['root', 'mid', 'end'], 'control (T-1682)');
  for (const kind of ['shift-lone', 'english-end-lone'] as const) {
    const control = kind === 'shift-lone' ? got.shift : got['english-end'];
    assert.deepEqual(got[kind].slots, control.slots, `${kind}: the slots of the thumb without the bare joint (were none)`);
    assert.deepEqual(got[kind].driven, control.driven, `${kind}: the same joints driven`);
    assert.equal(got[kind].driven.includes('lone'), false);
  }
  assert.equal(got['short-lone'].driven.includes('lone'), false, 'no last joint: the bare one is still not driven');
  const { profile } = thirdRetargetRig('shift-lone');
  assert.ok(profile.bones.fingerIssues.some(row => row.finger === 'thumbRight' && row.reason === 'numbering'), 'the case runs the ordered route');
});

test('T-1950, T-1953 (motion file): a thumb numbered off the source with no order to read binds no track by name; its tracks are listed lost, not shifted', () => {
  const got = thirdThumbRetarget();
  // A second 右親指３ under 右親指２: a real tie, so no ordered slots. Its other names read as the source's are one joint off (the source's joint
  // 1 on her first joint, 2 on her second, as T-1950 measured on a lone 3 before the ordered route took it): she keeps that thumb at rest.
  assert.deepEqual(got['shift-twin-end'].slots, ['-', '-', '-']);
  assert.deepEqual(got['shift-twin-end'].driven, [], 'none of her thumb joints takes a track one joint off');
  assert.ok(got['shift-twin-end'].lost.length >= 2, `the fit says so: ${got['shift-twin-end'].lost.join(', ')}`);
  assert.deepEqual(got.shift.lost, [], 'an ordered thumb loses nothing');
  assert.equal(thirdRetargetRig('shift-twin-end').rig.unorderedThumbs?.join(), 'Right');
  assert.equal(thirdRetargetRig('shift').rig.unorderedThumbs, undefined);
});
