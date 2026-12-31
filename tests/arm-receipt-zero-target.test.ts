// Codex T-1169, T-1171 (docs/claude/2026-12-15-arm-release-receipt.md): a hand's receipt said "wrote" for a pose whose own target was zero.
// Her V is up on the right hand; a cheek is asked, waits while the V comes down (pending), and its performer's envelope ends meanwhile (the request
// stays, at weight zero). When the V's weight drops under "down", the hand switches to the cheek and the arm layer still writes the wrist with
// the V's residual weight: on main that write marked the cheek "wrote" although nothing of it was ever asked for. Now "wrote" needs this pose's
// own target above zero at the write; the bones written are the same either way (only the receipt reads it). Real ArmReach, synthetic skeleton.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ArmReach, type HandTarget } from '../src/unbound/arm-reach';
import { substeps } from '../src/unbound/dynamics';
import { releaseRig } from './helpers/hand-release-run';

interface SideView { s: number; pose: string | null; weight: { value: number; target: number } }

function play(fps: number, cheekWeight: (f: number) => number) {
  const mesh = releaseRig(), arm = new ArmReach(mesh), { h, count } = substeps(1 / fps);
  const wrist = mesh.skeleton.bones.find(b => b.name === '右手首')!; // ui-zh-ok: MMD bone name
  const side = (arm as unknown as { sides: SideView[] }).sides.find(s => s.s === -1)!;
  const v = Math.round(0.4 * fps), ask = Math.round(1.2 * fps);
  const rows: { f: number; pose: string | null; target: number; weight: number; written: boolean; state: string | null }[] = [];
  for (let f = 0; f < 6 * fps; f++) {
    const right: HandTarget | null = f < v ? null : f < ask ? { pose: 'vsign', weight: 1, wave: 0 } : { pose: 'cheek', weight: cheekWeight(f - ask), wave: 0 };
    arm.set({ left: null, right });
    for (let i = 0; i < count; i++) arm.advance(h);
    const saved = new Map<object, unknown>();
    if (arm.active) arm.apply(bone => { if (!saved.has(bone)) saved.set(bone, bone.quaternion.clone()); });
    mesh.updateMatrixWorld(true);
    const receipt = arm.receipts.get('right');
    rows.push({ f, pose: side.pose, target: side.weight.target, weight: side.weight.value, written: saved.has(wrist), state: receipt?.pose === 'cheek' ? receipt.state : null });
    for (const [bone, q] of saved) (bone as { quaternion: { copy(q: unknown): unknown } }).quaternion.copy(q);
    mesh.updateMatrixWorld(true);
  }
  return rows;
}

for (const fps of [60, 30]) {
  test(`${fps} fps: a cheek whose own target never rose stays pending, though the V's tail wrote under its name`, () => {
    // Asked at zero while the V is up: its performer's envelope never rose. Since wrist round 3 a request asking something takes the hand over
    // from the V at once (arm-handoff.ts gestureTakesOver); one asking nothing does not, so the V comes down first and the hand then switches
    // to the cheek at its residual weight (the scenario this receipt rule is for).
    const rows = play(fps, () => 0);
    const tail = rows.filter(r => r.pose === 'cheek' && r.written);
    assert.ok(tail.length > 0 && tail.every(r => r.target === 0 && r.weight < 0.01), 'the scenario: the wrist is written under the cheek with a zero target');
    assert.ok(rows.every(r => r.state === null || r.state === 'pending'), `the cheek's receipt turned ${rows.find(r => r.state === 'wrote')?.state} at F${rows.find(r => r.state === 'wrote')?.f}`);
  });
  test(`${fps} fps: a cheek that is asked for once the hand is free still turns "wrote" on its first write`, () => {
    const rows = play(fps, () => 1);
    const first = rows.find(r => r.pose === 'cheek' && r.written && r.target > 0)!;
    assert.ok(first, 'the cheek is written with its own target');
    assert.equal(rows.find(r => r.state === 'wrote')?.f, first.f, 'wrote on the first write that carries its own target');
    assert.ok(rows.filter(r => r.f < first.f).every(r => r.state === null || r.state === 'pending'));
  });
}
