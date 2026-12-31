// The app stays open for days (docs/claude/2026-12-25-night-longrun.md): a bad quarter of an hour must not cost her something until the next
// restart. A fake chat process and a manual clock; nothing real is started.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { ChatMessage } from '../shared/foundation/chat';
import { ClaudeSessionPool, chatSessionKey } from '../electron/brain/session-pool';
import type { CompanionClaudeTask } from '../electron/brain/claude-session';
import { ClaudeTurnError, type ClaudeChatProcess } from '../electron/brain/claude-process';
import { PROBE_RESTARTS, ScreenGlance } from '../electron/senses/screen-glance';
import type { ForegroundReading } from '../electron/senses/foreground-app';
import { FULLSCREEN_GOOD_LINES, WindowsFullscreenProbe } from '../electron/unbound/fullscreen-watch';
import type { HelperSpawn } from '../electron/unbound/off-main-spawn';

const MINUTE = 60_000, HOUR = 60 * MINUTE;

/** One character in one conversation. While `broken`, every kept process dies before her first word. */
function chat() {
  const who = { id: 'one' };
  const state = { broken: false, clock: 0, started: 0, perMessage: 0, failed: 0 };
  const process = () => ({
    alive: true, busy: false, turnsStarted: 0, lastUsage: null, folder: '.',
    async settled() {}, close() { this.alive = false; }, supersede() { return false; },
    async runTurn(_line: string, _signal: AbortSignal, emit: (type: 'delta', text: string) => void) {
      this.turnsStarted++;
      if (state.broken) { this.alive = false; throw new ClaudeTurnError('ended', 'crash'); }
      emit('delta', 'yes'); return { output: 'yes', superseded: false };
    },
  });
  const pool = new ClaudeSessionPool({
    enabled: true, binary: async () => 'claude', chattedBefore: () => false, provider: () => ({ kind: 'claude', model: 'haiku' }),
    startProcess: async () => { state.started++; return process() as unknown as ClaudeChatProcess; },
    perMessage: async (_task, _signal, emit) => { state.perMessage++; emit('delta', 'yes'); },
    maxTurns: 1_000, maxChars: 10_000_000, now: () => state.clock, timers: { set: () => 0, clear: () => {} }, log: () => {},
    turn: () => ({ characterId: who.id, providerScope: 'p', accepted: 'k', chat: chatSessionKey(who.id, 'p', 'c') }),
    stage: () => ({ characterId: who.id, providerScope: 'p' }),
  });
  let history: ChatMessage[] = [], replies = 0;
  const say = async (text: string): Promise<boolean> => {
    const messages: ChatMessage[] = [...history, { role: 'user', content: text }];
    const task: CompanionClaudeTask = { kind: 'chat', model: 'haiku', workingDirectory: '.', writable: false, prompt: 'unused', imageDataUrls: [], replyId: `r${++replies}`,
      session: { key: 'k', basePersona: 'p', persona: 'p', messages } };
    try { const { output } = await pool.stream(task, new AbortController().signal, () => {}); history = [...messages, { role: 'assistant', content: output }]; return true; }
    catch { state.failed++; return false; }
  };
  /** Another character comes on stage: a conversation of her own. */
  const switchTo = (id: string) => { who.id = id; history = []; pool.close('context'); };
  return { pool, state, say, switchTo };
}

test('a bad moment of the chat process costs the kept process for minutes, not until the app is restarted', async () => {
  const w = chat();
  assert.equal(await w.say('hello'), true);
  w.state.broken = true;
  await w.say('one'); await w.say('two');
  assert.equal(w.pool.active, false, 'after two failures in a row each message has a process of its own');
  w.state.broken = false;
  assert.equal(await w.say('right after'), true);
  assert.equal(w.state.perMessage, 1);
  w.state.clock += HOUR;
  w.state.started = w.state.perMessage = 0;
  for (let line = 0; line < 100; line++) { assert.equal(await w.say(`line ${line}`), true); w.state.clock += MINUTE; }
  assert.deepEqual({ kept: w.state.started, each: w.state.perMessage }, { kept: 1, each: 0 }, 'one process for the hundred lines after it');
});

test('where the kept process never works, the user pays for the new tries with no message, and they get rarer', async () => {
  const w = chat();
  w.state.broken = true;
  await w.say('one'); await w.say('two');
  const failed = w.state.failed;
  w.state.started = w.state.perMessage = 0;
  let lines = 0;
  for (let at = 0; at < 48 * HOUR; at += 10 * MINUTE) { assert.equal(await w.say(`line ${++lines}`), true); w.state.clock += 10 * MINUTE; }
  assert.equal(w.state.failed, failed, 'every line is answered');
  assert.equal(w.state.perMessage, lines);
  assert.ok(w.state.started <= 40, `${w.state.started} processes started for nothing in two days`);
});

test('a new try costs the user nothing also after she was switched to another character', async () => {
  const w = chat();
  w.state.broken = true;
  await w.say('one'); await w.say('two');
  const failed = w.state.failed;
  for (let round = 0; round < 6; round++) {
    w.state.clock += 5 * HOUR;
    w.switchTo(`her-${round}`);
    assert.equal(await w.say('first to her'), true, `switch ${round}`);
    assert.equal(await w.say('second to her'), true, `switch ${round}`);
  }
  assert.equal(w.state.failed, failed, 'every line is answered');
});

test('the clock set back does not keep the kept process off', async () => {
  const w = chat();
  w.state.clock = 100 * HOUR;
  w.state.broken = true;
  await w.say('one'); await w.say('two');
  w.state.broken = false; w.state.clock = HOUR;
  assert.equal(w.pool.active, true);
});

test('the helper that reads the program in front may die once a day for a week: she still knows what you are doing', () => {
  let clock = 0, starts = 0, ended = () => {}, read: (value: ForegroundReading) => void = () => {};
  const timers: { at: number; run: () => void }[] = [];
  const glance = new ScreenGlance({
    probe: { start: (reading: (value: ForegroundReading) => void, over: () => void) => { starts++; read = reading; ended = over; }, stop: () => {} },
    clock: () => clock, setTimeout: (run: () => void, ms: number) => { const timer = { at: clock + ms, run }; timers.push(timer); return timer; },
    clearTimeout: (timer: unknown) => { const at = timers.indexOf(timer as (typeof timers)[number]); if (at >= 0) timers.splice(at, 1); },
  } as unknown as ConstructorParameters<typeof ScreenGlance>[0]);
  const wait = (ms: number) => { clock += ms; for (const timer of timers.splice(0)) if (timer.at <= clock) timer.run(); else timers.push(timer); };
  glance.setSharing(true);
  const known: (string | null)[] = [];
  for (let day = 0; day < 7; day++) {
    for (let at = 0; at < 24 * HOUR; at += MINUTE) { clock += MINUTE; if (starts > day) read({ exe: 'Code.exe' }); }
    known.push(glance.rough());
    ended(); wait(MINUTE);
  }
  assert.deepEqual(known, Array(7).fill('code'));
  // One that dies at once, every time, is still given up.
  starts = 0;
  for (let round = 0; round < 10; round++) { ended(); wait(MINUTE); }
  assert.ok(starts <= PROBE_RESTARTS, `${starts} starts`);
});

test('the helper that sees full-screen programs ends while she is out: it is started again, rarely when it cannot run, never after she went in', () => {
  let starts = 0, end = () => {}, say: (text: string) => void = () => {};
  const waits: number[] = [], timers: (() => void)[] = [], heard: string[] = [];
  const spawn = (() => { starts++; return { ended: false, onData: (listen: typeof say) => { say = listen; }, onExit: (listen: () => void) => { end = listen; }, kill: () => {} }; }) as unknown as HelperSpawn;
  const probe = new WindowsFullscreenProbe(spawn, 'win32', undefined, { set: (run, ms) => { waits.push(ms); timers.push(run); return run; }, clear: run => { timers.splice(timers.indexOf(run as () => void), 1); } });
  probe.start(value => { heard.push(value); });
  say('5\n'); end();
  assert.deepEqual(heard, ['clear', 'unknown']);
  timers.shift()?.();
  say('3\n'.repeat(FULLSCREEN_GOOD_LINES)); // it read for a good while: its next end counts as the first
  assert.deepEqual(heard, ['clear', 'unknown', 'fullscreen'], 'she knows of the film again');
  waits.length = 0;
  for (let round = 0; round < 12; round++) { end(); timers.shift()?.(); }
  assert.deepEqual([waits[0], waits[1], waits.at(-1)], [5_000, 10_000, 300_000]);
  end(); probe.stop();
  assert.equal(timers.length, 0);
  assert.equal(starts, 14);
});

test('a full-screen helper that says one line and dies every time is not started every five seconds for days', () => {
  let end = () => {}, say: (text: string) => void = () => {};
  const waits: number[] = [], timers: (() => void)[] = [];
  const spawn = (() => ({ ended: false, onData: (listen: typeof say) => { say = listen; }, onExit: (listen: () => void) => { end = listen; }, kill: () => {} })) as unknown as HelperSpawn;
  const probe = new WindowsFullscreenProbe(spawn, 'win32', undefined, { set: (run, ms) => { waits.push(ms); timers.push(run); return run; }, clear: () => {} });
  probe.start(() => {});
  for (let round = 0; round < 12; round++) { say('5\n'); end(); timers.shift()?.(); }
  assert.equal(waits.at(-1), 300_000, `${waits.join(' ')}`);
  probe.stop();
});
