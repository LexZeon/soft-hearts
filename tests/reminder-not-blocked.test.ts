import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { MomentHost } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';

/** A reminder the user asked for must not stand behind one of her own waiting moments (T-1513, T-1516). */
async function setup(opts: { typing?: () => boolean } = {}) {
  const start = Date.UTC(2026, 0, 3, 12);
  const w = { s: 0, accepted: '', asks: [] as string[], typing: false };
  const clock = () => start + w.s * 1000;
  const characterId = () => 'sample';
  const store = new AlarmStore(() => join(tmpdir(), randomUUID()), async () => {});
  await store.load();
  const alarms = new HerAlarms({ store, characterId, clock, on: () => true });
  const host: MomentHost = new MomentHost({
    clock, characterId, localMinute: () => 840, state: new MomentStateStore(() => null), alarms, reminders: store,
    enabled: () => true, typing: opts.typing ?? (() => w.typing), call: () => false, asleep: () => false, visible: () => true,
    presence: () => null, idleSeconds: () => 5, lastInteractionAt: () => start, nightKey: () => '', restUsed: () => false,
    unbound: () => ({ unbound: true, fullscreen: w.s < 180 }),
    askSpeech(mode) {
      w.asks.push(`${mode}@${w.s}`);
      // Her own interval: once the greeting spoke, 'capped' asks are refused. Promises bypass it.
      if (mode === 'capped' && w.s > 180) return false;
      w.accepted = 'cue-' + w.s;
      const claim = host.claims({ kind: 'speech', id: w.accepted });
      claim?.put('inner');
      return !!claim;
    },
  });
  return { host, store, w, start };
}

test('a waiting event alarm of hers does not hold a due reminder', async () => {
  const { host, store, w, start } = await setup();
  const alarms = (host as unknown as { ports: { alarms: HerAlarms } }).ports.alarms;
  assert.ok(alarms.takeMarkers(['alarm|on=fullscreen-back|note=event']));
  host.chatTurn('四分钟后提醒我喝水');
  assert.equal(store.waiting('sample')[0]?.dueAt, start + 240000);
  for (; w.s <= 180; w.s++) host.tick();
  assert.equal(host.view()?.kind, 'fullscreen-back');
  host.done(w.accepted, true);
  for (; w.s < 240; w.s++) host.tick();
  assert.equal(host.view()?.kind, 'her-alarm');
  assert.equal(host.view()?.phase, 'waiting');
  host.tick();
  assert.equal(host.view()?.kind, 'reminder');
  assert.equal(host.view()?.phase, 'offered');
  // She said it; her own alarm takes the slot back afterwards (nothing lost), and does not speak at the same time.
  host.done(w.accepted, true);
  assert.equal(host.view()?.kind, 'her-alarm');
  assert.equal(host.view()?.phase, 'waiting');
});

test('the reminder still waits for the real reasons (typing), then goes ahead of her alarm', async () => {
  const { host, w } = await setup();
  const alarms = (host as unknown as { ports: { alarms: HerAlarms } }).ports.alarms;
  alarms.takeMarkers(['alarm|on=fullscreen-back|note=event']);
  host.chatTurn('四分钟后提醒我喝水');
  for (; w.s <= 180; w.s++) host.tick();
  host.done(w.accepted, true);
  w.typing = true;
  for (; w.s < 300; w.s++) host.tick();
  assert.equal(w.asks.filter(a => a.startsWith('promise')).length, 0, 'nothing asked while typing');
  w.typing = false;
  for (let i = 0; i < 30 && host.view()?.phase !== 'offered'; i++, w.s++) host.tick();
  assert.equal(host.view()?.kind, 'reminder');
});

test('two things due together: one at a time, none lost', async () => {
  const { host, store, w } = await setup();
  host.chatTurn('四分钟后提醒我喝水');
  w.s = 0;
  host.chatTurn('四分钟后提醒我开窗');
  for (w.s = 0; w.s <= 180; w.s++) host.tick();
  host.done(w.accepted, true);
  const spoken: string[] = [];
  let offeredNow = 0;
  for (; w.s < 400; w.s++) {
    host.tick();
    if (host.view()?.phase === 'offered') {
      offeredNow++;
      assert.equal(offeredNow, 1, 'one offered at a time');
      spoken.push(host.view()!.kind);
      host.done(w.accepted, true);
      offeredNow = 0;
    }
  }
  assert.equal(spoken.filter(k => k === 'reminder').length, 2);
  assert.equal(store.waiting('sample').length, 0);
});

test('a reminder cancelled while her moment is parked leaves her moment alone', async () => {
  const { host, w } = await setup();
  const alarms = (host as unknown as { ports: { alarms: HerAlarms } }).ports.alarms;
  alarms.takeMarkers(['alarm|on=fullscreen-back|note=event']);
  host.chatTurn('四分钟后提醒我喝水');
  for (; w.s <= 180; w.s++) host.tick();
  host.done(w.accepted, true);
  w.typing = true;
  for (; w.s < 245; w.s++) host.tick();
  assert.equal(host.view()?.kind, 'reminder');
  host.chatTurn('不用提醒了');
  assert.equal(host.view()?.kind, 'her-alarm');
});
