// The app's own wiring around a real MoodHost, moments, inner loop, urge and wait, evaluated as written (wireInitiativeInnerLoop,
// wireInitiativeMoments); only the model, the windows and the other parts are stand-ins. Moved out of tests/i306-own-lines-fair.test.ts so
// tests/who-sits-there-app.test.ts can use it too. Made-up lines only.
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import ts from 'typescript';
import { MoodHost } from '../../electron/mood/mood';
import { respondedSince } from '../../electron/mood';
import { createInnerLoopHost } from '../../electron/initiative/inner-loop/host';
import { seriousLoop, seriousNow } from '../../electron/initiative/serious';
import { createImpulseHost } from '../../electron/initiative/impulse/wiring';
import { innerLineEvent } from '../../electron/initiative/inner-loop/line-event';
import { ProactiveSpeechGate } from '../../electron/initiative/proactive-speech-gate';
import { MomentHost } from '../../electron/initiative/moments/host';
import { MomentStateStore } from '../../electron/initiative/moments/state-store';
import { AlarmStore } from '../../electron/initiative/moments/alarm-store';
import { RepeatReminders } from '../../electron/initiative/moments/reminder-repeats';
import { AlarmSwitch } from '../../electron/initiative/moments/alarm-switch';
import { HerAlarms } from '../../electron/initiative/moments/alarms';
import { StageAlarms } from '../../electron/initiative/moments/stage-alarms';
import { UserAnswering } from '../../electron/initiative/moments/user-answering';
import { stillSounding, WaitForAnswer, waitSwitchOn } from '../../electron/initiative/moments/wait-answer';
import { innerLoopNightKey } from '../../shared/initiative';
import { DEFAULT_MOOD_PARAMETERS } from '../../shared/foundation/mood';
import { FixedBoredomTiming } from '../../shared/behaviors/boredom-timing/fake';
import { FixedTouchFeedEffect } from '../../shared/behaviors/touch-feed-effect/fake';
import { FixedBlush } from '../../shared/behaviors/blush/fake';
import { withHelpHere } from '../../electron/wiring/help-here-wiring';
import { wiringFunction } from './wiring-source';

export const SEC = 1000, MIN = 60_000, NOW = new Date(2026, 11, 22, 14, 0).getTime();
export const flush = async () => { for (let i = 0; i < 20; i++) await new Promise<void>(resolve => setImmediate(resolve)); };
const wiredText = new Map<string, string>();
/** The wiring's function by its name, read once in a test file. */
const wired = (name: string): string => { let text = wiredText.get(name); if (text === undefined) wiredText.set(name, text = wiringFunction(name)); return text; };
const transpiled = new Map<string, string>();
export const transpile = (code: string) => {
  let out = transpiled.get(code);
  if (out === undefined) transpiled.set(code, out = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText);
  return out;
};
/** `own`: the clock nobody sets runs too (the computer's uptime), so moving `clock.now` alone is the user setting the clock. */
export interface AppOptions { own?: boolean; /** Nothing is written to the disk (thousands of random days). */ dry?: boolean; random?: () => number; activity?: Record<string, unknown>; localMinute?: () => number; companion?: Record<string, unknown> }

export async function app(said = '{"action":"speak","text":"喝水啦"}', waitSays = '{"text":""}', o: AppOptions = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-i306-'));
  const clock = { now: NOW, up: 1_000_000 };
  const now = () => clock.now;
  let publish = () => {};
  const mood = new MoodHost(directory, () => publish(), now, { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush(),
    ...(o.own ? { uptimeMs: () => clock.up, fatigueClock: { monotonicMs: () => clock.up, wallMs: now, localMinute: (at: number) => o.localMinute?.() ?? new Date(at).getHours() * 60 + new Date(at).getMinutes() } } : {}) });
  await mood.load();
  const unsaved = async () => {};
  if (o.dry) Object.assign(mood, { scheduleSave: () => {}, saveMoodFile: unsaved });
  const Alarms = o.dry ? class extends AlarmStore { constructor(file: () => string | null) { super(file, unsaved); } } : AlarmStore;
  const States = o.dry ? class extends MomentStateStore { constructor(file: () => string | null) { super(file, unsaved); } } : MomentStateStore;
  mood.activate('gene', structuredClone(DEFAULT_MOOD_PARAMETERS));
  let presence: unknown = { presence: 'idle', interrupt: 'yes', source: 'input' };
  mood.event({ type: 'chat', id: 'earlier' }, 'gene'); // you talked just now: no first meeting of the day in the way
  clock.now += 10 * SEC; clock.up += 10 * SEC;
  const thinking: { during?: () => void } = {};
  /** Someone other than the user at the computer (what the face check says). */
  const who = { visitor: false, current: 'gene' };
  const offered: string[] = [];
  /** What she was asked for each line of her own. */
  const read: string[] = [];
  const journal: unknown[] = [];
  const nothing = () => {};
  const surface = { waitForPresentation: async () => true, isPresentationCurrent: () => true };
  const needs = {
    companion: { mood, budget: { refund: nothing, room: () => ({ factor: 1 }) }, memory: { appendInitiative: async () => {} }, ownerScope: () => ({}), currentScope: () => ({ characterId: who.current }),
      conversationOf: () => 'c1', herNeeds: { hasSpeechChance: () => false, speechChance: () => null }, herLife: { view: () => null }, userState: { innerLoopContext: () => '' }, dayRead: { innerLoopContext: () => '' },
      pose: { innerLoopLine: () => '' }, herLifeOffer: () => null, herLifeSwitch: () => false, ...o.companion },
    store: { directory, current: { innerLoop: true, waitForAnswer: true, provider: { kind: 'claude', model: 'm' } } },
    characterCards: { getActive: () => ({ id: who.current, language: 'zh' }) }, pending: new Map(), appJournal: { record: (entry: unknown) => { journal.push(entry); }, innerLoop: nothing },
    moodJudge: { host: { note: nothing } }, touchBrain: { promptLine: () => '', answered: nothing, answersHand: () => false, pokesAndPulls: () => [] }, safety: { yielding: () => false },
    // no-pet-ok: the app's own name for the companion window
    pet: { isDestroyed: () => false, webContents: { send: (_channel: string, event: { message?: { id: string } }) => { const id = JSON.stringify(event).match(/"id":"([^"]+)"/u)?.[1]; if (id) offered.push(id); } } },
    petWindowDrag: null, // no-pet-ok: the app's own name
    replySpeechBusy: () => false, speechPlaybackActivity: { busy: false }, journalExtras: {}, foregroundAsr: { foregroundBusy: false }, herOnScreen: () => true,
    speechScope: () => 'scope', companionCanExpress: () => true, replySurface: () => surface, readingActive: () => false,
    currentAmbientSession: () => null, agentInterconnected: () => false, openCodexTaskConfirmation: nothing,
  };
  const gate = new ProactiveSpeechGate(mood.clock); // as electron/wiring/initiative-wiring.ts makes it
  const quietPort = { port: () => undefined, noteDelivered: nothing };
  const inner: Record<string, unknown> = {
    wireKnowsOthers: nothing, wireSwitchedOff: nothing, voiceCallOn: () => false, knowsOthers: { opening: () => '', spoke: nothing, settled: nothing }, stageIds: () => [], earlyOnSince: () => null, bindEarly: nothing, // I-312: switched off here
    proactiveSpeechGate: gate, userActivity: o.activity ?? { view: () => null, presence: () => presence, askLook: () => false }, presenceBehindLock: (seen: unknown) => seen, herDayInnerLoop: null, chatAvailability: { isAvailable: () => true, success: nothing, failure: nothing },
    voiceSpeakerFor: () => who.visitor ? 'visitor' : undefined, faceCheck: null, userInputUntil: 0, herHereNow: () => true, touchRoomAtClaim: () => null, touchAnswerStillWanted: () => true, unboundNoticedPrompt: () => '', broadcast: nothing, ownAskHeld: () => false, besideOver: nothing, unbound: null, innerLineEvent,
    createInnerLoopHost: (options: Parameters<typeof createInnerLoopHost>[0]) => createInnerLoopHost({ ...options, ...(o.localMinute ? { context: { ...options.context, localMinute: o.localMinute } } : {}), random: o.random ?? (() => 0.5), decide: async (prompt: string) => { read.push(prompt); thinking.during?.(); return { text: said }; } }),
    createImpulseHost: (wiring: Parameters<typeof createImpulseHost>[0]) => createImpulseHost({ ...wiring, random: o.random ?? (() => 0.99) }),
    combineTellPorts: () => undefined, keepsake: quietPort, specialDay: quietPort, give: { host: { peek: () => null, promptLine: () => '', delivered: nothing } }, rps: { host: { inviteEligible: () => false, invited: nothing } },
    seriousLoop, openingBudget: () => undefined, selfLook: { openingLine: () => '', beforeSpeaking: async () => {} }, compileCharacterPersona: () => '合成角色', personalizeLanguageContext: () => '', cardLanguageOf: () => 'zh-CN',
    withHelpHere, proactiveChatFor: () => () => '', diaryWriter: null, userProfiles: null, userProfileContext: null, upcoming: null, ambientAudio: null, ambientStore: null, ambientContextText: () => '', app: { getPath: () => directory },
    path, wireWants: nothing, INNER_LOOP_PROFILE_QUERY: '', waitLineWithClaude: async (prompt: string) => { read.push(prompt); thinking.during?.(); return waitSays; }, moments: null, visionGeneration: 0, audioReading: null,
  };
  // wireInitiativeInnerLoop reads the moments host of the other file: a getter in its scope.
  let momentsHost: MomentHost | null = null;
  const run = (env: Record<string, unknown>, code: string) => new Function('__env', `with (__env) { ${transpile(code)} }`)(env);
  Object.defineProperty(inner, 'moments', { get: () => momentsHost, configurable: true });
  inner.needs = needs; inner.innerLoopHost = null; inner.impulse = null;
  run(inner, `${wired('wireInitiativeInnerLoop')}\nwireInitiativeInnerLoop(__env.needs);`);
  const loop = inner.innerLoopHost as ReturnType<typeof createInnerLoopHost>, impulse = inner.impulse as ReturnType<typeof createImpulseHost>;
  class Moments extends MomentHost { constructor(ports: ConstructorParameters<typeof MomentHost>[0]) { super({ ...ports, random: o.random ?? (() => 1) }); } }
  const around: Record<string, unknown> = {
    path, seriousNow, respondedSince, AlarmStore: Alarms, RepeatReminders, AlarmSwitch, HerAlarms, StageAlarms, MomentStateStore: States, UserAnswering, stillSounding, waitSwitchOn, innerLoopNightKey, WaitForAnswer, MomentHost: Moments, process,
    userInputUntil: 0, userActivity: o.activity ?? { presence: () => presence, idleSeconds: () => 5 }, voiceCallOn: () => false, boxTypingNow: () => false, readingInputSpeech: false, asrTask: null, stageFollowUp: null,
    innerLoopHost: loop, watchTogether: null, watchContinuity: null, unbound: null, fullscreenMomentReading: () => null, poseUses: null, closeCutNotice: () => undefined, herFolder: null,
    localMinute: (ms: number) => o.localMinute?.() ?? new Date(ms).getHours() * 60 + new Date(ms).getMinutes(), needs, waits: null, moments: null, herAlarms: null, alarmSwitch: null, wireSecretSignal: nothing, bindEarlyMoments: nothing, wireByEar: nothing, // I-317: the switch is off in this world
  };
  run(around, `${wired('wireInitiativeMoments')}\nwireInitiativeMoments(__env.needs);`);
  momentsHost = around.moments as MomentHost;
  const waits = around.waits as WaitForAnswer;
  // electron/wiring/mood-wiring.ts attachMood: who hears that the clock was moved.
  const mark = { voiceFollowsFace: nothing, needs: {}, stageMoods: null, moodJudge: { host: { view: () => null }, noteMood: nothing }, bodyActsNoted: nothing, touchBrain: null, reactions: { attach: nothing }, recordingKnown: () => true, onRecordingChanged: nothing, besideNow: () => null, besideOver: nothing, besideClockMoved: nothing, togetherClockMoved: nothing,
    notThere: () => false, poseSensing: null, lastWordAt: () => null, proactiveSpeechGate: gate, innerLoopHost: loop, userActivity: inner.userActivity, onRecordingOff: nothing, onReadGone: nothing,
    companion: { ...needs.companion, memory: Object.assign(Object.create((needs.companion as { memory?: object }).memory ?? null), { onTurnsRemoved: nothing }), mood } };
  run(mark, `${wired('attachMood')}\nattachMood(__env.companion);`);
  // electron/main.ts's mood publish asks the cue chain; its opening step (electron/wiring/initiative-wiring.ts CUE_CHAIN) hands a moment's cue to the loop.
  let claiming = true;
  publish = () => { if (!claiming) return; const view = mood.get(), cue = view.snapshot.cue; gate.setScope(`scope:${view.token}`); if (cue?.kind === 'speech') loop.opening.claim(cue, { moment: (c: never) => momentsHost?.claims(c) ?? null } as never, view); };
  const step = async (seconds: number) => { for (let i = 0; i < seconds; i++) { clock.now += SEC; clock.up += SEC; mood.tick(true); momentsHost!.tick(); impulse.tick(); loop.loop.sweep(); await new Promise<void>(resolve => setImmediate(resolve)); } await flush(); };
  /** A line of hers is out: shown and kept. */
  const shown = async () => { await flush(); const id = offered.shift(); assert.ok(id, 'she had a line to show'); assert.equal(await loop.loop.ack(id), true); await flush(); };
  const notes = (kind: string) => mood.moments.recent.filter(item => item.kind === kind && item.applied).length;
  const done = async () => { loop.loop.dispose(); gate.dispose(); await mood.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }; // a late write of a disposed part can land while the folder goes
  return { read, who, gate, thinking, around, journal, chain: (on: boolean) => { claiming = on; }, mood, impulse, loop, waits, clock, step, shown, notes, done, needs, offered, setPresence: (value: string) => { presence = { presence: value, interrupt: value === 'away' ? 'no' : 'yes', source: 'input' }; },
    reminder: async () => { await momentsHost!.reminderStore!.load(); momentsHost!.chatTurn('1分钟后提醒我喝水'); await step(62); await shown(); },
    /** The user spoke, she answered hoping for an answer and it was all seen; her time then comes. */
    wait: async (between: () => void = () => {}, owner: string | null = null) => { waits.userTurn(clock.now, 'r1'); waits.take(owner, 'r1', 120, '明天见。'); waits.shown('r1'); await step(5); between(); await step(130); await flush(); } };
}
