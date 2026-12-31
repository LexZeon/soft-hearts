/**
 * Moments that were lost or said wrongly (read-only audit 2026-12-26): the first meeting of the day after a call that did not work, the line
 * told to someone else on stage about who will say a reminder, and two lines in a row on a short return. Made-up lines only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { eveningNightKey } from '../shared/behaviors/moments/bedtime';
import { MOMENT_KNOBS } from '../shared/behaviors/moments/knobs';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { plainReminderLine } from '../shared/behaviors/moments/plain-reminder';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { OpeningHost } from '../electron/brain/opening-host';
import { FixedOpeningChoice } from '../shared/behaviors/opening-choice/fake';
import { DEFAULT_MOOD_PARAMETERS, createMoodState, getMoodSnapshot, type MoodCue } from '../shared/foundation/mood';
import type { MoodView } from '../shared/mood/mood-runtime';
import type { PresenceView } from '../shared/senses';

const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = () => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-lost-')); temps.push(dir); return dir; };
const local = (d: number, h: number, mi = 0) => new Date(2026, 10, d, h, mi).getTime();
const minuteOf = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
const MIN = 60_000;

function rig(now: number, extra: Partial<MomentHostPorts> = {}) {
  const dir = temp();
  const state = { now, character: 'gene', presence: null as PresenceView | null, lastInteractionAt: now - 9 * 60 * MIN, speechFreeAt: 0 };
  const cues: string[] = [], journal: MomentJournalRow[] = [];
  let serial = 0;
  const ports: MomentHostPorts = {
    clock: () => state.now, random: () => 0, createId: () => `m${++serial}`, characterId: () => state.character, localMinute: minuteOf,
    enabled: () => true, typing: () => false, call: () => false, asleep: () => false, visible: () => true, presence: () => state.presence,
    idleSeconds: () => 5, lastInteractionAt: () => state.lastInteractionAt, nightKey: n => eveningNightKey(n, minuteOf(n)), restUsed: () => false,
    state: new MomentStateStore(() => path.join(dir, 'moments-state.json')),
    reminders: new ReminderStore(() => path.join(dir, 'reminders.json'), undefined, undefined, () => `r${++serial}`),
    // The mood clock: a cue only when its speech interval has passed (`speechFreeAt`); the opening choice claims it within the same call.
    askSpeech: mode => {
      if (mode !== 'promise' && state.now < state.speechFreeAt) return false;
      const cue = { id: `cue${cues.length + 1}`, kind: 'speech' };
      const claim = host.claims(cue);
      if (claim) { cues.push(cue.id); claim.put('inner'); }
      return true;
    },
    journal: row => { journal.push(row); },
    ...extra,
  };
  const host = new MomentHost(ports);
  const ready = async () => { await ports.state.load(); await ports.reminders!.load(); };
  const run = (minutes: number) => { for (let i = 0; i < minutes * 4; i++) { state.now += 15_000; host.tick(); } };
  return { host, ports, state, cues, journal, ready, run, dir };
}

test('first meeting of the day: a call that did not work is asked again after a few minutes, a limited number of times', async () => {
  const r = rig(local(22, 8));
  await r.ready();
  r.host.tick();
  assert.equal(r.host.view()?.kind, 'first-today');
  r.host.done('cue1', false); // no network / timeout: nobody was asked
  r.run(MOMENT_KNOBS.firstToday.retryMinutes + 1);
  assert.equal(r.cues.length, 2, 'asked again');
  assert.equal(r.host.view()?.kind, 'first-today');
  assert.match(r.host.promptLine('gene'), /今天第一次见/u);
  r.host.done('cue2', false);
  r.run(MOMENT_KNOBS.firstToday.retryMinutes + 1);
  assert.equal(r.cues.length, 3);
  r.host.done('cue3', false);
  r.run(3 * 60);
  assert.equal(r.cues.length, MOMENT_KNOBS.firstToday.tries, 'no more after the tries');
  assert.deepEqual(r.journal.filter(row => row.kind === 'first-today'), [{ characterId: 'gene', kind: 'first-today', outcome: 'quiet', why: 'ask-failed' }], 'one line');
});

test('first meeting of the day: her own silence, and the user beginning first, end it for the day', async () => {
  const silent = rig(local(22, 8));
  await silent.ready();
  silent.host.tick(); silent.host.silent('cue1'); silent.host.done('cue1', false);
  silent.run(120);
  assert.equal(silent.cues.length, 1, 'she chose to say nothing');
  const cut = rig(local(22, 8));
  await cut.ready();
  cut.host.tick(); cut.host.done('cue1', false, undefined, true);
  cut.run(120);
  assert.equal(cut.cues.length, 1, 'the user took the turn');
  const spoke = rig(local(22, 8));
  await spoke.ready();
  spoke.host.tick(); spoke.host.done('cue1', false);
  spoke.state.now += MIN; spoke.state.lastInteractionAt = spoke.state.now; // the user said something meanwhile
  spoke.run(120);
  assert.equal(spoke.cues.length, 1, 'it is no longer the first meeting');
});

test('first meeting of the day: waits for her speech interval without holding the slot, and is given up in the end', async () => {
  const r = rig(local(22, 8));
  await r.ready();
  r.host.tick(); r.host.done('cue1', false);
  r.state.speechFreeAt = r.state.now + 30 * MIN; // the failed try keeps her speech cooldown
  r.run(20);
  assert.equal(r.host.view(), null, 'nothing is in hand while it waits');
  assert.equal(r.cues.length, 1);
  r.run(11);
  assert.equal(r.cues.length, 2, 'asked once the interval passed');
  const never = rig(local(22, 8));
  await never.ready();
  never.host.tick(); never.host.done('cue1', false);
  never.state.speechFreeAt = Infinity;
  never.run(MOMENT_KNOBS.firstToday.againMinutes + 5);
  never.state.speechFreeAt = 0; never.run(30);
  assert.equal(never.cues.length, 1);
  assert.deepEqual(never.journal.at(-1), { characterId: 'gene', kind: 'first-today', outcome: 'quiet', why: 'ask-failed' });
});

test('a reminder asked of someone else on stage: she is told who will say it, not that she will', async () => {
  const r = rig(local(22, 14), { deskName: () => 'Gene' });
  await r.ready();
  const line = r.host.chatTurn('十分钟后提醒我关火', false, 'hana');
  assert.doesNotMatch(line, /现在是你/u);
  assert.match(line, /Gene/u);
  assert.match(r.host.chatTurn('十分钟后提醒我喝水'), /现在是你/u);
});

test('back after a short absence with words already held: only the held ones are said', async () => {
  const state = { presence: { presence: 'away', interrupt: 'no', source: 'input' } as PresenceView };
  const offered: string[] = [];
  let opening: OpeningHost;
  const r = rig(local(22, 14), { presence: () => state.presence, heldWaiting: id => opening.held.peek(r.state.now)?.characterId === id,
    askSpeech: () => { const cue = { id: 'mcue', kind: 'speech', at: r.state.now, until: r.state.now + 3_000 } as MoodCue; opening.claim(cue, { moment: c => r.host.claims(c) }, view); return true; } });
  const view = { characterId: 'gene', snapshot: getMoodSnapshot(createMoodState(r.state.now), r.state.now), parameters: DEFAULT_MOOD_PARAMETERS } as Pick<MoodView, 'characterId' | 'snapshot' | 'parameters'>;
  opening = new OpeningHost({ innerOn: () => true, developerMode: () => false, clock: () => r.state.now, releaseSpeech: () => {}, random: () => 0,
    chooser: new FixedOpeningChoice(['mood']), presence: { view: () => state.presence, characterId: () => 'gene' },
    loop: { offerOpportunity: (_cue: unknown, focus?: string) => { offered.push(focus ?? '-'); return true; }, canTake: () => true, claims: () => false, asleep: () => false,
      silence: () => true, restReminderDue: () => false, quietNow: () => ({ asleep: false, drowsy: false, night: false, quiet: false }) } });
  await r.ready();
  // The day's first meeting is long done.
  r.ports.state.remember('first-today', '2026-11-22');
  opening.claim({ id: 'held', kind: 'speech', at: r.state.now, until: r.state.now + 3_000 } as MoodCue, {}, view);
  assert.ok(opening.held.peek(r.state.now), 'held while away');
  r.state.now += 10 * MIN;
  state.presence = { presence: 'back', interrupt: 'yes', source: 'input', awayMinutes: 10 } as PresenceView;
  for (let i = 0; i < 180; i++) { r.host.tick(); opening.tick(); r.state.now += 1_000; }
  assert.deepEqual(offered, ['mood'], 'one opening, not a welcome and then the held line');
});

test('the desk name and the held intent are wired in', () => {
  // Her own silence reaches the host, or it would be asked again as a call that did not work.
  assert.match(readFileSync(new URL('../electron/wiring/initiative-inner-loop-wiring.ts', import.meta.url), 'utf8'), /silent: claimId => moments\?\.silent\(claimId\)/u);
  const wiring = readFileSync(new URL('../electron/wiring/initiative-moments-wiring.ts', import.meta.url), 'utf8');
  assert.match(wiring, /deskName: \(\) => needs\.characterCards\?\.getActive\(\)\.name/u);
  assert.match(wiring, /heldWaiting: id => innerLoopHost\.opening\??\.held\.peek\(clock\(\)\)\?\.characterId === id/u);
});

test('another character on the desktop when a reminder comes due: that one tells it, with whom it was said to; and can take it away', async () => {
  const names: Record<string, string> = { gene: 'Gene', hana: 'Hana', one: 'One' };
  const r = rig(local(22, 14), { deskName: () => names[r.state.character]!, nameOf: id => names[id] ?? null });
  await r.ready();
  r.ports.state.remember('first-today', '2026-11-22');
  r.host.chatTurn('十分钟后提醒我关火');
  r.state.character = 'hana';
  r.run(11);
  assert.equal(r.host.view()?.kind, 'reminder', 'it rings');
  assert.match(r.host.promptLine('hana'), /对「Gene」[^]*关火/u);
  r.host.done('cue1', true);
  assert.equal(r.ports.reminders!.theUsers().length, 0, 'said once, by the one there');
  // Said to someone else on stage: that name, not the desktop one it was filed under.
  r.host.chatTurn('十分钟后提醒我喝水', false, 'one');
  r.run(11);
  assert.match(r.host.promptLine('hana'), /对「One」[^]*喝水/u);
  r.host.done('cue2', true);
  // Asked of her: no name.
  r.host.chatTurn('十分钟后提醒我浇花');
  r.run(11);
  assert.match(r.host.promptLine('hana'), /请你/u);
  assert.doesNotMatch(r.host.promptLine('hana'), /对「/u);
  r.host.done('cue3', true);
  // Another one on the desktop can take it away by the user's words.
  r.host.chatTurn('明天早上八点提醒我交报告');
  r.state.character = 'gene';
  assert.match(r.host.chatTurn('不用提醒了'), /取消了[^]*交报告/u);
  assert.equal(r.ports.reminders!.theUsers().length, 0);
});

test('whom it was said to survives a restart; the most one character can have waiting is still counted each', async () => {
  const dir = temp(), file = () => path.join(dir, 'reminders.json');
  const store = new ReminderStore(file);
  await store.load();
  for (let i = 0; i < MOMENT_KNOBS.reminder.perCharacter; i++) assert.ok(store.add('gene', { dueAt: 9_000 + i, what: `x${i}`, guessed: false, to: 'one' }, 1_000));
  assert.equal(store.add('gene', { dueAt: 9_900, what: 'over', guessed: false }, 1_000), null);
  assert.ok(store.add('hana', { dueAt: 9_900, what: 'hers', guessed: false }, 1_000), 'another has its own room');
  await store.flush();
  const again = new ReminderStore(file);
  await again.load();
  assert.equal(again.due('hana', 9_001).item?.to, 'one');
});

test('Claude out, another character on the desktop: the reminder is still said, and not as if this one had been asked', async () => {
  const names: Record<string, string> = { gene: 'Gene', hana: 'Hana', one: 'One' };
  const r = rig(local(22, 14), { nameOf: id => names[id] ?? null });
  await r.ready();
  r.ports.state.remember('first-today', '2026-11-22');
  // What the wiring hands the plain line (electron/wiring/initiative-inner-loop-wiring.ts).
  const plain = (id: string) => plainReminderLine({ promptLine: r.host.promptLine(id), waiting: r.host.reminderStore?.theUsers() ?? [], teller: id, visitor: false, now: r.state.now });
  r.host.chatTurn('十分钟后提醒我关火');
  r.state.character = 'hana';
  r.run(11);
  assert.match(plain('hana') ?? '', /关火/u);
  assert.doesNotMatch(plain('hana')!, /你让我提醒/u);
  r.host.done('cue1', true);
  r.host.chatTurn('十分钟后提醒我喝水'); // asked of the one who says it
  r.run(11);
  assert.match(plain('hana') ?? '', /你让我提醒你：[^]*喝水/u);
  const wiring = readFileSync(new URL('../electron/wiring/initiative-inner-loop-wiring.ts', import.meta.url), 'utf8');
  assert.match(wiring, /waiting: moments\?\.reminderStore\?\.theUsers\(\) \?\? \[\], teller: id,/u);
});
