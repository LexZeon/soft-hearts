// Codex T-820 (high five), 2026-12-14 (hold, pinky): her reach for your hand begins only on a hand this body can carry the use's pose on
// (WindowGames.startHands asks UnboundFigure.canAim with the use's mark, aim-marks.ts); none: refused before her hand moves, so no click
// target, no success, no mood event. A click queued on a figure that was replaced is interrupted, not paid out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, SkinnedMesh } from 'three';
import { WindowGames } from '../src/unbound/window-mode/window-games';
import { ArmReach } from '../src/unbound/arm-reach';
import { AIM_MARKS, type AimMark } from '../src/unbound/aim-marks';
import { NEUTRAL_HAND_STYLE as style } from '../shared/behaviors/hands/knobs';
import type { HandUse } from '../shared/behaviors/hands/knobs';
const USES: readonly HandUse[] = ['high-five', 'hold', 'pinky'];
const cue = (use: HandUse) => ({ use, style });
/** A body whose hands answer `can(side, mark)`; the reach resolves the right and left wrists to two bones. */
function setup(can: (side: 'left' | 'right', mark: AimMark) => boolean) {
  const mesh = new SkinnedMesh(), wrists = { right: new Bone(), left: new Bone() }, asked: string[] = [];
  let body = { mesh, canAim: (w: Bone, mark: AimMark) => { const side = w === wrists.right ? 'right' : 'left'; asked.push(`${side} ${mark}`); return can(side, mark); } };
  const games = new WindowGames(null, () => body);
  games.frame(.016, { mesh, pointer: { x: 0, y: 0 }, follow: false, camera: null });
  const started: ('left' | 'right' | null)[] = [];
  Object.assign(games.hands.reach, { wristOn: (_: SkinnedMesh, side: 'left' | 'right') => wrists[side] });
  const start = games.hands.start.bind(games.hands);
  games.hands.start = (c, side) => { started.push(side ?? null); start(c, side); };
  return { games, asked, started, replace: () => { body = { ...body, mesh: new SkinnedMesh() }; },
    /** The same figure object now posing another mesh (a reload into the same figure): only the mesh tells it apart. */
    swapMesh: () => { body.mesh = new SkinnedMesh(); } };
}
test('a reach whose pose no hand of this body can carry is refused before moving (high five, hold, pinky)', () => {
  for (const use of USES) {
    const { games, started } = setup(() => false);
    assert.equal(games.startHands(cue(use)), false, use);
    assert.equal(games.busy, false, `${use}: her hand never moves`);
    assert.deepEqual(started, [], `${use}: the reach is not begun`);
  }
});
test('each use asks for its own mark, the right hand first, then the left; the first that can is the one that reaches', () => {
  const marks = { 'high-five': 'highFive', hold: 'hold', pinky: 'pinky' } as const;
  for (const use of USES) {
    const right = setup(() => true);
    assert.ok(right.games.startHands(cue(use)));
    assert.deepEqual(right.asked, [`right ${marks[use]}`], use);
    assert.deepEqual(right.started, ['right']);
    const left = setup(side => side === 'left');
    assert.ok(left.games.startHands(cue(use)), `${use}: the left hand takes it`);
    assert.deepEqual(left.asked, [`right ${marks[use]}`, `left ${marks[use]}`]);
    assert.deepEqual(left.started, ['left']);
  }
});
test('no presented figure, or a figure that is not the one shown, means no reach', () => {
  for (const use of USES) {
    assert.equal(new WindowGames(null).startHands(cue(use)), false, `${use}: no figure`);
    const games = new WindowGames(null, () => ({ mesh: new SkinnedMesh(), canAim: () => true }));
    games.frame(.016, { mesh: new SkinnedMesh(), pointer: { x: 0, y: 0 }, follow: false, camera: null });
    assert.equal(games.startHands(cue(use)), false, `${use}: another figure`);
  }
});
test('a stale touch loses to model replacement before the next frame (every use)', () => {
  for (const use of USES) {
    const { games, replace } = setup(() => true);
    assert.ok(games.startHands(cue(use)));
    assert.ok(!games.handsState()?.lost);
    replace();
    assert.equal(games.handsState()?.lost, true, use);
    assert.equal(games.handsAnchor(null, 420, 480), null);
  }
});
test('a reach begun on a figure whose mesh then changes (the same figure object) is lost: the old click is not paid out', () => {
  for (const use of USES) {
    const { games, swapMesh } = setup(() => true);
    assert.ok(games.startHands(cue(use)));
    swapMesh();
    assert.equal(games.handsState()?.lost, true, use);
    assert.equal(games.handsAnchor(null, 420, 480), null);
  }
});
test('a figure that is not posing the mesh shown starts no reach, even when the shown mesh has a whole arm it could ask about', () => {
  for (const use of USES) {
    const { games, swapMesh, asked } = setup(() => true);
    swapMesh(); // wristOn answers a wrist on the shown mesh; the figure's own mesh is another one
    assert.equal(games.startHands(cue(use)), false, use);
    assert.deepEqual(asked, []);
  }
});
test('the exact wrist must be a side this reach drives, with a measured palm and a head (its own, or measured from the skin), for every mark', () => {
  const wrist = new Bone();
  const probe = (measuredOnly: boolean, inferred = false, sound = true, shape: object | null = {}) => Object.assign(Object.create(ArmReach.prototype), {
    measuredOnly, shape, sides: [{ wrist, inferred, sound }] }) as ArmReach;
  for (const mark of AIM_MARKS) {
    assert.equal(probe(true).canAim(wrist, mark), true, `${mark}: a measured head carries the marked aim (One)`);
    assert.equal(probe(true, true).canAim(wrist, mark), false, mark);
    assert.equal(probe(true, false, false).canAim(wrist, mark), false, mark);
    assert.equal(probe(true, false, true, null).canAim(wrist, mark), false, `${mark}: no head measured at all`);
    assert.equal(probe(false, false, true, null).canAim(wrist, mark), false, mark);
    assert.equal(probe(false, true).canAim(wrist, mark), false, mark);
    assert.equal(probe(false, false, false).canAim(wrist, mark), false, mark);
    assert.equal(probe(false).canAim(new Bone(), mark), false, mark);
    assert.equal(probe(false).canAim(wrist, mark), true, mark);
  }
});
import { HandsOverlay } from '../src/initiative/HandsOverlay';
function overlayRun(use: HandUse, after: (s: ReturnType<typeof setup>) => void, can = true, half?: { closeMs: number; low: number }, blocked = false) {
  const s = setup(() => can);
  const reports: unknown[] = [];
  const button = { dataset: {}, style: {}, setAttribute() {} } as unknown as HTMLButtonElement;
  const parent = { append() {} } as unknown as HTMLElement;
  const overlay = new HandsOverlay(parent, {
    handsAnswer: async value => { reports.push(value); return true; }, handsRequest: async () => false, onHands: () => () => {},
  }, {
    startHands: c => s.games.startHands(c), handsState: () => s.games.handsState(), handsAnchor: () => null,
    handsCommand: c => s.games.handsCommand(c), handsNear: () => false, handInput: s.games.hands.input,
  }, { blocked: () => blocked, frame: () => 1, now: () => 1, cursor: { show() {}, hide() {} }, document: { createElement: () => button } });
  const id = 'hands-test';
  overlay.receive({ type: 'offer', id, why: ['game'], waitMs: 7000, ...cue(use), ...(half ? { half } : {}) });
  after(s);
  for (let i = 0; i < 4; i++) overlay.frameOnce();
  return { reports, reaching: overlay.reaching, id };
}
test('a pending tap on the old owner is interrupted, then reported back once (every use)', () => {
  for (const use of USES) {
    const { reports, reaching, id } = overlayRun(use, s => { s.games.hands.input.touch(); s.replace(); });
    assert.deepEqual(reports, [{ id, outcome: 'interrupted' }, { id, back: true }], use);
    assert.equal(reaching, false);
  }
});
test('an offer this body cannot carry: the invitation is answered interrupted at once, a click never counts (every use)', () => {
  for (const use of USES) {
    const { reports, reaching, id } = overlayRun(use, s => s.games.hands.input.touch(), false);
    assert.deepEqual(reports, [{ id, outcome: 'interrupted' }, { id, back: true }], use);
    assert.equal(reaching, false, `${use}: no session, no click target`);
  }
});
test('半个暗号: her window says why her hand never moved: this body cannot, or not this moment (its host asks again); an ordinary offer is answered as before', () => {
  const half = { closeMs: 850, low: 0 }, still = () => {};
  for (const use of USES) {
    assert.deepEqual(overlayRun(use, still, false, half).reports, [{ id: 'hands-test', refused: 'cannot' }, { id: 'hands-test', back: true }], use);
    assert.deepEqual(overlayRun(use, still, true, half, true).reports, [{ id: 'hands-test', refused: 'later' }, { id: 'hands-test', back: true }], use);
    assert.deepEqual(overlayRun(use, still, true, undefined, true).reports, [{ id: 'hands-test', outcome: 'interrupted' }, { id: 'hands-test', back: true }], use);
  }
  assert.equal(new WindowGames(null).handsState()?.cannot, undefined);
  const none = new WindowGames(null); none.startHands(cue('hold')); assert.equal(none.handsState()?.cannot, undefined, 'no figure yet is not a body that cannot');
});
