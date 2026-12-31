// Wiring rewrite step 5b (docs/claude/2026-11-17-wiring-step-5b.md): what the app does before it quits is two ordered lists electron/main.ts
// gives (wireQuit, electron/wiring/quit-wiring.ts): every part's quit step on each before-quit, then once the flush steps. The wiring golden
// pins the lists' text; this runs them: the real lists and every step's actual text (tests/helpers/wiring-source.ts quitStepsSource), with
// every part's object logging what it is asked. A step skipped or moved, a flush step run before the chats in flight had their time, the
// quit not held while the stores flush, or the flush run twice: the logs below change.
import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import { quitStepsSource, wiringFunction } from './helpers/wiring-source';
import { until as waitUntil } from './helpers/until';
import { apart } from '../electron/foundation/quit-wait/apart';
import { flushWithin } from '../electron/foundation/quit-wait/flush';

const QUIT = quitStepsSource();
const CODE = ts.transpileModule(`let fatigueActivityReady = true, moodTimer = 1;\n${QUIT.source}\nreturn { exiting: () => exiting, ready: () => fatigueActivityReady, clock: () => moodTimer };`,
  { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;

/** A part's object: any property is another such object, any call is logged (with its string arguments) and returns a settled promise. */
function recorder(log: string[], name: string): unknown {
  return new Proxy(function () { /* a callable target */ }, {
    get: (_target, prop) => typeof prop === 'symbol' ? undefined : prop === 'then' ? undefined : recorder(log, `${name}.${prop}`),
    apply: (_target, _this, args: unknown[]) => { log.push([name, ...args.filter(a => typeof a === 'string')].join(' ')); if (name === 'herDay.finishBeforeRelease' && typeof args[0] === 'function') args[0](); return Promise.resolve(); },
  });
}

/** `broken`: a store (by its logged name) whose write throws, or never comes back. */
function fixture(options: { clockPutBack?: boolean; chatSettlesAfterMs?: number; companionRefuses?: boolean; spendingTakesMs?: number; errors?: unknown[]; broken?: Record<string, 'throws' | 'hangs'> } = {}) {
  const log: string[] = [];
  const quitListeners: ((event: { preventDefault(): void }) => void)[] = [];
  const app = { on: (event: string, listener: (event: { preventDefault(): void }) => void) => { assert.equal(event, 'before-quit'); quitListeners.push(listener); },
    quit: () => { log.push('app.quit'); }, once: () => {}, getVersion: () => '9.9.9' };
  let settling: ReturnType<typeof setTimeout> | null = null; // the provider settles once, however often it is aborted
  const pending = new Map<string, { kind: string; controller: { abort(): void } }>([
    ['chat', { kind: 'chat', controller: { abort: () => { log.push('task.abort chat'); if (options.chatSettlesAfterMs !== undefined && !settling) settling = setTimeout(() => { pending.delete('chat'); log.push('chat settled'); }, options.chatSettlesAfterMs); } } }],
  ]);
  const names = ['appJournal', 'appSession', 'localAsr', 'faceCheck', 'singleEmojiCues', 'singleEmojiWindow', 'companionCommands', 'userProfileSource',
    'diaryWriter', 'herNote', 'movingMemory', 'reviewWriter', 'herDayWorld', 'userProfileManagement', 'textMemorialHost', 'r20ProactiveOffers', 'petWindowDrag', 'petPresentation',
    'unboundEntry', 'unbound', 'unboundTyping', 'unboundCards', 'controlAwake', 'fatigueActivity', 'speechPlaybackActivity', 'clearVisionContext', 'screen', 'stopSystemAudio', 'speechRuntime',
    'codexTasks', 'petReply', 'motionLibrary', 'asrTask', 'voiceCall', 'voiceHost', 'media', 'mediaChanged', 'proactiveVision', 'innerLoopHost', 'keepsake', 'ownTime',
    'specialDay', 'proactiveSpeechGate', 'screenSnapshots', 'screenGlance', 'visualSelfRuntime', 'cameraSamples', 'claudeChat', 'chatOutage', 'rps', 'moduleRouter',
    'pauseTalk', 'settle', 'softLink', 'lab', 'waitingSwitch', 'feeding', 'give', 'hands', 'moodJudge', 'reactions', 'userActivity', 'companion', 'memoryNotes', 'semantic', 'upcoming', 'herDay', 'moments', 'watchTogether', 'listenTogether',
    'textInvitationMemory', 'journalExtras', 'userProfiles', 'globalShortcut', 'tray', 'fishBudget'];
  const env: Record<string, unknown> = Object.fromEntries(names.map(name => [name, recorder(log, name)]));
  Object.assign(env, {
    app, pending, buildCommit: 'abc', apart: (parts: (() => unknown)[]) => apart(parts, error => { options.errors?.push(error); }), journalCharacterId: () => 'her', companionCommandExpiry: null, refreshVisionContext: () => '', clearInterval: () => log.push('clock.stop'),
    windowPlacesHandle: { host: { dispose: () => { log.push('windowPlaces.dispose'); }, flush: async () => { log.push('windowPlaces.flush'); } } },
    poseQuit: { hold: () => { log.push('pose.hold'); return false; } },
    conversionQuit: { hold: () => { log.push('conversion.hold'); return false; }, ended: async () => { log.push('conversion.ended'); } },
    BrowserWindow: { getAllWindows: () => [] }, closeSilentWindows: () => { log.push('silent windows closed'); }, // electron/foundation/page-life/closing.ts (tests/page-comes-back.test.ts)
    recordingOffSettled: async () => { log.push('recordingOffSettled'); }, settleWithin: async (p: unknown) => { await p; log.push('settled'); return 'settled'; }, console: options.errors ? { error: (...args: unknown[]) => { options.errors!.push(args.at(-1)); } } : console,
    changesMade: async () => { log.push('settings changes made'); }, flushWithin, lastWrites: { settled: async () => { log.push('writes under way ended'); } }, runMs: () => performance.now(),
    flushSaid: async () => { log.push('said.flush'); }, // I-309 (electron/wiring/said-words-wiring.ts)
    // The worker that starts and ends Claude Code has started every taskkill asked of it (electron/brain/claude-launch), after the chats.
    flushReminderFiles: async () => { log.push('reminders.flush'); }, // electron/wiring/reminder-ear-wiring.ts (tests/reminder-kept.test.ts)
    disposeByEar: () => {}, // I-317 (electron/wiring/reminder-ear-wiring.ts; its own dispose is in tests/reminder-ear.test.ts)
    claudeLaunchesSettled: async (limitMs: number) => { log.push(`claudeLaunches.settled ${limitMs >= 250 ? 'within' : 'no'} limit`); return true; },
  });
  if (options.spendingTakesMs !== undefined) env.fishBudget = { saveUnsaved: async () => { await new Promise(resolve => setTimeout(resolve, options.spendingTakesMs)); log.push('spending written'); } };
  if (options.clockPutBack) { let run = 0, wall = 1_800_000_000_000; env.runMs = () => run += 500; env.Date = { now: () => wall -= 3_600_000 }; }
  for (const [store, how] of Object.entries(options.broken ?? {})) {
    const [name, ...path] = store.split('.'), method = path.pop()!;
    const write = () => { log.push(store); if (how === 'hangs') return new Promise<void>(() => {}); return Promise.reject(new Error(`${store} failed`)); };
    const nest = (at: number): Record<string, unknown> => ({ [at < path.length ? path[at] : method]: at < path.length ? nest(at + 1) : write });
    const rest = recorder(log, name) as Record<string, unknown>, own = nest(0);
    env[name] = new Proxy(own, { get: (target, prop: string) => prop in target ? target[prop] : rest[prop] });
  }
  // A step that never ends is left after its limit; the real limits are 6 s and 15 s.
  if (Object.values(options.broken ?? {}).includes('hangs')) env.flushWithin = (steps: (() => void | Promise<void>)[], after?: () => void | Promise<void>) => flushWithin(steps, after, { stepMs: 40, allMs: 200 });
  if (options.companionRefuses) env.companion = { flush: async () => { log.push('companion.flush'); throw new Error('mood refused'); } };
  Object.assign(env, { FLUSH_LIMITS: { stepMs: 6_000, allMs: 15_000 }, QUIT_SETTLE_LIMIT_MS: 1_500 });
  const api = new Function(...Object.keys(env), CODE)(...Object.values(env)) as { exiting(): boolean; ready(): boolean; clock(): unknown };
  assert.equal(quitListeners.length, 1, 'one before-quit listener');
  const quit = () => { const event = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; quitListeners[0](event); return event.defaultPrevented; };
  return { log, take: () => log.splice(0), quit, api };
}
const until = (check: () => unknown) => waitUntil(check);

const QUIT_STEPS = [
  'appSession.stop', 'appJournal.appQuitting 9.9.9 abc her', 'pose.hold', 'conversion.hold', 'waitingSwitch.cancel', 'localAsr.dispose', 'faceCheck.host.dispose',
  'singleEmojiCues.dispose', 'singleEmojiWindow.dispose', 'companionCommands.invalidate', 'userProfileSource.clear', 'diaryWriter.dispose',
  'herNote.writer.dispose', 'movingMemory.handoff.dispose', 'reviewWriter.dispose', 'herDayWorld.dispose', 'herDay.finishBeforeRelease', 'userProfileManagement.dispose', 'textMemorialHost.dispose',
  'r20ProactiveOffers.dispose', 'petWindowDrag.cancel', 'petPresentation.dispose', 'unboundEntry.quit', 'unbound.quit', 'unboundTyping.quit', 'unboundCards.quit', 'controlAwake.releaseAll',
  'softLink.dispose', 'lab.close', 'settle.cancel', 'fatigueActivity.dispose', 'speechPlaybackActivity.dispose', 'clock.stop', 'clearVisionContext', 'screen.removeListener display-removed',
  'screen.removeListener display-metrics-changed', 'stopSystemAudio', 'speechRuntime.stop', 'codexTasks.close', 'petReply.dispose', 'motionLibrary.cancel',
  'asrTask.controller.abort', 'voiceCall.dispose', 'voiceHost.dispose', 'media.reset', 'mediaChanged', 'proactiveVision.dispose', 'innerLoopHost.loop.dispose',
  'keepsake.dispose', 'ownTime.dispose', 'specialDay.dispose', 'proactiveSpeechGate.dispose', 'screenSnapshots.dispose', 'screenGlance.dispose', 'visualSelfRuntime.dispose',
  'cameraSamples.cancel', 'task.abort chat', 'claudeChat.dispose', 'chatOutage.dispose', 'rps.dispose', 'moduleRouter.dispose', 'pauseTalk.dispose',
  'feeding.dispose', 'give.dispose', 'hands.dispose', 'moodJudge.dispose', 'reactions.dispose', 'windowPlaces.dispose', 'windowPlaces.flush', 'userActivity.flush', 'globalShortcut.unregisterAll', 'tray.destroy',
];
const FLUSH = ['claudeLaunches.settled within limit', 'conversion.ended', 'settings changes made', 'settled', 'companion.flush', 'herDay.flush', 'said.flush', 'reminders.flush', 'moments.flushNight', 'settled', 'memoryNotes.dispose', 'semantic.recall.flush', 'upcoming.dispose', 'semantic.host.dispose',
  'userActivity.flush', 'feeding.store.flush', 'faceCheck.host.flush', 'listenTogether.dispose', 'watchTogether.dispose', 'textInvitationMemory.flush', 'journalExtras.readingLedger.closing', 'journalExtras.reading.flush', 'appJournal.flush', 'userProfiles.settled', 'userProfiles.companionStores', 'recordingOffSettled', 'herNote.store.settled', 'movingMemory.store.settled', 'settled', 'fishBudget.saveUnsaved', 'settled', 'writes under way ended', 'app.quit'];

test('before quitting: every part\'s step in the list\'s order; the quit is held while the stores flush, then the app quits once', async () => {
  const f = fixture({ chatSettlesAfterMs: 0 });
  assert.equal(f.quit(), true, 'the first before-quit is held for the flush');
  assert.deepEqual(f.take(), QUIT_STEPS);
  assert.equal(f.api.exiting(), true);
  assert.equal(f.api.ready(), false, 'sleep entry closed');
  assert.equal(f.api.clock(), null, 'the clock stopped');
  await until(() => f.log.includes('app.quit'));
  assert.deepEqual(f.take(), ['chat settled', ...FLUSH], 'the chat in flight settles before anything flushes');
  assert.equal(f.quit(), false, 'the second before-quit (from app.quit) is not held');
  assert.deepEqual(f.take(), [...QUIT_STEPS.filter(line => !['clock.stop', 'task.abort chat', 'softLink.dispose', 'lab.close'].includes(line)), 'silent windows closed'], 'a window that does not answer is closed only once nothing holds the quit; the quit steps run again (the clock is stopped, the chat, the soft link and the lab gone); the flush does not');
});

test('the flush waits for a chat in flight before her conversation and the stores are written', async () => {
  const f = fixture({ chatSettlesAfterMs: 120 });
  f.quit(); f.take();
  assert.equal(f.quit(), true, 'a before-quit while flushing is held too');
  const flushOnly = FLUSH.filter(line => !QUIT_STEPS.includes(line)); // the activity switch is written in the steps too, and waited for in the flush
  assert.ok(!f.take().some(line => flushOnly.includes(line)), 'and starts no second flush');
  await until(() => f.log.includes('app.quit'));
  const log = f.take();
  assert.deepEqual(log, ['chat settled', ...FLUSH]);
});

// DeepSeek c614 finding 6, the other half: her conversation is one step of the list; when its flush was refused (an unreadable mood file), the
// steps after it (memory notes, plans, watching together, invitations, the journal, the switch) never ran and their pending saves were lost.
test('a flush step that fails does not stop the stores after it; the first failure is still reported and the app quits', async () => {
  const errors: unknown[] = [];
  const f = fixture({ chatSettlesAfterMs: 0, companionRefuses: true, errors });
  f.quit(); f.take();
  await until(() => f.log.includes('app.quit'));
  assert.deepEqual(f.take(), ['chat settled', ...FLUSH]);
  assert.deepEqual(errors.map(error => (error as Error).message), ['mood refused']);
});

// c648 (quit): a step that writes several stores has each of them on its own. One that threw used to leave the ones after it in the same step
// unwritten, and some failures were swallowed without a word.
for (const [broken, others] of [
  ['textInvitationMemory.flush', ['journalExtras.reading.flush', 'appJournal.flush', 'userProfiles.settled', 'recordingOffSettled']],
  ['appJournal.flush', ['userProfiles.settled', 'movingMemory.store.settled']],
  ['memoryNotes.dispose', ['semantic.recall.flush', 'semantic.host.dispose', 'upcoming.dispose']],
  ['semantic.recall.flush', ['semantic.host.dispose', 'upcoming.dispose']],
  ['herDay.flush', ['said.flush', 'moments.flushNight']],
  ['listenTogether.dispose', ['watchTogether.dispose']],
  ['feeding.store.flush', ['listenTogether.dispose', 'watchTogether.dispose']],
  ['herNote.store.settled', ['movingMemory.store.settled']],
] as const) test(`${broken} fails: the stores beside it are still written, the failure is said, the app quits`, async () => {
  const errors: unknown[] = [];
  const f = fixture({ chatSettlesAfterMs: 0, broken: { [broken]: 'throws' }, errors });
  f.quit(); f.take();
  await until(() => f.log.includes('app.quit'));
  const log = f.take();
  for (const other of others) assert.ok(log.includes(other), `${other} still runs`);
  assert.deepEqual(errors.map(error => (error as Error).message), [`${broken} failed`]);
});

test('two stores of one step both fail: both are said, not only the first', async () => {
  const errors: unknown[] = [];
  const f = fixture({ chatSettlesAfterMs: 0, broken: { 'memoryNotes.dispose': 'throws', 'upcoming.dispose': 'throws' }, errors });
  f.quit();
  await until(() => f.log.includes('app.quit'));
  assert.deepEqual(errors.map(error => (error as Error).message).sort(), ['memoryNotes.dispose failed', 'upcoming.dispose failed']);
});

test('a store that never comes back does not keep the ones beside it in its step from being written', async () => {
  const f = fixture({ chatSettlesAfterMs: 0, broken: { 'textInvitationMemory.flush': 'hangs', 'memoryNotes.dispose': 'hangs', 'listenTogether.dispose': 'hangs' } });
  f.quit(); f.take();
  await until(() => f.log.includes('app.quit'));
  for (const other of ['journalExtras.reading.flush', 'appJournal.flush', 'userProfiles.settled', 'semantic.recall.flush', 'upcoming.dispose', 'watchTogether.dispose'])
    assert.ok(f.log.includes(other), `${other} was asked`);
});

test('the lists: the quit steps end with the flush hold and the shell; the flush starts with the chats and ends with the stores, then the spending', () => {
  assert.deepEqual(QUIT.steps.slice(-2), ['holdForFlush', 'releaseShell']);
  assert.equal(QUIT.steps[0], 'noteQuitting', 'the journal\'s stop line is written first, synchronously');
  assert.deepEqual([QUIT.flush[0], ...QUIT.flush.slice(-2)], ['waitForChats', 'flushMemoryStores', 'flushSpending'], 'a locked spending file never makes her conversation wait');
});

test('the computer\'s clock is put back while the quit waits for a chat that never ends: it waits its 3 s, no longer', async () => {
  const f = fixture({ clockPutBack: true });
  assert.equal(f.quit(), true); f.take();
  await until(() => f.log.includes('app.quit'));
  assert.deepEqual(f.take(), FLUSH);
});

test('a setting changed right before quitting: the quit waits for the queue the save is in, not only for a write that has begun', () => {
  assert.match(wiringFunction('wireSettings'), /^\s*changesMade = \(\) => needs\.mutate\(async \(\) => \{\}\);/m);
});

test('what a paid voice cost is written before the app quits: quitting while the record is on its way waits for it', async () => {
  const f = fixture({ chatSettlesAfterMs: 0, spendingTakesMs: 30 });
  assert.equal(f.quit(), true);
  await until(() => f.log.includes('app.quit'));
  const log = f.take();
  assert.ok(log.includes('spending written'), 'written at all');
  assert.ok(log.indexOf('spending written') < log.indexOf('app.quit'), 'and before the app goes');
});
