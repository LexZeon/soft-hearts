/**
 * I-309 "the next morning" (docs/claude/2026-12-25-the-next-morning.md): the user says a line to her, leaves the computer, comes back. The app's own hosts
 * (who is there, the moments, the opening choice, her urge, the mood clock, the inner loop, the kept words, the recent chat) on one fake clock with fake
 * input; only the model and the windows are stand-ins. Made-up lines only. What it answers: when was she asked, and what did she read each time.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryStore } from '../../electron/memory/memory';
import { MoodHost } from '../../electron/mood/mood';
import { createUserActivity, type PowerEventName } from '../../electron/senses/user-activity';
import { createInnerLoopHost } from '../../electron/initiative/inner-loop/host';
import { createImpulseHost } from '../../electron/initiative/impulse/wiring';
import { InteractionBudgetHost, openingBudget } from '../../electron/initiative/interaction-budget/host';
import { MomentHost } from '../../electron/initiative/moments/host';
import { MomentStateStore } from '../../electron/initiative/moments/state-store';
import { ProactiveSpeechGate } from '../../electron/initiative/proactive-speech-gate';
import { proactiveChatFor } from '../../electron/wiring/proactive-chat-wiring';
import { saidForOwnWords, saidStore, takeSaid, wireSaidWords } from '../../electron/wiring/said-words-wiring';
import { innerLoopNightKey } from '../../shared/initiative/inner-loop';
import { DEFAULT_MOOD_PARAMETERS } from '../../shared/foundation/mood';

export const SEC = 1000, MIN = 60_000;
const ID = 'made-up', SCOPE = { characterId: ID, providerScope: 'claude' };
const minuteOf = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
export const at = (day: number, hour: number, minute: number) => new Date(2026, 11, day, hour, minute).getTime();
export interface Asked { readonly at: number; readonly prompt: string }

export async function morningRig(options: { start: number; seed?: number; plain?: boolean; kept?: boolean; followed?: boolean; answer?: string }) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-i309-morning-'));
  let now = options.start, input = options.start, seed = (options.seed ?? 1) >>> 0 || 1, locked = false;
  const clock = () => now, random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  // The mood, the opening choice and the idle gestures roll Math.random themselves: the same dice for them, or the ask times differ from run to run.
  const rolled = Math.random; Math.random = random;
  const asked: Asked[] = [], power = new Map<PowerEventName, () => void>();
  let publish = () => {};
  const mood = new MoodHost(directory, () => publish(), clock), memory = new MemoryStore(directory);
  await mood.load(); await memory.load();
  mood.activate(ID, structuredClone(DEFAULT_MOOD_PARAMETERS));
  const last = () => mood.get().snapshot.lastInteractionAt;
  const activity = createUserActivity({ directory: () => null, idleSeconds: () => Math.floor((now - input) / 1000), windowFocused: () => false, clock, lastInteractionAt: last,
    power: { on: (event, listener) => power.set(event, listener) }, lockedNow: () => locked });
  await activity.load();
  if (options.followed === false) activity.setEnabled(false);
  wireSaidWords({ file: () => path.join(directory, 'said-words.json'), memory, recording: () => true, english: () => false, on: () => options.kept === true, current: () => ID, clock,
    away: () => { const p = activity.presence().presence; return p === 'unknown' ? null : p === 'away'; } });
  await saidStore()!.load();
  const budget = new InteractionBudgetHost({ clock }), gate = new ProactiveSpeechGate(clock);
  let moments: MomentHost | null = null;
  const loop = createInnerLoopHost({
    gate, clock, random, setting: () => true, expressions: () => true, canExpress: () => true, current: () => mood.get().snapshot.phase === 'idle', characterId: () => ID,
    gateScope: () => `g:${mood.get().token}`, parameters: () => mood.get().parameters, fatiguePhase: () => mood.get().fatigue?.phase, userActivity: () => activity.view(),
    context: { localMinute: minuteOf, persona: () => '你是编出来的角色。', language: () => '', mood: () => mood.chatContext(), lastInteractionAt: last, random,
      recentChat: proactiveChatFor(() => ({ companion: { currentScope: () => SCOPE, memory }, characterCards: { getActive: () => ({ id: ID }) as never } }), clock),
      kept: () => saidForOwnWords(ID), asked: () => options.plain ? { readAloud: true } : null, awayStretch: () => activity.awayStretch(), unanswered: claim => mood.unansweredSpeech(claim),
      profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
    decide: async prompt => { asked.push({ at: now, prompt }); return { text: options.answer ?? '{"action":"none"}', usage: null }; },
    realize: (claim, kind, id) => { mood.event({ type: 'attention', id, kind, claimed: { id: claim.id, kind: claim.kind, at: claim.at } }, ID); },
    releaseSpeech: claim => { mood.releaseSpeech({ id: claim.id, at: claim.at }, ID); budget.refund(ID, claim.id); },
    offer: () => {}, cancelOffer: () => {}, surface: () => null, presentationIdentity: () => 'p', archive: async () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged: () => {},
    budget: openingBudget(() => budget), leans: id => impulse.leans(id), presence: { view: () => activity.presence(), welcome: () => mood.welcomeAttention() },
    moment: { current: id => moments?.current(id) ?? null, promptLine: id => moments?.promptLine(id) ?? '', done: (id, delivered) => moments?.done(id, delivered), silent: id => moments?.silent(id) },
  });
  const impulse = createImpulseHost({ mood: () => mood, budget: () => budget, opening: () => loop.opening, quiet: () => loop.loop.quietNow(), presence: () => activity.presence(),
    canExpress: () => true, talk: () => 'normal', journal: () => {}, clock, random });
  const state = new MomentStateStore(() => path.join(directory, 'moments-state.json'));
  await state.load?.();
  moments = new MomentHost({ clock, random, characterId: () => ID, localMinute: minuteOf, enabled: () => true, typing: () => false, call: () => false, asleep: () => loop.loop.asleep(), visible: () => true,
    presence: () => activity.presence(), idleSeconds: () => activity.idleSeconds(), lastInteractionAt: last, nightKey: ms => innerLoopNightKey(ms, minuteOf(ms)), restUsed: () => false, state,
    askSpeech: mode => mode === 'promise' ? mood.promiseAttention() : mood.welcomeAttention() });
  publish = () => { const view = mood.get(); gate.setScope(`g:${view.token}`); loop.opening.claim(view.snapshot.cue, { moment: cue => moments!.claims(cue) }, view); };
  let serial = 0;
  return {
    asked, activity, mood, moments, loop, now: clock,
    /** The user says something and she answers one short line. */
    async say(words: string, keep = options.kept === true) {
      const id = `t${++serial}`; input = now;
      await memory.beginTurn(SCOPE, { id, userText: words, at: now }); await memory.appendAssistant(SCOPE, id, '好。', now + 1); await memory.finishTurn(SCOPE, id, 'complete', now + 2);
      mood.event({ type: 'chat', id, reason: '收到用户聊天' }, ID);
      if (keep && !takeSaid(['said|keep'], { owner: ID, turnId: id, scope: SCOPE })) throw new Error('the line was not kept');
    },
    lock() { locked = true; power.get('lock-screen')?.(); },
    unlock() { locked = false; input = now; power.get('unlock-screen')?.(); },
    /** The computer sleeps until `until`; no second of the app's own clock passes meanwhile. `noticed`: Windows told the app before it slept (else both events come on waking). */
    sleep(until: number, noticed = true) { if (noticed) power.get('suspend')?.(); now = until; if (!noticed) power.get('suspend')?.(); power.get('resume')?.(); },
    /** Seconds pass; `using`: the user's hands are on the keyboard and mouse. */
    async until(end: number, using: boolean, step = SEC) {
      while (now < end) {
        now = Math.min(end, now + step);
        if (using) input = now;
        activity.tick(); moments!.tick(); loop.opening.tick(); impulse.tick(); loop.loop.sweep(); mood.tick(true);
        await new Promise<void>(resolve => setImmediate(resolve));
      }
    },
    async close() { Math.random = rolled; loop.loop.dispose(); gate.dispose(); await mood.flush().catch(() => {}); await memory.flush(); await saidStore()!.flush(); await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }); },
  };
}
