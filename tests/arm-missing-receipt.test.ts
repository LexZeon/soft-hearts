// Codex T-1700, T-1707, T-1713 (docs/claude/2026-12-20-missing-hand-receipt-and-wave-wording.md): a model with no hand side (no finger roots) used to
// get no receipt at all for a gesture request; a hand that exists but whose target is unsafe gets "refused". Now the first says "missing" (with its
// reason), the second stays "refused", and no bone is written either way. Synthetic VRM bodies only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ArmReach } from '../src/unbound/arm-reach';
import { HandReceipts, armAbilityOf } from '../src/unbound/arm-ability';
import { syntheticStandardBody } from './helpers/unbound-vrm';
import { syntheticVrm } from './helpers/synthetic-vrm';

const unmapped = ['left', 'right'].flatMap(s => ['Index', 'Middle', 'Little', 'Thumb'].flatMap(f => ['Proximal', 'Intermediate', 'Distal', 'Metacarpal'].map(n => s + f + n)));
const body = (kind: 'none' | 'partial' | 'complete') => syntheticStandardBody('1.0', syntheticVrm({ face: 'full', fingers: kind !== 'partial', unmapped: kind === 'none' ? unmapped : [] }));

test('receipts: a side that does not exist is "missing" with a reason, one that refuses stays "refused"', () => {
  const r = new HandReceipts();
  r.request('right', 'wave-small', false, 'no-finger-roots');
  assert.deepEqual({ ...r.get('right') }, { pose: 'wave-small', state: 'missing', serial: 1, reason: 'no-finger-roots' });
  r.request('left', 'cheek', false);
  assert.equal(r.get('left')?.state, 'refused');
  assert.equal(r.get('left')?.reason, undefined);
  r.request('right', 'wave-small', false, 'no-finger-roots');
  assert.equal(r.get('right')?.serial, 1, 'the same asked pose keeps its receipt');
  r.request('right', null, false);
  r.request('right', 'wave-small', false, 'no-finger-roots');
  assert.equal(r.get('right')?.serial, 3, 'serial is shared across sides: left took 2');
});

for (const kind of ['none', 'partial'] as const) test(`${kind}: a request on a hand with no side reports missing and writes no bone`, async () => {
  const { mesh, model } = await body(kind);
  const reach = new ArmReach(mesh, model);
  assert.deepEqual(armAbilityOf(reach).right, []);
  assert.equal(reach.receipts.get('right'), null, 'nothing asked, no receipt');
  for (const pose of ['wave-small', 'wave-big', 'cheek', 'vsign'] as const) {
    reach.set({ left: null, right: { pose, weight: 1, wave: 0.5 } });
    reach.advance(1 / 30);
    const receipt = reach.receipts.get('right');
    assert.equal(receipt?.state, 'missing', pose);
    assert.equal(receipt?.reason, kind === 'none' ? 'no-finger-roots' : 'finger-roots-incomplete');
    mesh.updateMatrixWorld(true);
    const written: string[] = [];
    reach.apply(b => written.push(b.name));
    assert.deepEqual(written, [], pose);
  }
  assert.equal(reach.raised, 0);
});

test('a hand that exists but whose target is unsafe is refused, never missing', async () => {
  const { mesh, model } = await body('complete');
  const reach = new ArmReach(mesh, model);
  assert.ok(armAbilityOf(reach).right.includes('wave-small'));
  reach.set({ left: null, right: { pose: 'cheek', weight: 1, wave: 0 } }); // a standard VRM body has no head surface: cheek is refused
  reach.advance(1 / 30);
  assert.equal(reach.receipts.get('right')?.state, 'refused');
  assert.equal(reach.receipts.get('right')?.reason, undefined);
  reach.set({ left: null, right: { pose: 'wave-small', weight: 1, wave: 0 } });
  for (let i = 0; i < 30; i++) reach.advance(1 / 30);
  assert.notEqual(reach.receipts.get('right')?.state, 'missing');
});
