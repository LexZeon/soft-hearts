// DeepSeek c642, the call and listening half (docs/claude/2026-12-25-audit-c642-643-call.md). Fakes only: no microphone, window or model.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { CallAddOn } from '../electron/voice/voice-call/add-on';
import { VoiceCallHost, type VoiceCallHostPorts } from '../electron/voice/voice-call/host';
import { SettleWhenQuiet } from '../electron/voice/settle-when-quiet';
import { VoiceHandover } from '../electron/voice/voice-handover';
import { CharacterSwitchGate } from '../electron/cards/character-switch';
import { VoiceChatHost } from '../electron/voice/voice-chat-host';
import { SpeakingOwners } from '../electron/voice/speaking-owners';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { t as ui } from '../shared/foundation/ui-language';
import { encodeWav } from '../src/senses/voice-pcm';
import { until } from './helpers/until';

const turns = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise(resolve => setImmediate(resolve)); };
/** The two clocks under the test's hand. */
function clocks(t: TestContext) {
  const at = { wall: 1_800_000_000_000, run: 50_000 };
  t.mock.method(Date, 'now', () => at.wall);
  t.mock.method(performance, 'now', () => at.run);
  return at;
}
function callHost(over: Partial<VoiceCallHostPorts> = {}): VoiceCallHost {
  let voice = false;
  return new VoiceCallHost({
    now: () => Date.now(),
    timers: { set: () => 0, clear() {} }, media: () => ({ voiceInput: voice, voiceOwner: voice ? 'controls' : null }),
    turnOnVoice: () => { voice = true; return true; }, turnOffVoice: () => { voice = false; }, windowShown: () => true, asleep: () => false,
    ttsConfig: () => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system' }), characterId: () => 'c1', mood: () => ({}), keepWarm() {},
    broadcast() {}, journal() {}, directory: () => null, synthesize: async () => {}, ...over,
  });
}

test('a line begun before her voice still joins when the earlier wait for her voice runs out', async () => {
  let now = 0;
  const timers: { at: number; fn: () => void; live: boolean }[] = [];
  const addOn = new CallAddOn({ now: () => now, inCall: () => true, knobs: { addOn: { holdMs: 6000 } },
    timers: { set: (fn, ms) => { const timer = { at: now + ms, fn, live: true }; timers.push(timer); return timer; }, clear: handle => { (handle as { live: boolean }).live = false; } } });
  const run = async (to: number) => { now = to; for (const timer of [...timers].sort((a, b) => a.at - b.at)) if (timer.live && timer.at <= now) { timer.live = false; timer.fn(); } await turns(2); };
  addOn.handed('r1', 'controls');
  let result: string | null = null;
  void addOn.hold('r1', new AbortController().signal, true).then(value => { result = value; });
  now = 5500; addOn.speechStart();
  now = 5600; addOn.voiced('r1');
  await run(6000);
  assert.equal(result, null, 'still held');
  assert.equal(addOn.request('r1'), true, 'the line may still join');
  await turns(2); assert.equal(result, 'add-on');
  // and with no line in the end, it is released a full wait after her voice started
  addOn.handed('r2', 'controls'); result = null;
  void addOn.hold('r2', new AbortController().signal, true).then(value => { result = value; });
  now = 11_500; addOn.speechStart(); now = 11_600; addOn.voiced('r2');
  await run(17_600);
  assert.equal(result, 'voiced');
});

test('C816 call duration and mood use the whole running interval despite forward and backward adjustments', async t => {
  const at = clocks(t);
  for (const [minutes, jump] of [[2, 60], [11, -60], [10, 0]]) {
    const seconds: number[] = [], moments: string[] = [];
    const call = callHost({ journal: row => { if (row.event === 'end') seconds.push(row.seconds); } });
    call.hangUpAfter(() => null);
    call.feltBy({ speaking: () => false, moment: kind => { moments.push(kind); } });
    await call.set('controls', true);
    assert.equal(call.controller.since, at.wall, 'time of day is still wall time');
    for (let i = 0; i < 6; i++) {
      at.run += minutes * 10_000; at.wall += minutes * 10_000;
      call.turn();
    }
    at.wall += jump * 60_000;
    await call.set('controls', false);
    assert.deepEqual(seconds, [minutes * 60]);
    assert.deepEqual(moments, minutes < 10 ? ['call-started'] : ['call-started', 'call-long']);
  }
});

test('a silent call still hangs up after its running time when the computer\'s clock was put back, and after a sleep the run clock did not count', async t => {
  const at = clocks(t);
  for (const slept of [false, true]) {
    const call = callHost();
    call.hangUpAfter(() => 5 * 60_000);
    await call.set('controls', true);
    if (slept) at.wall += 3_600_000; else { at.wall -= 3_600_000; at.run += 5 * 60_000 + 1_000; }
    assert.equal(call.controller.check(), 'silence', slept ? 'asleep for an hour' : 'clock put back');
  }
});

test('a change waiting for her to be quiet still runs at its cap when the clock was put back', async t => {
  const at = clocks(t);
  let tick: (() => void) | null = null, ran = 0;
  const gate = new SettleWhenQuiet({ busy: () => 'replying', every: (_ms, look) => { tick = look; return () => {}; } });
  gate.run('connection', () => { ran++; });
  at.wall -= 3_600_000; at.run += 10 * 60_000 + 1_000;
  tick!();
  await turns();
  assert.equal(ran, 1);
});

test('the wait for the chat slot after a switch ends by running time, whatever the clock says', async t => {
  const real = Date.now.bind(Date);
  let offset = 0;
  t.mock.method(Date, 'now', () => real() + offset);
  const handover = new VoiceHandover({ arrive() {}, draft() {}, hear: async () => '', unheard() {} });
  const abort = new AbortController();
  let value: boolean | undefined;
  const waiting = handover.slot(() => false, abort.signal, 150).then(v => { value = v; }, () => {});
  offset = -3_600_000;
  try { await until(() => value === false, 'the slot gave up', 20_000); } finally { abort.abort(); await waiting; }
});

test('a voice turn that could not be saved gives the words back and does not stay held: four of those do not end voice input', async () => {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.provider.kind = 'claude'; settings.provider.model = 'haiku'; settings.voice.enabled = true;
  const events: { type: string; text?: string }[] = [];
  let created = 0;
  const host = new VoiceChatHost({
    broadcast: (event: unknown) => { events.push(event as { type: string; text?: string }); }, memoryChanged() {}, windowVisible: () => true,
    media: () => ({ voiceInput: true, voiceOwner: 'controls' as const }), turnOffVoiceInput() {}, speechScope: () => 'scope', settings: () => settings,
    companion: () => ({ beginVoiceGroup: async () => {
      const id = `group-${++created}`;
      return { id, scope: { characterId: 'c1', providerScope: 'claude' }, recordId: `rec-${created}`,
        extend: async () => { throw new Error('closed'); }, settle: async () => { throw new Error('closed'); }, finish: async () => {}, speechMood: () => null,
        beginLeg: async (leg: { throughSeq: number }, emit: (text: string) => void) => ({ persona: 'P', early: false, base: 0, scope: { characterId: 'c1', providerScope: 'claude' },
          id: `reply-${leg.throughSeq}-${created}`, withCurrentRecall: (p: string) => p, settingProposal: () => null, discard: () => 0, commit() {},
          push: (text: string) => emit(text), finish: async () => ({ status: 'complete', coveredThroughSeq: leg.throughSeq, hasAppraisal: false }) }) };
    } }),
    ambient: () => null, reserveChat: () => true, releaseChat() {}, userTurn() {}, activityChanged() {}, cancelProactive() {},
    claude: { stream: async (_task: unknown, _signal: unknown, emit: (type: 'delta', text: string) => void) => { emit('delta', '我在呢。'); return { superseded: false, output: '我在呢。' }; } },
    languageProfile: () => null, chatDirectory: () => 'tmp', tempDirectory: () => 'tmp',
    transcribe: async () => '你好呀', stopReading() {}, prepareSpeech() {},
  } as never);
  const say = () => {
    const binding = host.open(77, 'controls');
    host.pipeline.submit(77, { captureSessionId: binding.captureSessionId, captureSeq: 1, wav: encodeWav(new Float32Array(1600).fill(0.2)) });
    host.pipeline.finishSpeaking(77, binding.captureSessionId);
  };
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      events.length = 0; say();
      await until(() => events.some(event => event.type === 'draft' && event.text === '你好呀'), `turn ${attempt + 1}: the words are back in the box`);
      await turns();
      assert.ok(events.some(event => event.type === 'row'), `turn ${attempt + 1}: the line was taken (the buffer of unsent words is not full)`);
    }
  } finally { host.dispose(); await host.drain(); }
});

test('a speaking lease that runs out with her short sound on ends the sound too, once', () => {
  const timers = new Map<number, () => void>(), ended: { speaking: boolean; filler: boolean }[] = [];
  let id = 0;
  const owners = new SpeakingOwners({ ended: value => ended.push(value), setTimer: run => { timers.set(++id, run); return id; }, clearTimer: key => { timers.delete(key as number); } });
  owners.add(1); owners.filler(1, true);
  timers.get(1)!();
  owners.gone(1);
  assert.deepEqual(ended, [{ speaking: false, filler: true }]);
});

/** A window's call controls on a fake page, over what the host is asked. */
async function page(held?: { pause(): void; resume(): void }) {
  class Element {
    textContent = ''; title = ''; hidden = false; disabled = false; className = ''; type = ''; onclick: ((event?: unknown) => void) | null = null; onkeydown: unknown = null;
    classList = { toggle() {}, add() {}, remove() {}, contains: () => false };
    readonly children: Element[] = [];
    setAttribute() {} removeAttribute() {} addEventListener() {} replaceChildren() {} remove() {}
    append(...items: Element[]) { this.children.push(...items); }
    get ownerDocument() { return { createElement: () => new Element() }; }
  }
  const slot = new Element(), asked: unknown[][] = [];
  let push!: (view: unknown) => void;
  const view = (on: boolean) => ({ on, owner: on ? 'controls' : null, since: on ? 1 : null, ended: null, fillers: null, listen: { beatMs: 100 } });
  const controls = new CallControls({ windowKind: 'controls',
    api: { getVoiceCall: async () => view(false) as never, setVoiceCall: async (...args: unknown[]) => { asked.push(args); return view(args[0] === true) as never; },
      onVoiceCall: callback => { push = callback as never; return () => {}; }, voiceCallFiller: async () => null, voiceCallFillerClips: async () => null,
      prepareVoiceCallFillers: async () => ({ generated: 0, failed: 0 }), noteJournalFact: async () => undefined },
    audio: { sinkChanged() {}, duck() {} } as never, voice: () => ({ enabled: true, volume: 1 }) as never, media: () => null, replyBusy: () => false, notify() {},
    ...(held ? { hold: () => held as never } : {}) });
  const g = globalThis as Record<string, unknown>, before = g.document;
  g.document = { createElement: () => new Element(), body: new Element() };
  try { await controls.init(slot as unknown as HTMLElement); } finally { g.document = before; }
  return { controls, asked, connect: () => push(view(true)), click: async () => { slot.children[0]!.onclick!({ detail: 1 }); await turns(); } };
}

test('hanging up while the button still says 在接通 (the call is on, her microphone has not listened yet) says so to the host', async () => {
  const early = await page();
  early.connect(); await early.click();
  assert.deepEqual(early.asked, [['connecting']]);
  // once it has listened, a hang-up is a hang-up, also while the microphone is closed behind her reply
  const later = await page();
  later.connect(); later.controls.voiceLine(ui('voice.capture.listening')); later.controls.voiceLine(ui('voice.capture.afterReply')); await later.click();
  assert.deepEqual(later.asked, [[false]]);
});

test('the host: a hang-up before her microphone ever listened does not stop what she is reading, and her mood is not told she was cut off', async () => {
  for (const [off, stops] of [['connecting', 0], [false, 1]] as const) {
    let stopped = 0;
    const felt: string[] = [];
    const call = callHost({ stopHerVoice: () => { stopped++; } });
    call.feltBy({ speaking: () => true, moment: kind => { felt.push(kind); } });
    await call.set('controls', true);
    await call.set('controls', off);
    assert.equal(stopped, stops, String(off));
    assert.equal(call.on, false);
    if (off === 'connecting') assert.equal(felt.some(kind => /cut/u.test(kind)), false, felt.join());
  }
});

test('another character takes the call while she holds still for the user: the hold is let go at once', async () => {
  let paused = 0, resumed = 0;
  const window = await page({ pause: () => { paused++; }, resume: () => { resumed++; } });
  window.connect(); window.controls.heard({ type: 'barge-in' } as never);
  assert.equal(paused, 1);
  window.controls.voiceMoved({}); assert.equal(window.controls.herHold, 'fading', 'a capture that only closed is not a switch');
  window.controls.voiceMoved({ next: {} });
  assert.equal(window.controls.herHold, null);
  await until(() => resumed === 1, 'the pause is released');
});

test('a character switch waiting for her line goes ahead at its cap when the clock was put back', async t => {
  const at = clocks(t);
  const gate = new CharacterSwitchGate<string>({ busy: () => true, activate: async id => id, queue: change => change(),
    wait: () => new Promise<void>(resolve => setImmediate(() => { at.wall -= 3_600_000; at.run += 31_000; resolve(); })) }); // yields, so a gate that never gives up fails here instead of spinning
  let done: string | null = null;
  void gate.request('c2').then(value => { done = value; });
  await turns();
  const result = done;
  gate.cancel();
  assert.equal(result, 'c2');
});
