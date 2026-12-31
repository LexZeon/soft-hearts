// The reminder's whole way on a fake clock: the real moments host, store, inner loop, gate and availability. Every word is made up.
import { after } from 'node:test';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { ChatAvailability } from '../../electron/brain/chat-availability';
import { MomentHost, type MomentHostPorts } from '../../electron/initiative/moments/host';
import { MomentStateStore } from '../../electron/initiative/moments/state-store';
import { AlarmStore } from '../../electron/initiative/moments/alarm-store';
import { ProactiveSpeechGate } from '../../electron/initiative/proactive-speech-gate';
import type { InnerLoop, InnerLoopMessage } from '../../electron/initiative/inner-loop/inner-loop';
import { createInnerLoopHost } from '../../electron/initiative/inner-loop/host';
import { plainReminderLine } from '../../shared/behaviors/moments/plain-reminder';
import { DEFAULT_MOOD_PARAMETERS } from '../../shared/foundation/mood';

const temps: string[] = [];
after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
export const MIN = 60_000, NOW = new Date(2026, 10, 20, 14, 0).getTime();
const minuteOf = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };

export async function reminderRig(decide: () => Promise<{ text: string }> = async () => ({ text: '{"action":"speak","text":"该关火啦"}' }), parameters = DEFAULT_MOOD_PARAMETERS) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-limit-')); temps.push(dir);
  const state = { now: NOW, visitor: false };
  const store = new AlarmStore(() => path.join(dir, 'reminders.json'));
  await store.load();
  const availability = new ChatAvailability({ now: () => state.now, runNow: () => state.now });
  const offered: InnerLoopMessage[] = [], archived: string[] = [];
  let asked = 0, serial = 0;
  const window = { id: 'w', visible: true, waitForPresentation: async () => true, isPresentationCurrent: () => true };
  const gate = new ProactiveSpeechGate(() => state.now);
  gate.setScope('scope');
  const ports: MomentHostPorts = {
    clock: () => state.now, random: () => 0, createId: () => `m${++serial}`, characterId: () => 'gene', localMinute: minuteOf, enabled: () => true,
    typing: () => false, call: () => false, asleep: () => false, visible: () => true, presence: () => null, idleSeconds: () => 5, visitor: () => state.visitor,
    lastInteractionAt: () => state.now - MIN, nightKey: () => 'n', restUsed: () => true, state: new MomentStateStore(() => path.join(dir, 'moments-state.json')), reminders: store,
    askSpeech: () => {
      const cue = { id: `cue${++serial}`, kind: 'speech' as const, at: state.now, until: state.now + 1000 };
      const claim = host.claims(cue);
      if (!claim) return false;
      const started = loop.offerOpportunity(cue, 'moment');
      claim.put(started ? 'inner' : 'quiet');
      return started;
    },
    journal: () => {},
  };
  const host = new MomentHost(ports);
  let forUser = false;
  const loop: InnerLoop = createInnerLoopHost({
    gate, clock: () => state.now, setting: () => true, expressions: () => true, current: () => !(forUser && state.visitor), canExpress: () => !gate.busy && availability.isAvailable(), report: availability,
    characterId: () => 'gene', gateScope: () => 'scope', parameters: () => parameters,
    offer: message => { offered.push(message); }, cancelOffer: () => {}, surface: () => window as never, presentationIdentity: () => 'p',
    archive: async message => { archived.push(message.text); },
    releaseSpeech: () => {}, realize: () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged: () => {}, fatiguePhase: () => 'awake',
    context: { localMinute: () => 14 * 60, persona: () => '角色卡', language: () => '', mood: () => '', lastInteractionAt: () => state.now - 10 * MIN, profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '',
      visitor: () => { forUser = !state.visitor; return state.visitor; } },
    moment: { current: id => host.current(id), promptLine: id => host.promptLine(id), goesOn: id => host.goesOn(id), stands: id => host.stands(id),
      done: (id, delivered, said, cut) => host.done(id, delivered, said, cut), silent: id => host.silent(id) },
    plainReminder: { clear: () => !gate.busy, out: () => !availability.isAvailable(), line: id => plainReminderLine({ promptLine: host.promptLine(id), waiting: store.waiting(id), visitor: state.visitor, now: state.now }) },
    decide: async () => { asked++; return decide(); },
  } as Parameters<typeof createInnerLoopHost>[0]).loop;
  const tick = async (ms = 1000) => { state.now += ms; host.tick(); loop.sweep(); await flush(); };
  const remind = (what: string, minutes = 10) => store.add('gene', { dueAt: state.now + minutes * MIN, what, guessed: false }, state.now)!.id;
  return { state, store, availability, loop, host, offered, tick, remind, asked: () => asked };
}
