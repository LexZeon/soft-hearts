// Somebody who only talks to her is there: a reminder is said on time (docs/claude/2026-12-26-small-before-package.md). Every word is made up.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { MomentHost } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { createInnerLoopHost } from '../electron/initiative/inner-loop/host';
import type { InnerLoopMessage } from '../electron/initiative/inner-loop/inner-loop';
import { plainReminderLine } from '../shared/behaviors/moments/plain-reminder';
import { formatVisionPresentation } from '../shared/senses/vision-runtime';
import { DEFAULT_MOOD_PARAMETERS, createMoodState, applyMoodEvent, getMoodSnapshot } from '../shared/foundation/mood';

import { hearClip } from '../electron/voice/voice-clip';
import { createUserActivity, type PowerEventName } from '../electron/senses/user-activity';

const request = '一分钟后提醒我喝水';
const cases = ['owner', 'boundary', 'locked', 'locked-key', 'other', 'visitor', 'keyboard', 'no-idle'];
for (const seed of [7292004, 261226]) for (const mode of cases) {
  test('spoken presence ' + seed + ' ' + mode, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'spoken-presence-'));
    const start = new Date(2026, 11, 26, 14).getTime(), desk = 'gene';
    let userAt: number | null = null, now = start, rng = seed, seq = 0, mood = createMoodState(start), keyAt = 0;
    const key = () => 'event' + ++seq;
    const cue = () => ({ id: key(), kind: 'speech' as const, at: now, until: now + 2000 });
    const seconds = () => (now - start) / 1000;
    const lastInteractionAt = () => getMoodSnapshot(mood, now).lastInteractionAt;
    const listeners = new Map<PowerEventName, () => void>();
    const activity = createUserActivity({
      directory: () => null, windowFocused: () => false, clock: () => now, lastInteractionAt: () => userAt, // the app feeds the user's own words only (a visitor's: tests/presence-user-only.test.ts)
      power: { on: (event, fn) => listeners.set(event, fn) },
      idleSeconds: () => mode === 'no-idle' ? NaN : seconds() - keyAt,
    });
    await activity.load();
    activity.setEnabled(true);
    const presence = () => activity.presence();
    const store = new AlarmStore(() => join(dir, 'reminders.json'), undefined, undefined, key);
    await store.load();
    const gate = new ProactiveSpeechGate(() => now);
    gate.setScope(desk);
    const on = false;
    let inner!: ReturnType<typeof createInnerLoopHost>, painted = '', calls = 0, transcribed = 0, dropped = 0;
    const queue: InnerLoopMessage[] = [], receipts: number[] = [], shown: number[] = [];
    const surface = { waitForPresentation: async (text: string) => text === painted, isPresentationCurrent: (text: string) => text === painted };
    const host = new MomentHost({
      clock: () => now, random: () => 0, createId: key, characterId: () => desk, nameOf: id => id,
      localMinute: ms => new Date(ms).getHours() * 60 + new Date(ms).getMinutes(),
      enabled: () => on, remindersEnabled: () => true, typing: () => false, call: () => false,
      asleep: () => false, visible: () => true, presence, idleSeconds: () => activity.idleSeconds(),
      lastInteractionAt, nightKey: () => 'n', restUsed: () => true,
      state: new MomentStateStore(() => null), reminders: store, journal: () => {},
      askSpeech: () => {
        const event = cue();
        inner.opening.claim(event, { moment: c => host.claims(c) },
          { characterId: desk, snapshot: { cue: event } as never, parameters: DEFAULT_MOOD_PARAMETERS });
        return true;
      },
    });
    inner = createInnerLoopHost({
      gate, clock: () => now, setting: () => on, expressions: () => true, current: () => true, canExpress: () => !gate.busy,
      characterId: () => desk, gateScope: () => desk, parameters: () => DEFAULT_MOOD_PARAMETERS,
      presence: { view: presence, look: () => false },
      offer: message => { queue.push(message); shown.push(seconds()); painted = formatVisionPresentation(message); },
      cancelOffer: () => { painted = ''; }, surface: () => surface, presentationIdentity: () => desk,
      archive: async () => { receipts.push(seconds()); },
      releaseSpeech() {}, realize() {}, developerMode: () => false, diagnosticsFile: () => null,
      diagnosticsChanged() {}, fatiguePhase: () => 'awake',
      context: { localMinute: () => 14 * 60, persona: () => 'synthetic', language: () => '', mood: () => '',
        lastInteractionAt, profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
      moment: { current: id => host.current(id), promptLine: id => host.promptLine(id), goesOn: id => host.goesOn(id),
        stands: (id, shown) => host.stands(id, shown), silent: id => host.silent(id),
        done: (id, delivered, words, cut) => host.done(id, delivered, words, cut) },
      plainReminder: { clear: () => !gate.busy, out: () => false, line: teller => plainReminderLine({
        promptLine: host.promptLine(teller), waiting: store.theUsers(), visitor: false, now, teller }) },
      decide: async () => { calls++; return { text: '{"action":"none"}' }; },
    });

    // Screen verdict and transcript are synthetic. Each accepted clip starts a distinct group.
    // Mirror beginVoiceGroup and spokenWordsTaken without opening a session or memory.
    async function clip(words: string, who: string) {
      const said = await hearClip({
        ports: { screen: async () => who === 'other' ? 'drop' : 'pass', transcribe: async () => { transcribed++; return words; } },
        current: () => true, left: () => undefined, event() {}, tone() {},
      }, { owner: 'synthetic' } as unknown as Parameters<typeof hearClip>[1], new ArrayBuffer(0), new AbortController().signal);
      if (who === 'other') { assert.equal(said, ''); dropped++; return; }
      assert.equal(said, words);
      const id = key();
      mood = applyMoodEvent(mood, { type: 'chat', id, reason: '收到用户语音' }, now);
      if (who !== 'visitor') userAt = now;
      host.spoken.take(id, said, who === 'visitor');
      assert.equal(lastInteractionAt(), now);
    }
    const bystander = mode === 'other' || mode === 'visitor';
    const blocked = bystander || mode.startsWith('locked');
    const speech = new Set<number>();
    for (let t = 0; t < 600; t += 12 + ((rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0) >>> 8) % 34) speech.add(t);
    const trace: string[] = [];
    let at299 = '', at300 = '', firstAway = -1;
    try {
      for (let t = 0; t <= 945; t++) {
        now = start + t * 1000;
        if (bystander && !t) await clip('十一分钟后提醒我喝水', 'owner');
        if (speech.has(t)) await clip('我们接着聊吧', bystander ? mode : 'owner');
        if (t === 600) await clip(bystander ? '一分钟后提醒我关窗' : request, bystander ? mode : 'owner');
        if ((mode === 'keyboard' || mode === 'locked-key') && t === 600) keyAt = t;
        if (t === 650 && mode.startsWith('locked')) listeners.get('lock-screen')!();
        if (t === 915) {
          if (mode.startsWith('locked')) listeners.get('unlock-screen')!();
          keyAt = t;
        }
        activity.tick();
        const view = presence();
        if (t >= 600 && view.presence === 'away' && firstAway < 0) firstAway = t;
        if (t === 899) at299 = view.presence;
        if (t === 900) at300 = view.presence;
        if (t === 600) {
          assert.equal(store.theUsers().length, 1);
          assert.equal(store.theUsers()[0]!.dueAt, start + 660_000);
          assert.equal(store.theUsers()[0]!.what, '喝水');
        }
        if (t === 660 && bystander) assert.equal(view.presence, 'away');
        if (t === 660 && mode.startsWith('locked')) assert.equal(view.why, 'locked');
        host.tick();
        inner.loop.sweep();
        if (host.view()?.phase === 'offered') await new Promise<void>(resolve => setImmediate(resolve));
        for (const message of queue.splice(0)) {
          assert.match(message.text, /喝水/u);
          assert.ok(await inner.loop.ack(message.id));
          painted = '';
        }
        if ([600, 660, 675, 899, 900, 915].includes(t)) trace.push([t, view.why ?? view.presence, host.view()?.why ?? '-', receipts.length].join('/'));
      }
      console.log('CASE', seed, mode, 'asr', transcribed, 'dropped', dropped, 'lastChat', ((lastInteractionAt() ?? start) - start) / 1000,
        'firstAwayFrom600', firstAway, trace.join(' '), 'shown', shown.join(','), 'archived', receipts.join(','));
      assert.equal(calls, 0);
      assert.deepEqual(shown, receipts);
      if (mode === 'other') assert.equal(transcribed, 1);
      if (mode === 'boundary') {
        assert.deepEqual([firstAway, at299 === 'away', at300], [900, false, 'away']);
      } else {
        assert.deepEqual(receipts, [blocked ? 915 : 660]);
      }
    } finally {
      inner.loop.dispose();
      gate.dispose();
      await store.flush();
      await rm(dir, { recursive: true, force: true });
    }
  });
}
