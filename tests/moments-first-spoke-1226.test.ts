/**
 * The first meeting of the day waits to be asked again after a call that did not work (moments/first-again.ts). If she spoke to the user by herself
 * meanwhile (tests/initiative-gates.test.ts holds the wiring), it is no longer the first meeting: "today's first meeting" would not be true and she would greet twice. Made-up lines only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eveningNightKey } from '../shared/behaviors/moments/bedtime';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';

const temps: string[] = [], writes: (() => Promise<unknown>)[] = []; // what is on its way to the disk arrives before its folder goes
test.after(async () => { for (const arrived of writes) await arrived(); for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const minuteOf = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };

async function failedFirst() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-spoke-'));
  temps.push(dir);
  const state = { now: new Date(2026, 10, 22, 8).getTime() };
  const cues: string[] = [], journal: MomentJournalRow[] = [];
  const last = state.now - 9 * 3_600_000;
  const ports: MomentHostPorts = {
    clock: () => state.now, random: () => 0, characterId: () => 'gene', localMinute: minuteOf,
    enabled: () => true, typing: () => false, call: () => false, asleep: () => false, visible: () => true, presence: () => null,
    idleSeconds: () => 5, lastInteractionAt: () => last, nightKey: n => eveningNightKey(n, minuteOf(n)), restUsed: () => false,
    state: new MomentStateStore(() => path.join(dir, 'moments-state.json')),
    askSpeech: () => {
      const cue = { id: `cue${cues.length + 1}`, kind: 'speech' };
      const claim = host.claims(cue);
      if (claim) { cues.push(cue.id); claim.put('inner'); }
      return true;
    },
    journal: row => { journal.push(row); },
  };
  const host = new MomentHost(ports);
  writes.push(() => host.flushNight());
  await ports.state.load();
  const run = (minutes: number) => { for (let i = 0; i < minutes * 4; i++) { state.now += 15_000; host.tick(); } };
  host.tick();
  host.done('cue1', false);
  return { host, cues, journal, run };
}

test('she spoke by herself while the first meeting waited: it is not asked again', async () => {
  const r = await failedFirst();
  r.run(2);
  r.host.herSpoke('gene');
  r.run(100);
  assert.deepEqual(r.cues, ['cue1']);
  assert.deepEqual(r.journal.filter(row => row.kind === 'first-today'), [{ characterId: 'gene', kind: 'first-today', outcome: 'skipped', why: 'used' }]);
});

test('a line of hers with no named owner is the desktop one\'s; another one on stage speaking changes nothing', async () => {
  const desk = await failedFirst();
  desk.host.herSpoke();
  desk.run(100);
  assert.equal(desk.cues.length, 1);
  const other = await failedFirst();
  other.host.herSpoke('one');
  other.run(6);
  assert.equal(other.cues.length, 2);
});
