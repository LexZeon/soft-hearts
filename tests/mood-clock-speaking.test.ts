// Past her mood: what stands between her chance to speak and a line of hers also reads a clock (the inner loop and the speech
// gate keep a high mark of it). The computer's clock put back must not leave them on an hour that will not come for a day.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MoodHost } from '../electron/mood/mood';
import { InnerLoop } from '../electron/initiative/inner-loop/inner-loop';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';

const SECOND = 1_000, MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, T0 = 1_800_000_000_000;
const flush = () => new Promise<void>(resolve => setImmediate(resolve));

async function world(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-mood-clock-speak-'));
  let wall = T0, up = 5 * HOUR, asked = 0;
  const mood = new MoodHost(directory, () => {}, () => wall, { uptimeMs: () => up,
    fatigueClock: { monotonicMs: () => up, wallMs: () => wall, localMinute: () => 14 * 60 } });
  await mood.load(); mood.activate('gene');
  const gate = new ProactiveSpeechGate(() => wall); gate.setScope('scope');
  const loop = new InnerLoop({
    gate, clock: () => wall, enabled: () => true, canStart: () => true, current: () => true,
    scope: () => ({ characterId: 'gene', gateScope: 'scope' }), parameters: () => mood.get().parameters,
    quiet: () => ({ asleep: false, drowsy: false, night: false, quiet: false }), prompt: () => 'prompt',
    decide: async () => { asked++; return { text: '{"action":"none"}' }; },
    realize: () => {}, releaseSpeech: claim => { mood.releaseSpeech({ id: claim.id, at: claim.at }, claim.characterId); },
    offer: () => {}, present: async () => true, presentationCurrent: () => true, archive: async () => {},
  });
  mood.onClockMoved(gate, loop); // as electron/wiring/mood-wiring.ts attachMood does
  t.after(async () => { loop.dispose(); gate.dispose(); await mood.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); });
  const seen = new Set<string>();
  return { mood, gate, get wall() { return wall; }, get asked() { return asked; }, set(by: number) { wall += by; },
    chat() { mood.event({ type: 'chat', id: 'hello', context: 'support', delta: { D: 10, O: 15 } }); },
    /** The app running: a tick a second, each speech chance handed to the inner loop. */
    async live(ms: number) {
      for (let passed = 0; passed < ms; passed += SECOND) {
        wall += SECOND; up += SECOND;
        mood.tick(true); gate.setScope('scope'); loop.sweep();
        const cue = mood.get().snapshot.cue;
        if (cue?.kind === 'speech' && !seen.has(cue.id)) { seen.add(cue.id); loop.offerOpportunity(cue); await flush(); await flush(); }
      }
    } };
}

for (const [name, moves] of [['nobody touched the clock', []], ['put back an hour', [-HOUR]], ['put back a day', [-DAY]], ['put ahead a day and set right again', [DAY, -DAY]]] as const) {
  test(`${name}: she is still asked whether she wants to say something, as often as on any day`, async t => {
    const w = await world(t); w.chat();
    for (let i = 0; i < 180 && !w.asked; i++) await w.live(MINUTE); // her wait is drawn anew each time
    const before = w.asked;
    assert.ok(before >= 1, 'she was asked before the clock was touched');
    for (const by of moves) { w.set(by); await w.live(MINUTE); }
    await w.live(100 * MINUTE);
    assert.ok(w.asked >= before + 2, `asked ${w.asked - before} times in the 100 minutes after`);
  });
}

test('a line from something else (a memorial, a comment) may start right after the clock went back', async t => {
  const w = await world(t); await w.live(MINUTE);
  w.set(-DAY); w.mood.get();
  const lease = w.gate.tryAcquire({ scope: 'scope', opportunityId: 'memorial-1', expiresAt: w.wall + 40_000 }, 'memorial');
  assert.ok(lease, 'the gate reads the hour the clock shows now');
  lease.cancel();
});
