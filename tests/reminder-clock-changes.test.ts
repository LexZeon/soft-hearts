// A reminder the user set is said once, at its hour, whatever the computer's clock does meanwhile: the real moments host, reminder store, inner
// loop and speech gate on a fake clock. Every word here is made up.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { InnerLoop, type InnerLoopMessage } from '../electron/initiative/inner-loop/inner-loop';
import { ReminderAnyway } from '../electron/initiative/inner-loop/reminder-anyway';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { MomentHost, type MomentHostPorts } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { characterFilePorts } from '../electron/memory/recycle/character-files';
import { plainReminderLine } from '../shared/behaviors/moments/plain-reminder';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';

const minute = 60_000, hour = 60 * minute;
const cases = [
  'normal', 'cancel', 'call', 'away', 'speaking', 'expressions-off', 'wake', 'expiry', 'expired',
  'spring', 'fall', 'restart', 'switch', 'restore', 'restore-late', 'retry', 'exhaust',
  'forward', 'forward-restart', 'back-wait', 'back-offer', 'back-fired', 'cancel-offer',
  'back-thinking', 'thinking', 'forward-edge', 'forward-expired',
];
const oldTZ = process.env.TZ;
process.env.TZ = 'America/Los_Angeles';
after(() => { if (oldTZ === undefined) delete process.env.TZ; else process.env.TZ = oldTZ; });

for (const [index, name] of cases.entries()) test(`a reminder across what can happen to it: ${name}`, async () => {
  const seed = 500 + index;
  const dir = await mkdtemp(join(tmpdir(), 'sh-remind-clock-'));
  const start = Date.parse(name === 'spring' ? '2026-03-08T01:55:00-08:00' :
    name === 'fall' ? '2026-11-01T01:55:00-07:00' : '2026-05-04T14:00:00-07:00');
  const due = start + 10 * minute;
  const thinking = name === 'back-thinking' || name === 'thinking';
  let answer!: () => void;
  const reply = new Promise<void>(resolve => { answer = resolve; });
  let now = start, desk = 'gene', hold = '', serial = 0, random = seed;
  let host!: MomentHost, loop!: InnerLoop, store!: AlarmStore, gate!: ProactiveSpeechGate;
  const id = () => 's' + seed + '-' + ++serial;
  const offers: InnerLoopMessage[] = [], said: string[] = [], archived: string[] = [];
  let offered = 0, presented = 0, accepted = 0, failed = 0, asked = 0;
  const at = () => (now - due) / 1000;
  const recycle = () => characterFilePorts(() => dir, () => ({ reminders: store.recyclable }),
    { ids: () => ['gene', 'one', 'mumi'], persona: () => null }).reminders;

  async function boot() {
    loop?.dispose();
    gate?.dispose();
    await store?.flush();
    assert.equal(offers.length, 0);
    store = new AlarmStore(() => join(dir, 'reminders.json'), undefined, undefined, id);
    await store.load();
    gate = new ProactiveSpeechGate(() => now);
    gate.setScope('scope');
    host = new MomentHost({
      clock: () => now, characterId: () => desk, createId: id, nameOf: key => key,
      random: () => (random = (Math.imul(random, 1664525) + 1013904223) >>> 0) / 2 ** 32,
      localMinute: () => new Date(now).getHours() * 60 + new Date(now).getMinutes(),
      enabled: () => hold !== 'expressions-off', typing: () => false, call: () => hold === 'call',
      asleep: () => false, visible: () => true, idleSeconds: () => 5,
      presence: () => hold === 'away' ? { presence: 'away', interrupt: 'no', source: 'input' } as ReturnType<MomentHostPorts['presence']> : null,
      lastInteractionAt: () => now - minute, nightKey: () => 'n', restUsed: () => true,
      state: new MomentStateStore(() => null), reminders: store, journal: () => {},
      askSpeech(mode) {
        if (mode !== 'promise') return false;
        const cue = { id: id(), kind: 'speech' as const, at: now, until: now + 1000 };
        const claim = host.claims(cue);
        if (!claim) return false;
        const started = loop.offerOpportunity(cue, 'moment');
        claim.put(started ? 'inner' : 'quiet');
        return started;
      },
    });
    const plain = new ReminderAnyway({
      out: () => !thinking, clear: () => !gate.busy,
      line: teller => plainReminderLine({ promptLine: host.promptLine(teller), waiting: store.theUsers(), teller, visitor: false, now }),
    }, key => host.current(key)?.kind === 'reminder');
    loop = new InnerLoop({
      gate, clock: () => now, enabled: () => hold !== 'expressions-off', canStart: () => thinking ? !gate.busy : plain.mayStart(desk),
      current: (_, key) => !key || host.goesOn(key), holds: (_, key) => !key || host.stands(key),
      scope: () => ({ characterId: desk, gateScope: 'scope' }), parameters: () => DEFAULT_MOOD_PARAMETERS,
      quiet: () => ({ asleep: false, drowsy: false, night: false, quiet: false }),
      prompt: () => 'test', decide: async () => {
        asked++;
        if (!thinking) return { text: '{"action":"none"}' };
        await reply;
        return { text: '{"action":"speak","text":"该关火啦"}' };
      },
      realize: () => {}, releaseSpeech: () => {},
      offer: message => { offered++; offers.push(message); },
      present: async () => { presented++; return name !== 'exhaust' && (name !== 'retry' || presented > 1); },
      presentationCurrent: () => true,
      archive: async (message, owner) => { archived.push(owner + '@' + at() + '/' + message.text); },
      moment: {
        current: key => host.current(key),
        own: claim => { const line = plain.own(claim.characterId, claim.id); return line ? async () => line : null; },
        done: (key, delivered, words, cut) => {
          if (delivered) said.push(desk + '@' + at()); else failed++;
          host.done(key, delivered, words, cut);
        },
      },
    });
  }

  function move(by: number) {
    now += by;
    gate.clockMoved(by);
    loop.clockMoved(by);
    host.clockMoved(by);
  }

  try {
    await boot();
    host.chatTurn('十分钟后提醒我关火', false, name === 'switch' ? 'one' : null);
    const [item] = store.theUsers();
    assert.equal(store.theUsers().length, 1);
    assert.equal(item.dueAt, due);
    const state = () => store.stateOf(item.id);
    async function tick(_label: string, time: number, ack = true) {
      now = time;
      host.tick();
      loop.sweep();
      await new Promise<void>(resolve => setImmediate(resolve));
      if (ack) for (const message of offers.splice(0)) {
        if (await loop.ack(message.id)) accepted++;
        assert.equal(await loop.ack(message.id), false, 'same bubble acknowledged twice');
      }
    }
    await tick('set', due - 1000);
    assert.equal(offered, 0);
    let expected = 'fired', when = 0;
    if (name === 'cancel') {
      assert.ok(store.cancel(desk, item.id, now));
      await boot();
      expected = 'cancelled';
    }
    if (name === 'restart') await boot();
    if (name === 'switch') {
      assert.equal(item.to, 'one');
      desk = 'mumi';
      await boot();
    }
    if (name === 'spring' || name === 'fall') {
      assert.equal(new Date(due).getTimezoneOffset() - new Date(start).getTimezoneOffset(), name === 'spring' ? -60 : 60);
    }
    if (thinking) {
      await tick('thinking', due);
      assert.equal(asked, 1);
      assert.equal(offered, 0);
      if (name === 'back-thinking') move(-hour);
      answer();
      await tick('reply', now + 1000);
      if (name === 'back-thinking') await tick('again', due + 1000);
      when = 1;
    } else if (name.startsWith('forward')) {
      hold = 'call';
      move(24 * hour);
      await tick('jump', now);
      assert.equal(state(), 'due');
      assert.equal(offered, 0);
      if (name === 'forward-restart') await boot();
      await tick('call', now + 1000);
      hold = '';
      if (name === 'forward-expired') expected = 'missed';
      await tick('free', now + (name === 'forward-edge' ? 12 * hour - 1000 : name === 'forward-expired' ? 12 * hour : 15_000));
      when = at();
    } else if (name === 'back-wait' || name === 'back-offer' || name === 'cancel-offer') {
      if (name === 'back-wait') hold = 'call';
      await tick('due', due, false);
      assert.equal(offers.length, hold ? 0 : 1);
      hold = '';
      if (name === 'cancel-offer') {
        assert.ok(store.cancel(desk, item.id, now));
        expected = 'cancelled';
      } else move(-hour);
      await tick('ack', now + 100);
      await tick('again', due + 1000);
      when = 1;
    } else if (name.startsWith('restore')) {
      await store.flush();
      const saved = await recycle().capture('gene');
      assert.ok(saved);
      await recycle().remove('gene', saved);
      desk = 'mumi';
      await boot();
      await tick('gone', due);
      assert.equal(state(), null);
      assert.equal(offered, 0);
      await recycle().restore('gene', saved);
      assert.equal(state(), 'due');
      if (name === 'restore-late') expected = 'missed';
      await tick('back', due + (expected === 'missed' ? 13 * hour : minute));
      when = at();
    } else if (['call', 'away', 'speaking', 'expressions-off'].includes(name)) {
      hold = name;
      now = due;
      const other = name === 'speaking' ? gate.tryAcquire({ scope: 'scope', opportunityId: id(), expiresAt: now + 10_000 }, 'inner') : null;
      if (name === 'speaking') assert.ok(other);
      await tick('blocked', due);
      assert.equal(offered, 0);
      assert.equal(state(), 'due');
      other?.cancel();
      hold = '';
      await tick('free', due + 15_000);
      when = 15;
    } else {
      if (name === 'wake') when = 3600;
      if (name === 'expiry') when = 43200;
      if (name === 'expired') { when = 43201; expected = 'missed'; }
      await tick('poll', due + when * 1000);
      if (name === 'back-fired') {
        assert.equal(state(), 'fired');
        move(-hour);
        await tick('back', now);
        await tick('again', due);
      }
      if (name === 'retry' || name === 'exhaust') {
        assert.equal(state(), 'due');
        await boot();
        await tick('before', due + 29_000);
        assert.equal(offered, 1);
        await tick('retry', due + 30_000); // the user's own: theirsRetrySeconds
        when = 30;
        if (name === 'exhaust') { await tick('last', due + 60_000); expected = 'due'; } // never written off for its tries
      }
    }
    await tick('later', now + 5 * minute);
    await boot();
    await tick('reload', now + minute);
    const receipts = expected === 'fired' ? [desk + '@' + when] : [];
    if (!thinking) assert.equal(asked, 0);
    assert.deepEqual(said, receipts);
    assert.equal(accepted, receipts.length);
    assert.deepEqual(archived.map(entry => entry.split('/')[0]), receipts);
    for (const line of archived) assert.match(line, /关火/u);
    assert.equal(state(), expected);
  } finally {
    loop?.dispose();
    gate?.dispose();
    await store?.flush();
    await rm(dir, { recursive: true, force: true });
  }
});
