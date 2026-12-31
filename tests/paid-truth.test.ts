// What is said about spending must be true (2026-12-26 read, group 5, paid-1 and paid-2; docs/claude/2026-12-26-read2-paidtruth.md):
// once Drama 3's month is used up a call's short sounds are her instrument voice and nothing says they cost money, and the one line about
// the limit goes where the user can see it. The real wiring and the real monthly budget; synthetic voice, a throw-away folder, no request.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { loadWithFakes, standIn } from './helpers/load-with-fakes';
import * as sharedVoice from '../shared/voice';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { FishBudget } from '../electron/voice/fish-voice-host';
import { VoiceCallHost, type VoiceCallHostPorts } from '../electron/voice/voice-call/host';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise(resolve => setImmediate(resolve)); };
const optional = async (file: string) => import(file).catch(() => undefined);

function screen(visible: boolean) {
  const state = { visible, minimized: false };
  const got: unknown[] = [];
  return { state, got, id: visible ? 1 : 2, isDestroyed: () => false, isVisible: () => state.visible, isMinimized: () => state.minimized,
    webContents: { id: Math.random(), isDestroyed: () => false, isLoading: () => false, send: (channel: string, value: unknown) => { if (channel === 'desk:tts-budget') got.push(value); } } };
}

/** 声音's wiring as it is, with the call host's ports caught. */
async function world(t: TestContext, cap = 5) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const directory = await mkdtemp(path.join(os.tmpdir(), 'paid-truth-'));
  const settings = structuredClone(DEFAULT_SETTINGS) as any;
  settings.voice.enabled = true; settings.voice.volume = 0.8; settings.pet.visible = true; // no-pet-ok: the settings field
  settings.tts = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'fish', fishApiKey: 'made-up', fishMonthlyCapUsd: cap };
  const card = { id: 'c1', name: '阿一', voice: { provider: 'fish', voiceId: 'made-up-voice' } };
  const pet = screen(true), controls = screen(false); // no-pet-ok: the existing window names
  const said: string[] = [];
  const unbound = { state: 'normal', windowRect: () => ({ x: 0, y: 0, width: 1, height: 1 }) as object | null, notice: (text: string) => { said.push(text); } };
  let ports!: VoiceCallHostPorts;
  const broadcast = (channel: string, value: unknown, exclude?: number) => { for (const win of [controls, pet]) if (win.webContents.id !== exclude) win.webContents.send(channel, value); }; // no-pet-ok: the existing window names
  const wiring = loadWithFakes('electron/wiring/voice-wiring.ts', {
    electron: standIn({}),
    '../../shared/voice': sharedVoice,
    '../../shared/foundation/ui-language': await import('../shared/foundation/ui-language'),
    '../voice': standIn({ FishBudget }),
    '../voice/voice-call/host': standIn({ VoiceCallHost: class { fillers = null; constructor(given: VoiceCallHostPorts) { ports = given; } } }),
    '../voice/fish-limit': await optional('../electron/voice/fish-limit'),
    './shell-wiring': standIn({ broadcast, windows: () => [controls, pet] }), // no-pet-ok: the existing window names
    './unbound-wiring': standIn({ unboundInputCall: () => standIn() }),
  });
  const part = wiring.wireVoice({ store: { current: settings, directory }, characterCards: { getActive: () => card }, pet, controls, unbound, media: {}, companion: {}, journalExtras: {} }); // no-pet-ok: the existing window names
  const budget = part.provides.fishBudget as FishBudget;
  t.after(async () => { await budget.flush(); budget.dispose(); await rm(directory, { recursive: true, force: true }); });
  const spend = async () => { budget.charge(1_000_000, cap)!.settle(); await budget.flush(); await settle(); };
  const later = async () => { t.mock.timers.tick(60_000); await budget.flush(); await settle(); };
  const notices = (win: ReturnType<typeof screen>) => win.got.filter(view => (view as { notice?: boolean }).notice).length;
  return { directory, settings, card, pet, controls, unbound, said, budget, spend, later, notices, ports: () => ports }; // no-pet-ok: window name
}

test('paid-1: under the limit her call voice is Drama 3; once the month is used up it is her instrument voice, the card\'s own voice unchanged', async t => {
  const w = await world(t);
  assert.equal(w.ports().ttsConfig()!.provider, 'fish');
  await w.spend();
  const now = w.ports().ttsConfig()!;
  assert.equal(now.provider, 'instrument');
  assert.ok(now.voicePlan?.instrument, 'her instrument is on the plan');
  assert.equal(w.ports().cardVoice!()!.provider, 'fish', 'the kept clips are still those of her own voice');
});

test('paid-1: a record that cannot be read stops a set limit the same way; with no limit she stays on Drama 3', async t => {
  const set = await world(t);
  await writeFile(path.join(set.directory, 'drama3-usage.json'), 'not a record');
  assert.equal(set.ports().ttsConfig()!.provider, 'instrument');
  set.settings.tts.fishMonthlyCapUsd = 0;
  assert.equal(set.ports().ttsConfig()!.provider, 'fish');
});

test('paid-1: a call after the limit says nothing about paying, makes no paid clip and keeps her short sounds; the paid clips stay', async t => {
  const w = await world(t);
  let paidRequests = 0;
  const notices: string[] = [];
  let listener: (view: unknown) => void = () => {};
  const host = new VoiceCallHost({ ...w.ports(), now: () => 0, timers: { set: () => 0, clear() {} }, media: () => ({ voiceInput: true, voiceOwner: 'controls' }) as never,
    turnOnVoice: () => true, turnOffVoice() {}, windowShown: () => true, out: () => false, asleep: () => false, muted: () => false, characterId: () => 'c1', mood: () => ({}),
    keepWarm() {}, broadcast: view => listener(view), journal() {}, directory: () => w.directory, synthesize: async () => { paidRequests++; throw Error('no request here'); } });
  const controls = new CallControls({ windowKind: 'controls', api: {
    getVoiceCall: async () => host.view(), setVoiceCall: async () => host.view(), onVoiceCall: (callback: (value: unknown) => void) => { listener = callback; return () => {}; },
    voiceCallFiller: async () => null, voiceCallFillerClips: async () => null, noteJournalFact: async () => undefined,
    prepareVoiceCallFillers: async (key: string) => host.prepare('controls', key),
  } as never, audio: { sinkChanged() {}, duck() {} } as never, voice: () => w.settings.voice, media: () => ({ setCall() {}, setEchoGuard() {} }) as never,
  replyBusy: () => false, notify: message => { notices.push(message); } });
  await w.spend();
  await controls.init(null);
  await host.set('controls', true);
  listener(host.view()); await settle();
  assert.deepEqual(notices, []);
  assert.equal(paidRequests, 0);
  assert.equal(host.view().fillers?.paid, false);
  assert.ok(host.filler('controls', null) !== undefined);
  assert.equal(host.view().fillers?.ready, true, 'her short sounds are not off for the month');
  await host.set('controls', false);
});

test('paid-2: out on the full screen the line about the limit is said beside her, once', async t => {
  const w = await world(t);
  w.unbound.state = 'unbound'; w.pet.state.visible = false; // no-pet-ok: window name
  await w.spend();
  assert.equal(w.said.length, 1);
  assert.match(w.said[0]!, /额度用完|limit/);
  await w.later();
  assert.equal(w.said.length, 1);
  assert.equal(w.notices(w.pet) + w.notices(w.controls), 0, 'no hidden window says it'); // no-pet-ok: window name
});

test('paid-2: with nothing on screen it is kept, not counted as told, and said when a window is back', async t => {
  const w = await world(t);
  w.pet.state.minimized = true; // no-pet-ok: window name
  await w.spend();
  await w.later();
  assert.equal(w.notices(w.pet) + w.notices(w.controls), 0); // no-pet-ok: window name
  w.controls.state.visible = true;
  await w.later();
  assert.equal(w.notices(w.controls), 1);
  await w.later();
  w.pet.state.minimized = false; // no-pet-ok: window name
  await w.later();
  assert.equal(w.notices(w.controls) + w.notices(w.pet), 1, 'once'); // no-pet-ok: window name
});

test('paid-2: a record that cannot be read with a limit set is said where it can be seen, not to a hidden window', async t => {
  const w = await world(t);
  await writeFile(path.join(w.directory, 'drama3-usage.json'), 'not a record');
  w.unbound.state = 'unbound'; w.pet.state.visible = false; // no-pet-ok: window name
  await w.later();
  assert.equal(w.said.length, 1);
  assert.match(w.said[0]!, /读写不了|read or written/);
  await w.later();
  assert.equal(w.said.length, 1);
});

/** A page's wiring with the few globals it reaches for. */
async function onPage<T>(desktop: Record<string, unknown>, run: () => Promise<T>): Promise<T> {
  const globals = globalThis as unknown as Record<string, unknown>;
  const before = { window: globals.window, document: globals.document };
  Object.assign(globals, { window: { desktop, addEventListener: () => {} }, document: { getElementById: () => null, querySelector: () => null, addEventListener: () => {} } });
  try { return await run(); } finally { Object.assign(globals, before); }
}

test('paid-2: the window the host picked says the line, also while another of hers is set as shown; no other window says anything', async () => {
  let push: (view: unknown) => void = () => {};
  const notices: string[] = [];
  const month = sharedVoice.fishMonthKey(new Date());
  await onPage({ onTtsBudget: (callback: (view: unknown) => void) => { push = callback; }, getTtsBudget: async () => ({ month, bytes: 0, spentMicroUsd: 0 }) }, async () => {
    const page = loadWithFakes('src/wiring/voice-wiring.ts', {
      '../../shared/voice': sharedVoice,
      '../voice': standIn({ FishVoiceFallback }),
      '../foundation/ui-language': await import('../src/foundation/ui-language'),
      './shell-wiring': standIn({ notify: (message: string) => notices.push(message), isPet: false, settings: { pet: { visible: true }, voice: {} } }), // no-pet-ok: the existing flag and field
    });
    page.wireTtsBudget();
    await settle();
    push({ month, bytes: 1, spentMicroUsd: 9_000_000 });
    assert.deepEqual(notices, []);
    push({ month, bytes: 1, spentMicroUsd: 9_000_000, notice: true });
    push({ month, bytes: 0, spentMicroUsd: 0, unreadable: true, notice: true });
    assert.equal(notices.length, 2);
    assert.match(notices[0]!, /额度用完/);
    assert.match(notices[1]!, /读写不了/);
  });
});

test('paid-1: the window can make her short sounds while the limit holds Drama 3: it has her instrument for them', async () => {
  let options: { instrumentVoice?: () => unknown } | null = null;
  await onPage({ onVoiceConversation() {}, onAudioReadingRefused() {}, onVoiceReadingStop() {} }, async () => {
    const page = loadWithFakes('src/wiring/voice-chat-wiring.ts', {
      '../voice/voice-call/call-controls': standIn({ CallControls: class { constructor(given: typeof options) { options = given; } init() { return Promise.resolve(); } } }),
      './voice-wiring': standIn({ currentTtsConfig: () => ({ provider: 'fish', voicePlan: { instrument: 'cello', instrumentPitch: 2 } }) }),
      '../voice': standIn({ instrumentSpecOf: (config: { voicePlan: { instrument: string } }) => ({ instrument: config.voicePlan.instrument }) }),
    });
    await page.startVoiceInput().catch(() => undefined); // only as far as the call's controls
  });
  assert.deepEqual(options!.instrumentVoice!(), { instrument: 'cello' });
});

test('what the channel\'s dialogs say about money holds with the month used up, a record that cannot be read, and no key', async () => {
  const { monthlyLimitConfirmation, characterVoiceConfirmation, drama3View } = await import('../electron/safety/agent-channel/tools/voice-spend');
  const at = new Date(), month = sharedVoice.fishMonthKey(at);
  const settings = structuredClone(DEFAULT_SETTINGS) as any;
  settings.tts = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'fish', fishApiKey: 'made-up', fishMonthlyCapUsd: 5 };
  const view = (extra: object = {}) => drama3View(settings, { month, bytes: 0, spentMicroUsd: 0, ...extra }, at);

  const broken = monthlyLimitConfirmation(0, 10, view({ unreadable: true }), at).detail;
  assert.doesNotMatch(broken, /到了 10 美元/, 'a set limit that cannot be checked holds her at once, not at 10 dollars');
  assert.match(broken, /改完后她先用她自己的乐器声/);
  assert.match(monthlyLimitConfirmation(5, 10, view(), at).detail, /到了 10 美元/);

  settings.tts.fishApiKey = '';
  assert.match(monthlyLimitConfirmation(5, 10, view(), at).detail, /Key 还没有填/);
  assert.match(monthlyLimitConfirmation(5, 0, view(), at).detail, /上面说的要等填好才算数/, '"she reads every line with Drama 3" is not left standing beside "she does not use it"');
  settings.tts.fishApiKey = 'made-up';

  const request = { id: 'c1', name: '阿一', active: true, before: null, next: null, standing: { card: null }, chosen: null, previousProvider: 'fish', provider: 'bailian', ready: false, readsWith: 'fish', changed: true, instrumentOnly: false } as const;
  const stopped = characterVoiceConfirmation(request, view({ spentMicroUsd: 6_000_000 }), at).detail;
  assert.doesNotMatch(stopped, /照样计费/);
  assert.match(stopped, /乐器声读（Drama 3[^）]*被每月上限挡着，不花钱）/);
  assert.match(characterVoiceConfirmation(request, view(), at).detail, /这个照样计费/);
});
