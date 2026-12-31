/**
 * Everything on at once (docs/claude/2026-12-24-twelve-together.md), the talking side: her hidden marks in any brackets, a reply that is only
 * marks, what can be agreed out loud, an alarm asked for inside a quiet, a knock in a quiet or with recording off, and a turn that failed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HIDDEN_MARK_WORDS } from '../shared/behaviors/speech-beats/hidden-marks';
import { filterSpeechBeats } from '../shared/behaviors/speech-beats/choose';
import { markOnlyLine } from '../shared/behaviors/speech-beats/grey-line';
import { ALARM_MARK_WORD } from '../shared/behaviors/alarms/interface';
import { EARLY_FEATURES } from '../shared/foundation/early-features';
import { CallBeats } from '../electron/voice/voice-call/beats';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { EARLY_GROUPS } from '../src/settings/early-features-panel';

const temps: string[] = [], writes: (() => Promise<unknown>)[] = []; // what is on its way to the disk arrives before its folder goes
test.after(async () => { for (const arrived of writes) await arrived(); for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = () => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-twelve-')); temps.push(dir); return dir; };
const MIN = 60_000;

test('her hidden mark written in the wrong brackets is still taken out and read; ordinary brackets stay', () => {
  for (const [open, close] of [['⟦', '⟧'], ['《', '》'], ['【', '】'], ['〖', '〗'], ['[', ']']]) {
    const { text, alarms } = filterSpeechBeats(`好。${open}quiet|on${close}`);
    assert.equal(text, '好。', open);
    assert.deepEqual(alarms, ['quiet|on'], open);
  }
  for (const word of HIDDEN_MARK_WORDS) assert.deepEqual(filterSpeechBeats(`嗯。⟦${word}⟧`).alarms, [word]);
  for (const words of ['《Quiet》', '【quiet】', '[note] 一下', '[content warning]']) assert.equal(filterSpeechBeats(words).text, words);
  assert.ok((HIDDEN_MARK_WORDS as readonly string[]).includes(ALARM_MARK_WORD));
});

test('a reply that is only marks leaves a grey line saying what she did', () => {
  assert.equal(markOnlyLine([]), '');
  assert.equal(markOnlyLine(['half-five']), '（想伸手等你碰一下）');
  assert.equal(markOnlyLine(['quiet|on']), '（安安静静陪着你）');
  assert.equal(markOnlyLine(['signal|x']), '（记在心里了）');
});

test('in a call or push-to-talk: she gets what can be agreed out loud, her marks are handed on, and the line comes back', () => {
  for (const call of [true, false]) {
    const seen: string[][] = [], sent: unknown[] = [];
    const beats = new CallBeats({ enabled: () => false, record() {}, agreements: () => '可以约安静', marked: bodies => { seen.push([...bodies]); return '（好）'; },
      begin: () => { const filter = filterSpeechBeats('好。⟪quiet|on⟫'); return { sentence: () => '', input: push => push, end() {}, shown() {}, cancel() {},
        alarmMarkers: () => filter.alarms ?? [], complete: () => ({ beats: [], performanceOnly: false, line: '', history: null }) }; } }, call, event => sent.push(event));
    assert.match(beats.sentence(), /可以约安静/u);
    let shown = '';
    const input = beats.input((_type, text) => { shown += text; });
    input('delta', '好。⟪quiet|on⟫'); beats.end((_type, text) => { shown += text; });
    beats.complete('好。', {}, null);
    if (!call) assert.equal(shown, '好。');
    assert.deepEqual(seen, [['quiet|on']], String(call));
    assert.deepEqual(sent, [{ note: '（好）' }]);
  }
});

// I-309: the moments host keeps no agreed quiet of its own any more (nothing to set an alarm "inside"): every alarm of hers rings at its time.
test('an alarm of hers rings at its time, whenever it was set, and counts as her own, not as what the user asked for', async () => {
  let now = new Date(2026, 10, 22, 14, 0).getTime();
  const dir = temp(), store = new AlarmStore(() => path.join(dir, 'reminders.json')), rows: MomentJournalRow[] = [], asks: string[] = [];
  const alarms = new HerAlarms({ store, characterId: () => 'gene', on: () => true, clock: () => now, journal: row => { rows.push(row); } });
  const ports: MomentHostPorts = {
    clock: () => now, random: () => 0, createId: () => 'm1', characterId: () => 'gene', localMinute: () => 14 * 60, enabled: () => true, typing: () => false, call: () => false,
    asleep: () => false, visible: () => true, presence: () => null, idleSeconds: () => 1, lastInteractionAt: () => now - 60 * MIN, nightKey: () => '2026-11-22', restUsed: () => false,
    state: new MomentStateStore(() => path.join(dir, 'moments.json')), reminders: store, alarms, closeMoments: () => [], watching: () => false, screen: () => null,
    askSpeech: mode => { asks.push(mode); return true; },
    journal: row => { rows.push(row); },
  };
  const host = new MomentHost(ports);
  writes.push(() => store.settled()); writes.push(() => host.flushNight());
  await ports.state.load(); await store.load();
  alarms.takeMarkers(['alarm|in=30m|note=到点了告诉你']);
  host.tick(); assert.deepEqual(asks, [], 'not yet');
  now += 31 * MIN;
  host.tick();
  assert.deepEqual(asks, ['capped'], 'her own: with the usual spacing, not the way of a reminder the user asked for');
});

test('the early features panel puts every row in a group, once', () => {
  const ids = EARLY_GROUPS.flatMap(group => group.ids);
  assert.deepEqual([...ids].sort(), EARLY_FEATURES.map(item => item.id).sort());
});
