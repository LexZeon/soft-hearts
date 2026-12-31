// Review c625, second look at the hurt (I-263): harsh lines, letdowns, coaxing, a struggling user, restarts and the switch, in any order, on
// cards of different baselines. What c623 and c625 settled has to hold together: put away, it does not come back by itself; what comes next is
// its own; one that shows adds up; coaxing always gets there; switched off there is nothing of it. Made-up events, a seeded generator.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { advanceMood, applyMoodEvent, createMoodState, getMoodSnapshot, restoreMoodState, serializeMoodState, DEFAULT_MOOD_PARAMETERS as P,
  type MoodContext, type MoodEvent, type MoodParameters, type MoodState, type MoodValues } from '../shared/foundation/mood';
import { HURT_KNOBS, hurtDepth, setHurtFeelings } from '../shared/foundation/mood-hurt';

after(() => setHurtFeelings(false));
const T0 = 1_000_000_000_000, S = 1_000, MIN = 60 * S;
const random = (seed: number) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const without = (state: MoodState): MoodState => { const { hurt: _gone, ...rest } = state; return rest; };
const DELTAS: Record<string, Partial<MoodValues>> = { offense: { D: -6, O: -6, E: -6, N: 6, C: 6 }, disappointment: { D: -6, O: -4, E: -2, C: 3 }, support: { D: 3, O: 6, E: 4, C: -4 }, positive: { D: 5, O: 3 }, neutral: {}, concern: { N: 3, C: 3 } };

test('any order of harsh lines, letdowns, coaxing, a struggling user, restarts and the switch', () => {
  let away = 0, again = 0, added = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const next = random(seed), pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    const baseline = pick([30, 50, 70]), p: MoodParameters = { ...P, evidence: { ...P.evidence, level: pick([0.8, 1, 1.5]) }, sensitivity: { ...P.sensitivity, C: pick([0.6, 1, 2]) }, baseline: { D: baseline, O: baseline, E: baseline, N: baseline, C: baseline } };
    setHurtFeelings(true);
    let state = createMoodState(T0, p), now = T0, on = true, serial = 0;
    /** Nothing hurtful since it was put away (or since the switch went off): it may not show. */
    let quiet = true;
    const apply = (from: MoodState, event: MoodEvent) => applyMoodEvent(from, event, now, p);
    for (let step = 0; step < 60; step++) {
      const at = `seed ${seed} step ${step}`;
      now += pick([1 * S, 5 * S, 31 * S, 2 * MIN, 10 * MIN, 50 * MIN]);
      const before = hurtDepth(state.hurt, now, p), roll = next();
      if (roll < 0.62) {
        const context = pick(['offense', 'offense', 'disappointment', 'disappointment', 'support', 'positive', 'neutral', 'concern', 'concern'] as const) as MoodContext, id = `m${++serial}`, reason = `第${serial}句`;
        state = apply(state, { type: 'chat', id, reason: '收到用户聊天' });
        now += 2 * S;
        const old = state.hurt, was = hurtDepth(old, now, p), delta = Object.fromEntries(Object.entries(DELTAS[context]!).map(([k, v]) => [k, (v as number) * pick([0.3, 1])])), event: MoodEvent = { type: 'appraisal', id: `a${serial}`, responseTo: id, delta, context, reason };
        const after = apply(state, event);
        if (on && (context === 'offense' || context === 'disappointment')) {
          if (old?.putAway || was === 0) {
            const fresh = apply(without(state), event).hurt; // as if there had never been an old one
            if (fresh) { assert.deepEqual(after.hurt, fresh, `${at}: the new one is its own`); if (old?.putAway && was > 0) again++; quiet = false; }
          } else {
            assert.ok(after.hurt!.depth >= was, `${at}: one that was not put away adds up`); assert.equal(after.hurt!.since, was >= HURT_KNOBS.show ? old!.since : now, at);
            assert.equal(after.hurt!.kind, old!.kind === 'cross' || context === 'offense' ? 'cross' : 'sad', at); added++; quiet = false;
          }
        } else if (on && context === 'concern') { quiet = true; if (after.hurt) { assert.equal(after.hurt.putAway, true, at); away++; } }
        else assert.ok(hurtDepth(after.hurt, now, p) <= was + 1e-9, `${at}: ${context} never deepens it`);
        state = after;
      } else if (roll < 0.74) state = apply(state, { type: 'rua', id: `r${++serial}`, effectiveMs: 200 + next() * 4_500 });
      else if (roll < 0.80) state = apply(state, { type: 'food', id: `f${++serial}` } as MoodEvent);
      else if (roll < 0.90) {
        const saved = JSON.stringify(serializeMoodState(state));
        if (!on) assert.doesNotMatch(saved, /hurt|putAway/u, at);
        const put = state.hurt?.putAway; state = restoreMoodState(JSON.parse(saved), now, p);
        assert.equal(state.hurt?.putAway, on ? put : undefined, `${at}: a restart changes neither`);
      } else if (roll < 0.95) { on = !on; setHurtFeelings(on); if (!on) { assert.equal(getMoodSnapshot(state, now, p).hurt, undefined, at); state = apply(state, { type: 'chat', id: `m${++serial}`, reason: '收到用户聊天' }); assert.equal(state.hurt, undefined, at); quiet = true; } }
      else state = advanceMood(state, now, { online: true }, p);
      const depth = hurtDepth(state.hurt, now, p);
      if (quiet) assert.ok(depth < HURT_KNOBS.show, `${at}: put away, it is back by itself (${before} → ${depth})`);
      for (const later of [0, 31 * S, 3 * MIN]) {
        const shown = getMoodSnapshot(advanceMood(state, now + later, { online: true }, p), now + later, p).hurt;
        if (quiet || !on) assert.equal(shown, undefined, `${at}, ${later} ms on`); else if (later && depth >= HURT_KNOBS.show && hurtDepth(state.hurt, now + later, p) >= HURT_KNOBS.show) assert.ok(shown, `${at}: it shows`);
      }
      if (step % 10 === 9 && state.hurt && on) { // from anywhere, kind words get there, and once there it stays
        let coaxed: MoodState = state, when: number = now, lines = 0;
        while (hurtDepth(coaxed.hurt, when, p) >= HURT_KNOBS.show) { assert.ok(++lines <= 14, `${at}: cannot be coaxed`); when += 5 * S; coaxed = applyMoodEvent(applyMoodEvent(coaxed, { type: 'chat', id: `k${step}-${lines}`, reason: '收到用户聊天' }, when, p), { type: 'appraisal', id: `kk${step}-${lines}`, responseTo: `k${step}-${lines}`, delta: DELTAS.support!, context: 'support', reason: '哄她' }, when, p); }
        assert.equal(getMoodSnapshot(coaxed, when, p).hurt, undefined, at);
      }
    }
  }
  assert.ok(away > 400 && again > 150 && added > 800, `the orders meet (${away}, ${again}, ${added})`);
});
