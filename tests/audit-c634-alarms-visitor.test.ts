/**
 * Second look at "who sits there before she speaks first" (docs/claude/2026-12-25-audit-c642-643-alarms.md, 复查): a visitor must neither cost the
 * user a reminder nor set off anything of hers, and the second ways in (the screen fallback) look too. Made-up lines only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MomentHost, type MomentHostPorts } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { StageAlarms } from '../electron/initiative/moments/stage-alarms';
import { OpeningHost } from '../electron/brain/opening-host';
import { DEFAULT_MOOD_PARAMETERS, type MoodCue } from '../shared/foundation/mood';
import type { PresenceView } from '../shared/senses';

const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = () => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-c634v-')); temps.push(dir); return dir; };
const MIN = 60_000, NOW = new Date(2026, 11, 24, 14, 0).getTime();

/** `answer`: whether the line she was asked for comes out (she may choose to say nothing). */
function moments(over: Partial<MomentHostPorts> = {}) {
  const dir = temp(), w = { now: NOW, visitor: false, answer: (): boolean => true, later: null as ((id: string) => void) | null, lines: [] as string[], cues: 0 };
  const reminders = new ReminderStore(() => path.join(dir, 'reminders.json'));
  let host!: MomentHost;
  host = new MomentHost({ characterId: () => 'gene', localMinute: () => 14 * 60, enabled: () => true, typing: () => false, call: () => false, asleep: () => false,
    visible: () => true, presence: () => null, idleSeconds: () => 5, lastInteractionAt: () => null, nightKey: () => '', restUsed: () => true,
    state: new MomentStateStore(() => null), reminders, clock: () => w.now, visitor: () => w.visitor,
    askSpeech: () => {
      const id = `cue${++w.cues}`, claim = host.claims({ id, kind: 'speech' });
      if (claim) { claim.put('inner'); w.lines.push(host.promptLine('gene')); if (w.later) w.later(id); else host.done(id, w.answer()); }
      return true;
    },
    ...over });
  return { host, reminders, w };
}

test('she says nothing to the visitor when the reminder rings: it is still the user\'s, not used up', async () => {
  const { host, reminders, w } = moments();
  await reminders.load();
  const item = reminders.add('gene', { dueAt: NOW + MIN, what: '去医院复查', guessed: false }, NOW)!;
  w.visitor = true; w.answer = () => false; w.now = NOW + 2 * MIN;
  for (let i = 0; i < 40; i++) { host.tick(); w.now += MIN; }
  assert.equal(w.lines.length, 1, 'rung once, whatever she did with it');
  assert.equal(reminders.stateOf(item.id), 'due');
  w.visitor = false; w.answer = () => true;
  host.tick();
  assert.match(w.lines.at(-1)!, /去医院复查/u);
  assert.equal(reminders.stateOf(item.id), 'fired');
  await reminders.flush();
});

test('someone sits down while the line with the words is being thought of, again and again: no try is spent', async () => {
  const { host, reminders, w } = moments();
  await reminders.load();
  const item = reminders.add('gene', { dueAt: NOW + MIN, what: '交房租', guessed: false }, NOW)!;
  // Each time: asked as the user, and by the time it would show someone else is there (the app drops the line: done comes after the ask, as in the app).
  let cue = '';
  w.later = id => { cue = id; };
  for (let i = 0; i < 6; i++) { w.visitor = false; w.now += 10 * MIN; host.tick(); assert.ok(cue, 'asked'); w.visitor = true; host.done(cue, false); cue = ''; }
  assert.equal(reminders.stateOf(item.id), 'due');
  await reminders.flush();
});

test('a visitor\'s coming back, hug and long sitting do not set off what she waits to hear from the user', async () => {
  const store = new AlarmStore(() => path.join(temp(), 'reminders.json'));
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => 'gene', on: () => true, clock: () => NOW });
  let presence: PresenceView | null = null;
  const notes: { kind: string }[] = [];
  const { host, w } = moments({ alarms, closeMoments: () => notes, presence: () => presence });
  const ids = (['back', 'hug', 'sitting'] as const).map(on => store.addHer('gene', { at: null, on, talk: null, note: on }, NOW)!.id);
  w.visitor = true;
  host.tick();
  presence = { presence: 'back', interrupt: 'yes', awayMinutes: 90 } as unknown as PresenceView; notes.push({ kind: 'hug' });
  for (let i = 0; i < 200; i++) { w.now += MIN; host.tick(); presence = null; }
  w.visitor = false;
  for (let i = 0; i < 3; i++) { w.now += MIN; host.tick(); }
  assert.deepEqual(w.lines, []);
  assert.equal(ids.length, 3);
  await store.flush();
});

test('on stage: her alarm cut off because someone else sat down costs no try', async () => {
  const store = new AlarmStore(() => path.join(temp(), 'reminders.json'));
  await store.load();
  const alarms = new HerAlarms({ store, characterId: () => 'gene', stage: () => ['gene', 'mumi'], on: () => true, clock: () => NOW });
  const item = store.addHer('mumi', { at: NOW, on: null, talk: null, note: '汤' }, NOW - MIN)!;
  let asked = 0, there = false;
  const stage = new StageAlarms(alarms, async () => { asked++; there = true; return 'busy'; });
  for (let i = 0; i < 8; i++) {
    there = false;
    const at = NOW + i * 60 * MIN / 4;
    stage.tick(at, () => there ? 'away' : null);
    for (let turn = 0; turn < 5; turn++) await new Promise(resolve => setImmediate(resolve));
  }
  assert.ok(asked > 3, 'she is asked again after each sitting');
  assert.equal(store.stateOf(item.id), 'due');
  await store.flush();
});

test('the screen line could not be made and someone else is there by then: the second pick is not said', () => {
  let visitor = false;
  const offered: string[] = [], released: string[] = [];
  const opening = new OpeningHost({ loop: { claims: () => false, asleep: () => false, silence: () => {}, quietNow: () => ({ quiet: false }), restReminderDue: () => false,
    canTake: () => true, offerOpportunity: (cue: MoodCue) => { offered.push(cue.id); return true; } } as never, innerOn: () => true, developerMode: () => false, clock: () => NOW,
    releaseSpeech: cue => { released.push(cue.id); }, random: () => 0, visitor: () => visitor });
  const character = { characterId: 'gene', snapshot: { primary: 'calm' } as never, parameters: DEFAULT_MOOD_PARAMETERS };
  // Find an opening where she picks the screen.
  let owner: unknown = null, id = '';
  for (let i = 0; i < 40 && owner !== 'vision'; i++) {
    let n = 0;
    const picking = new OpeningHost({ loop: { claims: () => false, asleep: () => false, silence: () => {}, quietNow: () => ({ quiet: false }), restReminderDue: () => false,
      canTake: () => true, offerOpportunity: (cue: MoodCue) => { offered.push(cue.id); return true; } } as never, innerOn: () => true, developerMode: () => false, clock: () => NOW,
      releaseSpeech: cue => { released.push(cue.id); }, random: () => (n++, i / 40), visitor: () => visitor });
    id = `s${i}`;
    owner = picking.claim({ id, kind: 'speech', at: NOW, until: NOW + 3000 } as MoodCue, { vision: () => true }, character);
    if (owner === 'vision') {
      offered.length = 0; released.length = 0; visitor = true;
      picking.unable(id, 'capture');
      assert.deepEqual(offered, []);
      assert.deepEqual(released, [id]);
    }
  }
  assert.equal(owner, 'vision', 'the screen was picked at least once');
  assert.ok(opening);
});
