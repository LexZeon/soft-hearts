// Her talk move for a reply, when the moment is not hers any more: hidden, another character, typing, the reply withdrawn. The captured clips
// had their wait for a file here (pending-wave.test.ts); a talk move begins at once, so what counts is before it, in the same breath, and midway.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTalkMovesOn } from '../shared/behaviors/talk-moves';
import { moodView, motionsStage, type MotionsStage } from './helpers/window-motions-stage';

const NOW = 10_000; // the helper's clock
const cue = (id: string, at = NOW, expiresAt = NOW + 7_500) => ({ id, intent: 'explain' as const, strength: 0.46, reason: 'test', at, expiresAt });
const plain = moodView('a', 't1', 'ka'), asked = (id: string) => ({ ...plain, gesture: cue(id) });
const state = (s: MotionsStage) => s.motions.clips!.chat.getState();
/** She is let go within a second and a third, and does not begin again whatever comes. */
function gone(s: MotionsStage, again?: () => void) {
  s.frames(80); assert.equal(state(s).active, false, 'let go');
  again?.(); s.frames(20); assert.equal(state(s).active, false, 'and not taken up again');
}
const with_ = (name: string, body: (s: MotionsStage) => void) => test(name, async () => { setTalkMovesOn(true); const s = await motionsStage(plain); try { s.frames(3); body(s); } finally { setTalkMovesOn(null); s.close(); } });

const EVENTS: Record<string, { happens(s: MotionsStage): void; back(s: MotionsStage): void }> = {
  'hidden': { happens: s => { s.env.shown = false; s.motions.notShown(); }, back: s => { s.env.shown = true; s.mood(asked('g')); } },
  'another character': { happens: s => s.mood(moodView('b', 't2', 'kb')), back: s => s.mood(asked('g')) },
  'no character': { happens: s => { s.env.view = null; s.motions.setMood(null); }, back: s => s.mood(asked('g')) },
  'typing': { happens: s => { s.env.typing = true; s.motions.gatesChanged(true, true); }, back: s => { s.env.typing = false; s.motions.gatesChanged(false, false); s.mood(asked('g')); } },
  'withdrawn': { happens: s => s.mood(plain), back: s => s.mood(asked('g')) },
};
for (const [name, event] of Object.entries(EVENTS)) {
  with_(`${name}, before her gesture's first frame: she never lifts a hand, and not when it is over either`, s => {
    s.mood(asked('g')); assert.equal(state(s).id, 'g', 'it was hers');
    const rest = s.motions.clips!.chat.moves; event.happens(s); s.motions.frame();
    let most = 0; for (let i = 0; i < 80; i++) { s.frames(1); most = Math.max(most, rest.getState().weight); }
    assert.ok(most < 0.02, `${most}`); gone(s, () => event.back(s));
  });
  with_(`${name}, midway: her hand goes home, and the same gesture does not come back`, s => {
    s.mood(asked('g')); s.frames(80); assert.ok(state(s).weight > 0.95);
    event.happens(s); s.frames(1);
    if (name === 'hidden') assert.equal(state(s).active, false, 'nothing is on screen: at once'); else assert.ok(state(s).weight > 0.9, 'on screen: never a cut');
    gone(s, () => event.back(s));
  });
  if (name !== 'withdrawn') with_(`${name} already when the reply asks for it: dropped, not kept for later`, s => {
    event.happens(s); s.motions.setMood(asked('g')); assert.equal(state(s).active, false);
    if (name === 'typing' || name === 'hidden') { event.back(s); s.frames(5); assert.equal(state(s).active, false); }
  });
}
with_('too late for its reply, or past its time: not made', s => {
  s.mood({ ...plain, gesture: cue('late', NOW - 1_600) }); assert.equal(state(s).active, false);
  s.mood({ ...plain, gesture: cue('over', NOW - 500, NOW - 1) }); assert.equal(state(s).active, false);
});
with_('one leaves and another comes in the same mood view: the new one is made to its end', s => {
  s.mood(asked('g')); s.frames(60);
  s.mood({ ...moodView('a', 't2', 'ka'), gesture: cue('h') }); s.frames(80);
  assert.equal(state(s).id, 'h'); assert.ok(state(s).weight > 0.95, `${state(s).weight}`);
});
