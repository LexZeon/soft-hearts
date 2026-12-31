// no-pet-ok-file: the call owner value 'pet' (the companion window) and the existing host port names
// I-298:
// the setting 「通话多久没人说话就挂断」 (callHangUpMin: 永不 by default, or 2 / 5 / 15 / 30 minutes), the controller's silence end,
// the agent channel's set_setting, and the two checks the user was promised: keeping her process warm spends nothing while nobody
// speaks, and the signs of a call that is on do not go away by themselves. Fake clock, fake ports, fake processes; no Electron.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { AppSettings } from '../shared/foundation/settings';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { callHangUpChoices, callHangUpMinutes, callHangUpMs } from '../shared/foundation/call-hang-up';
import { AGENT_SETTINGS } from '../shared/safety/agent-channel';
import { CAPABILITIES, capabilityChannel } from '../shared/settings/capabilities';
import { VoiceCallController } from '../electron/voice/voice-call/controller';
import { VoiceCallHost } from '../electron/voice/voice-call/host';
import { validateSettings } from '../electron/settings/validation';
import { settingsSaveForm, validateSettingsSave } from '../electron/settings/save-form';
import { AgentToolRegistry, AGENT_MAX_RESULT_BYTES } from '../electron/safety/agent-channel/registry';
import { createAppTools } from '../electron/safety/agent-channel/app-tools';
import { createHostBridge, type IpcHandler } from '../electron/safety/agent-channel/bridge';
import { ClaudeSessionPool, chatSessionKey } from '../electron/brain/session-pool';
import type { CompanionClaudeTask } from '../electron/brain/claude-session';
import type { ClaudeChatProcess } from '../electron/brain/claude-process';
import type { ChatMessage } from '../shared/foundation/chat';
import ts from 'typescript';
import { WIRING_PRELUDE, wiringCallArguments } from './helpers/wiring-source';

const MIN = 60_000;

// ---------------------------------------------------------------- a call with a fake clock

function call(over: { hangUp?: number | undefined } = {}) {
  let now = 0;
  const hangUp = { minutes: over.hangUp ?? 0 };
  const state = { voice: { on: false, owner: null as 'pet' | 'controls' | null }, shown: true, asleep: false };
  const journal: Array<Record<string, unknown>> = [], warm: boolean[] = [];
  const timers: Array<{ fn: () => void; live: boolean }> = [];
  const c = new VoiceCallController({
    now: () => now, timers: { set: fn => { const t = { fn, live: true }; timers.push(t); return t; }, clear: handle => { (handle as { live: boolean }).live = false; } },
    voiceInput: () => ({ ...state.voice }),
    turnOnVoice: owner => { state.voice = { on: true, owner }; return true; },
    turnOffVoice: () => { state.voice = { on: false, owner: null }; },
    windowShown: () => state.shown, asleep: () => state.asleep, fillers: () => null, keepWarm: on => warm.push(on),
    silenceHangUpMs: () => callHangUpMs(hangUp.minutes), publish: () => {}, journal: entry => journal.push(entry as Record<string, unknown>),
  });
  /** Moves the clock by whole seconds, running the call's own once-a-second check as the app does. */
  const advance = (ms: number) => { const end = now + ms; while (now < end) { now += 1000; for (const t of timers.splice(0)) if (t.live) t.fn(); } };
  return { c, state, hangUp, advance, journal, warm, at: () => now };
}

test('永不 (the default): a call nobody speaks in is still on 10 hours later', async () => {
  const h = call();
  await h.c.start('pet', 'button');
  h.advance(31 * MIN);
  assert.equal(h.c.on, true, 'past the old 150 s, and past the longest choice (30 min)');
  h.advance(10 * 60 * MIN);
  assert.equal(h.c.on, true, '10 hours of nobody speaking');
  assert.equal(h.c.view().ended, null);
  assert.ok(!h.journal.some(entry => entry.event === 'end'));
});

test('5 分钟: it ends at 5 minutes of silence as \'silence\', not a second before; speaking, her reply and a turn restart the clock', async () => {
  const h = call({ hangUp: 5 });
  await h.c.start('pet', 'button');
  h.advance(5 * MIN - 1000);
  assert.equal(h.c.on, true, '4:59');
  h.advance(1000);
  assert.equal(h.c.on, false, '5:00');
  assert.equal(h.c.view().ended, 'silence');
  assert.equal(h.journal.at(-1)!.reason, 'silence');
  assert.deepEqual(h.warm, [true, false]);
  // The same clock as before the setting: the user's verified speech start, a handed-over turn, talking over her, and her reply sounding each restart it.
  for (const restart of [(c: VoiceCallController) => c.heard(), (c: VoiceCallController) => c.turn(), (c: VoiceCallController) => c.bargeIn(), (c: VoiceCallController) => c.spoke()]) {
    const g = call({ hangUp: 5 });
    await g.c.start('pet', 'button');
    g.advance(4 * MIN); restart(g.c); g.advance(4 * MIN);
    assert.equal(g.c.on, true, 'eight minutes in, four since the last sound');
    g.advance(MIN);
    assert.equal(g.c.on, false, 'five since the last sound');
  }
});

test('every choice ends the call at its own minutes', async () => {
  for (const minutes of VOICE_CALL_KNOBS.hangUp.choicesMin) {
    const h = call({ hangUp: minutes });
    await h.c.start('pet', 'button');
    h.advance(minutes * MIN - 1000);
    assert.equal(h.c.on, true, `${minutes} min: not yet`);
    h.advance(1000);
    assert.equal(h.c.view().ended, 'silence', `${minutes} min`);
  }
});

test('changing the setting in the middle of a call takes effect at its next check, both ways', async () => {
  const shorter = call();
  await shorter.c.start('pet', 'button');
  shorter.advance(3 * MIN);
  assert.equal(shorter.c.on, true, '永不: still on at 3 minutes');
  shorter.hangUp.minutes = 2; // already 3 minutes quiet: the next check ends it
  shorter.advance(1000);
  assert.equal(shorter.c.view().ended, 'silence');
  const longer = call({ hangUp: 2 });
  await longer.c.start('pet', 'button');
  longer.advance(2 * MIN - 1000);
  longer.hangUp.minutes = 0; // turned to 永不 one second before it would have ended
  longer.advance(60 * MIN);
  assert.equal(longer.c.on, true);
  longer.hangUp.minutes = 5; // and back: counted from the last sound, not from the change
  longer.advance(1000);
  assert.equal(longer.c.view().ended, 'silence');
});

test('the other ends still fire with 永不: voice input off, the window hidden, she falls asleep, the user hangs up, the app quits', async () => {
  for (const [change, reason] of [
    [(h: ReturnType<typeof call>) => { h.state.voice = { on: false, owner: null }; }, 'voice-off'],
    [(h: ReturnType<typeof call>) => { h.state.shown = false; }, 'hidden'],
    [(h: ReturnType<typeof call>) => { h.state.asleep = true; }, 'asleep'],
  ] as const) {
    const h = call();
    await h.c.start('pet', 'button');
    h.advance(45 * MIN);
    change(h);
    assert.equal(h.c.check(), reason);
    assert.equal(h.c.on, false);
  }
  const user = call();
  await user.c.start('pet', 'button');
  user.advance(45 * MIN);
  assert.equal(user.c.stop('user').ended, 'user');
  const quit = call();
  await quit.c.start('pet', 'button');
  quit.c.dispose();
  assert.equal(quit.c.view().ended, 'quit');
});

test('a port that throws or answers nonsense means 永不, never a surprise hang-up', async () => {
  for (const answer of [() => { throw Error('x'); }, () => NaN, () => -5, () => 0, () => undefined as unknown as number]) {
    const h = call();
    const odd = new VoiceCallController({ now: () => h.at(), voiceInput: () => ({ on: true, owner: 'pet' }), turnOnVoice: () => true, turnOffVoice() {}, windowShown: () => true, asleep: () => false,
      fillers: () => null, keepWarm() {}, publish() {}, silenceHangUpMs: answer as () => number | null,
      timers: { set: () => 0, clear() {} } });
    await odd.start('pet', 'button');
    h.advance(3 * 60 * MIN);
    assert.equal(odd.check(), null);
    assert.equal(odd.on, true);
  }
});

test('switching character keeps the call on (with 永不, and with a time: only time matters)', async () => {
  let character = 'mumi', now = 0;
  const settings = { minutes: 5 };
  const host = new VoiceCallHost({ now: () => now, timers: { set: () => 0, clear() {} }, media: () => ({ voiceInput: true, voiceOwner: 'pet' }),
    turnOnVoice: () => true, turnOffVoice() {}, windowShown: () => true, asleep: () => false, ttsConfig: () => null, characterId: () => character,
    mood: () => ({}), keepWarm() {}, broadcast() {}, journal() {}, directory: () => null,
    synthesize: async () => {} });
  host.hangUpAfter(() => callHangUpMs(settings.minutes));
  await host.set('pet', true);
  now = 2 * MIN; character = 'gene'; // she is not the one the call began with
  assert.equal(host.controller.check(), null);
  assert.equal(host.on, true, 'a character switch is not an end');
  settings.minutes = 0;
  now = 60 * MIN; character = 'mumi';
  assert.equal(host.controller.check(), null);
  assert.equal(host.on, true, '永不: an hour and two switches later');
  host.dispose();
});

test('the app\'s wiring hands the call the setting as it is now: a change in the saved settings reaches a call already on', async () => {
  // Reads as text (test-affected selects this test when they change): 'electron/wiring/senses-voice-input-wiring.ts'.
  const [argument] = wiringCallArguments('voiceCall.hangUpAfter');
  const code = ts.transpileModule(`${WIRING_PRELUDE}\nreturn (${argument});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const store = { current: { callHangUpMin: 0 } as { callHangUpMin?: number } };
  const source = new Function('store', 'callHangUpMs', code)(store, callHangUpMs) as () => number | null;
  assert.equal(source(), null, '永不');
  store.current.callHangUpMin = 5;
  assert.equal(source(), 5 * MIN, 'the settings as they are now, not as they were');
  delete store.current.callHangUpMin;
  assert.equal(source(), null, 'an older file: 永不');
  let now = 0;
  const host = new VoiceCallHost({ now: () => now, timers: { set: () => 0, clear() {} }, media: () => ({ voiceInput: true, voiceOwner: 'pet' }),
    turnOnVoice: () => true, turnOffVoice() {}, windowShown: () => true, asleep: () => false, ttsConfig: () => null, characterId: () => 'c',
    mood: () => ({}), keepWarm() {}, broadcast() {}, journal() {}, directory: () => null, synthesize: async () => {} });
  host.hangUpAfter(source);
  await host.set('pet', true);
  now = 3 * 60 * MIN;
  assert.equal(host.controller.check(), null, 'no setting: three hours on');
  store.current.callHangUpMin = 2;
  assert.equal(host.controller.check(), 'silence', 'picked 2 minutes in the settings while the call was on');
  host.dispose();
});

// ---------------------------------------------------------------- the setting: vocabulary, saved file, form, catalog

test('the vocabulary: 永不 and the knob\'s minutes; anything else reads as 永不', () => {
  assert.deepEqual(callHangUpChoices().map(choice => choice.value), [0, 2, 5, 15, 30]);
  assert.deepEqual(callHangUpChoices().map(choice => choice.label), ['永不（默认）', '2 分钟', '5 分钟', '15 分钟', '30 分钟']);
  for (const bad of [undefined, null, 'never', '5', 7, -1, 5.5, NaN, {}, []]) assert.equal(callHangUpMinutes(bad), 0, String(bad));
  for (const good of [2, 5, 15, 30]) assert.equal(callHangUpMinutes(good), good);
  assert.equal(callHangUpMs(0), null);
  assert.equal(callHangUpMs(5), 5 * MIN);
  assert.equal(callHangUpMs(undefined), null);
  assert.equal(DEFAULT_SETTINGS.callHangUpMin, 0, 'the default is 永不 (not the old 150 s)');
});

test('an older profile has no such key and reads as 永不; a stored choice is kept; a bad one reads as 永不', () => {
  const old = structuredClone(DEFAULT_SETTINGS) as Partial<AppSettings> & Record<string, unknown>; delete old.callHangUpMin;
  assert.equal(validateSettings(old).callHangUpMin, 0);
  for (const bad of ['5', 7, null, {}, -2]) assert.equal(validateSettings({ ...old, callHangUpMin: bad }).callHangUpMin, 0);
  for (const good of [2, 5, 15, 30]) assert.equal(validateSettings({ ...old, callHangUpMin: good }).callHangUpMin, good);
});

test('a settings save from a window that does not send it (or sends nonsense) keeps the stored choice', () => {
  const stored = { ...structuredClone(DEFAULT_SETTINGS), callHangUpMin: 15 } as AppSettings;
  const form = structuredClone(stored) as unknown as Record<string, unknown>;
  delete form.callHangUpMin;
  assert.equal(validateSettingsSave(form, stored).callHangUpMin, 15, 'absent: stays');
  assert.equal(validateSettingsSave({ ...form, callHangUpMin: 'soon' }, stored).callHangUpMin, 15, 'nonsense: stays');
  assert.equal(validateSettingsSave({ ...form, callHangUpMin: 0 }, stored).callHangUpMin, 0, 'an explicit 永不 is a choice');
  assert.equal(validateSettingsSave({ ...form, callHangUpMin: 5 }, stored).callHangUpMin, 5);
  assert.equal((settingsSaveForm(form, stored) as Record<string, unknown>).callHangUpMin, 15);
});

test('the catalog, the knob, the capability list and the settings page agree on the choices', () => {
  const spec = AGENT_SETTINGS.find(item => item.id === 'voice_call_hang_up');
  assert.ok(spec && spec.kind === 'enum', 'in the catalog as an enum');
  assert.equal(spec.tier, 'reversible');
  assert.equal(spec.confirmWhen, undefined, 'a plain choice: no user words, no dialog');
  assert.equal(spec.consent, undefined);
  assert.deepEqual(spec.choices.map(choice => [choice.value, choice.label]), callHangUpChoices().map(choice => [choice.value, choice.label]), 'the catalog lists the knob\'s choices');
  const entry = CAPABILITIES.find(item => item.id === 'voice_call_hang_up')!;
  assert.equal(entry.level, 'direct');
  assert.ok(capabilityChannel(entry), 'the handbook lists how to change it');
  const layout = readFileSync(new URL('../src/settings/layout.ts', import.meta.url), 'utf8');
  assert.match(layout, /<select id="call-hang-up"/u, 'the settings page has the select');
  assert.match(layout, /callHangUpChoices\(\)\.map/u, 'its options come from the knob\'s list');
  assert.match(readFileSync(new URL('../src/wiring/settings-wiring.ts', import.meta.url), 'utf8'), /"call-hang-up"\)\.onchange/u, 'and it saves');
});

// ---------------------------------------------------------------- the agent channel

function channel() {
  let settings: AppSettings = structuredClone(DEFAULT_SETTINGS);
  const saves: AppSettings[] = [];
  const handlers: Record<string, (...args: any[]) => unknown> = {
    getSettings: () => structuredClone(settings),
    saveSettings: next => { settings = validateSettings(structuredClone(next), settings); saves.push(settings); return settings; },
    getCharacterCards: () => ({ activeId: 'c', cards: [{ id: 'c', name: '小桃' }] }),
  };
  const operations = new Map<string, IpcHandler>(Object.entries(handlers).map(([name, run]) => [name, (_event: any, ...args: unknown[]) => run(...args)]));
  const window = (id: number) => ({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, webContents: { id, isDestroyed: () => false, send() {} } });
  const bridge = createHostBridge({ version: () => '0', controls: () => window(11), pet: () => window(12), operations,
    admit: (guard, run) => { guard(); return run(); }, importCharacterCard: async () => { throw new Error('x'); },
    loadModel: async () => { throw new Error('x'); }, commitPetBoolean: async () => { throw new Error('x'); }, commitReadoutVolume: async () => { throw new Error('x'); },
    commitBreath: async () => { throw new Error('x'); }, replyLatency: () => [], broadcast: () => {}, interconnected: () => true });
  const tools = createAppTools({ ...bridge, now: () => 0 });
  const asked: unknown[] = [];
  const registry = new AgentToolRegistry(tools, { enabled: () => true, interconnect: () => true, confirm: async request => { asked.push(request); return true; }, notice: () => {}, called: () => {} });
  return { call: (name: string, args: unknown): Promise<any> => registry.call(name, args), settings: () => settings, asked, saves };
}

test('the agent channel reads it (永不 by default) and sets it with no words and no dialog; a value that is not a choice is refused', async () => {
  const h = channel();
  const read = async () => (await h.call('list_settings', {})).result.settings.find((item: any) => item.id === 'voice_call_hang_up');
  const listed = await h.call('list_settings', {});
  assert.equal(listed.ok, true, JSON.stringify(listed));
  assert.ok(Buffer.byteLength(JSON.stringify(listed.result)) < AGENT_MAX_RESULT_BYTES * 0.9, 'list_settings keeps room under the result limit: a setting more must not make it "too large" (trim the words of long ones, or raise the limit with its wire check)');
  assert.equal((await read()).value, 0);
  const set = await h.call('set_setting', { id: 'voice_call_hang_up', value: 5 });
  assert.equal(set.ok, true, JSON.stringify(set));
  assert.equal(h.settings().callHangUpMin, 5);
  assert.equal((await read()).value, 5);
  assert.deepEqual(h.asked, [], 'no dialog');
  assert.equal((await h.call('set_setting', { id: 'voice_call_hang_up', value: 7 })).ok, false);
  assert.equal((await h.call('set_setting', { id: 'voice_call_hang_up', value: 'never' })).ok, false);
  assert.equal(h.settings().callHangUpMin, 5, 'a refused value changes nothing');
  assert.equal((await h.call('set_setting', { id: 'voice_call_hang_up', value: 0 })).ok, true);
  assert.equal(h.settings().callHangUpMin, 0);
});

// ---------------------------------------------------------------- she keeps costing nothing while a call sits silent

class FakeProcess {
  alive = true; busy = false; turnsStarted = 0; lastUsage = null; folder = '.';
  readonly sent: string[] = [];
  constructor(readonly model: string, readonly id: number) {}
  async settled() {}
  close() { this.alive = false; }
  async runTurn(line: string, _signal: AbortSignal, emit: (type: 'delta', text: string) => void) { this.turnsStarted++; this.sent.push(line); emit('delta', '嗯'); return { output: '嗯', superseded: false }; }
}
const flush = async () => { for (let index = 0; index < 5; index++) await new Promise(resolve => setImmediate(resolve)); };

test('keeping her process warm for a call spends nothing while nobody speaks: no process started, nothing written, hours on end; the next turn is on the same warm process', async () => {
  let clock = 0, next = 0;
  const timers = new Map<number, { due: number; callback: () => void }>();
  const processes: FakeProcess[] = [];
  const pool = new ClaudeSessionPool({
    enabled: true, binary: async () => 'claude', chattedBefore: () => false, provider: () => ({ kind: 'claude', model: 'haiku' }),
    startProcess: async process => { const made = new FakeProcess(process.model, processes.length); processes.push(made); return made as unknown as ClaudeChatProcess; },
    now: () => clock, timers: { set: (callback, ms) => { timers.set(++next, { due: clock + ms, callback }); return next; }, clear: handle => { timers.delete(handle as number); } },
    idleMs: 600_000, hiddenIdleMs: 180_000, maxWarm: 3, log: () => {},
    timing: { dispatched: () => {}, firstDelta: () => {} },
    turn: () => ({ characterId: 'one', providerScope: 'p', accepted: 'one|0', chat: chatSessionKey('one', 'p', 'c-one') }),
    stage: () => ({ characterId: 'one', providerScope: 'p' }),
  });
  const advance = (ms: number) => {
    const until = clock + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, timer]) => timer.due <= until).sort((a, b) => a[1].due - b[1].due)[0];
      if (!due) break;
      timers.delete(due[0]); clock = due[1].due; due[1].callback();
    }
    clock = until;
  };
  const history: ChatMessage[] = [];
  const say = async (text: string) => {
    history.push({ role: 'user', content: text } as ChatMessage);
    const task: CompanionClaudeTask = { kind: 'chat', model: 'haiku', workingDirectory: '.', writable: false, prompt: 'unused', imageDataUrls: [], replyId: `r${clock}`,
      session: { key: 'one|0', basePersona: 'one', persona: 'one', messages: [...history] } };
    const reply = await pool.stream(task, new AbortController().signal, () => {});
    history.push({ role: 'assistant', content: '嗯' } as ChatMessage);
    return reply;
  };
  await say('你好');
  pool.holdWarm(true); // the call starts
  await flush();
  const made = processes.length, sent = processes.map(process => process.sent.length);
  advance(8 * 60 * MIN); // eight hours of nobody speaking
  await flush();
  assert.equal(processes.length, made, 'no process was started on a timer');
  assert.deepEqual(processes.map(process => process.sent.length), sent, 'nothing was written to any process: no request, no ping');
  assert.equal(processes.filter(process => process.alive).length, 1, 'the one warm process is still up');
  await say('我回来了');
  assert.equal(processes.length, made, 'her next turn runs on the warm process');
  pool.holdWarm(false);
  advance(11 * MIN);
  assert.equal(processes.filter(process => process.alive).length, 0, 'after hang-up the idle rule closes it as before');
  pool.dispose();
});
