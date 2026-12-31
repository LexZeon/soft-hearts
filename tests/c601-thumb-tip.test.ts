// DeepSeek c601 #6 (docs/claude/2026-12-19-deepseek-c601-fixes.md): T-1301 adds the last joint of a finger with no tip bone (先) to ArmReach's
// clearance tips. For the thumb it read the digits 0, 1, 2 only, so a thumb numbered 1, 2, 3 marked joint 2 as its end and never measured
// joint 3, the one that comes nearest her face. Its last joint is now the highest-numbered one there, whichever numbering the rig uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Skeleton } from 'three';
import { armBody, boneOf } from './helpers/arm-body';
import { ArmReach } from '../src/unbound/arm-reach';

function thumbTips(digits: string[], tip = false): string[] {
  const mesh = armBody();
  const wrist = boneOf(mesh, '右手首');
  let parent: Bone = wrist;
  const added: Bone[] = [];
  for (const [i, d] of [...digits, ...(tip ? ['先'] : [])].entries()) {
    const b = new Bone(); b.name = `右親指${d}`; b.position.set(0.2 + 0.15 * i, 0, 0); // ui-zh-ok: MMD bone name inside a model
    parent.add(b); parent = b; added.push(b);
  }
  mesh.updateMatrixWorld(true); mesh.skeleton.dispose(); mesh.bind(new Skeleton([...mesh.skeleton.bones, ...added]));
  const side = (new ArmReach(mesh) as unknown as { sides: { s: number; tips: Bone[] }[] }).sides.find(s => s.s === -1);
  assert.ok(side, 'the right arm is built');
  return side!.tips.filter(b => b.name.startsWith('右親指')).map(b => b.name); // ui-zh-ok: MMD bone name
}

test('a thumb with no tip bone ends at its highest joint, whichever numbering (0-2, 1-2 of the old standard, 1-3); a tip bone is the end', () => {
  assert.deepEqual(thumbTips(['０', '１', '２']), ['右親指２']); // ui-zh-ok: MMD bone name
  assert.deepEqual(thumbTips(['１', '２']), ['右親指２']); // ui-zh-ok: MMD bone name
  assert.deepEqual(thumbTips(['０', '１', '２'], true), ['右親指先']); // ui-zh-ok: MMD bone name
});

test('a thumb numbered 1,2,3 without a tip bone ends at joint 3, not joint 2', () => {
  const mesh = armBody();
  const wrist = boneOf(mesh, '右手首');
  let parent: Bone = wrist;
  const thumb: Record<string, Bone> = {};
  for (const [i, d] of ['１', '２', '３'].entries()) {
    const b = new Bone(); b.name = `右親指${d}`; b.position.set(0.2 + 0.15 * i, 0, 0); // ui-zh-ok: MMD bone name inside a model
    parent.add(b); parent = b; thumb[d] = b;
  }
  const bones = [...mesh.skeleton.bones, thumb['１'], thumb['２'], thumb['３']];
  mesh.updateMatrixWorld(true);
  mesh.skeleton.dispose();
  mesh.bind(new Skeleton(bones));
  const side = (new ArmReach(mesh) as unknown as { sides: { s: number; tips: Bone[] }[] }).sides.find(s => s.s === -1);
  assert.ok(side, 'the right arm is built');
  const thumbTips = side!.tips.filter(b => b.name.startsWith('右親指')).map(b => b.name);
  assert.deepEqual(thumbTips, ['右親指３'], `thumb clearance tips: ${JSON.stringify(thumbTips)}`);
});
