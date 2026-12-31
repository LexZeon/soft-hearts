// I-312 in full screen: while a motion of hers, a game or her sleep has her body, her wish keeps to her face and head: no hips, shoulders or hands on top.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { HerOutFace } from '../src/unbound/her/out-face';
import { withActs } from '../src/unbound/her';
import type { PoseTargets } from '../src/unbound/motion/generator';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { setWantsYou } from '../shared/foundation/mood-wants';
import { wantsScene } from '../scripts/dev/wants-you/scenes';
import { loadPublicGeneForTargets } from './public-gene-fixture';

afterEach(() => setWantsYou(null));

test('her own motion, her hands as she talks, a turn, the opening beat, a game or her sleep has her body: her wish shows in her face and head only', async () => {
  const fixture = await loadPublicGeneForTargets();
  try {
    const measured = measureWindowModel(fixture.mesh, null, true);
    for (const held of ['none', 'performing', 'games', 'asleep', 'speech', 'acts', 'beats'] as const) {
      const face = new HerOutFace(() => 0.4), scene = wantsScene('gene', 'jealous'); let laid!: PoseTargets;
      face.attach({ body: { head: null, heightM: 1.6, setSlotMorphs: () => {} }, mesh: fixture.mesh, profile: measured.profile, painter: measured.painter, reviewed: true, standard: false, url: 'gene' });
      const inner = { sense: null, intentIdle: null, setPoseTargets: (p: PoseTargets) => { laid = p; } } as never;
      for (let i = 0; i < 30 * 4; i++) { face.setMood(scene.view(i / 30)); face.frame(1 / 30, inner, withActs({ shown: true, adjusting: false, voiced: false, speaking: false, walking: false, nowMs: 1_000_000 + i * 33, [held]: true }, { speech: { active: held === 'speech' }, acts: { active: held === 'acts' }, beats: { active: held === 'beats' } })); }
      const limbs = [laid.handsPair?.side, laid.handsPair?.up, laid.hips?.roll, laid.shoulders?.up, laid.pelvis?.lateral].map(v => Math.abs(v ?? 0));
      assert.ok(face.wants, `${held}: she is jealous`); assert.ok(Math.abs(laid.head.roll) + Math.abs(laid.head.pitch) > 0.02, `${held}: her head says it`);
      if (held === 'none') assert.ok(Math.max(...limbs) > 0.01, 'her body too'); else assert.ok(Math.max(...limbs) < 1e-3, `${held}: ${limbs}`);
      face.attach(null);
    }
  } finally { fixture.close(); }
});
