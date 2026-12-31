// I-314 in full screen: her surprise there is played by the page's own beats (the word at the head of a reply), which write the surprised face themselves. It
// has to bring her body and hands with it, as in the small window; and it keeps to her face while something else really has her arms.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { HerOutFace } from '../src/unbound/her/out-face';
import { withActs } from '../src/unbound/her';
import type { PoseTargets } from '../src/unbound/motion/generator';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { setNegativeLooksOn } from '../shared/mood';
import { sceneView } from './helpers/mood-show-scene';
import { cardOf } from '../scripts/dev/i263-hurt/scenes';
import { loadPublicGeneForTargets } from './public-gene-fixture';

afterEach(() => setNegativeLooksOn(null));
type Held = { env?: object; speech?: boolean; acts?: boolean; beatsFree?: boolean; hand?: boolean };

test('a surprised beat of the page brings her body and hands; a hand something else has stays there, and only her face says it', async () => {
  const fixture = await loadPublicGeneForTargets();
  try {
    const measured = measureWindowModel(fixture.mesh, null, true), view = sceneView(cardOf('gene'), 'calm');
    const play = (held: Held, on = true) => {
      setNegativeLooksOn(on); const face = new HerOutFace(() => 0.4); let laid!: PoseTargets, hands = 0, back = 0, most = 0;
      face.attach({ body: { head: null, heightM: 1.6, setSlotMorphs: () => {} }, mesh: fixture.mesh, profile: measured.profile, painter: measured.painter, reviewed: true, standard: false, url: 'gene' });
      const inner = { sense: null, intentIdle: null, setPoseTargets: (p: PoseTargets) => { laid = p; } } as never, body = face.wrap(inner);
      for (let i = 0; i < 30 * 4; i++) {
        const t = i / 30, up = t > 0.5 && t < 2, mine = held.hand ? { left: { pose: 'cheek', weight: 1 }, right: null } : { left: null, right: null };
        face.setMood(view); body.setPoseTargets({ ...REST_TARGETS, expr: up ? { surprise: 0.7, browUp: 0.7 } : {}, ...(up ? { hands: mine } : {}) } as never);
        face.frame(1 / 30, inner, withActs({ shown: true, adjusting: false, voiced: false, speaking: false, walking: false, nowMs: 1_000_000 + i * 33, ...held.env }, { speech: { active: held.speech !== false && up, handsFree: true }, acts: { active: held.acts === true }, beats: { active: up, handsFree: held.beatsFree !== false } }) as never);
        hands = Math.max(hands, laid.hands?.left?.pose === 'aim' ? laid.hands.left.weight ?? 0 : 0); back = Math.min(back, laid.pelvis.forward); most = Math.max(most, laid.expr?.surprise ?? 0);
      }
      face.attach(null); return { hands, back, most };
    };
    const free = play({}); assert.ok(free.hands > 0.8 && free.back < -0.012 && free.most > 0.6, JSON.stringify(free));
    for (const held of [{ env: { performing: true } }, { env: { games: true } }, { env: { asleep: true } }, { env: { walking: true } }, { acts: true }, { beatsFree: false }, { hand: true }] as Held[]) { const r = play(held); assert.ok(r.hands < 1e-3, `${JSON.stringify(held)}: ${r.hands}`); assert.ok(r.most > 0.6, 'her face still says it'); }
    const off = play({}, false); assert.ok(off.hands === 0 && Math.abs(off.back) < 0.006, `off: ${JSON.stringify(off)}`);
  } finally { fixture.close(); }
});
