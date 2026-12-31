// no-pet-ok-file: the read-aloud handlers this test runs name the companion window pet (their sandbox needs the same name)
// Her card's own greeting in a cloud voice (docs/claude/2026-12-23-greeting-cloud-voice.md). The window shows it under an id it made; the
// host's voice had never heard of that id, so a paid voice refused it and the system voice read it flat. These run the real read-aloud
// wiring text (her reply scope, her own-line start, the speech runtime's config, the two handlers) with the real presenter in front and a
// fake synthesizer behind; nothing paid is called.
// Reads as text (test-affected selects this test when they change): 'electron/wiring/voice-wiring.ts', 'electron/wiring/greeting-voice-wiring.ts'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { wiringArgument, wiringCallArguments, wiringDeclaration, wiringFunction, wiringHandler, WIRING_PRELUDE } from './helpers/wiring-source';
import { CompanionService } from '../electron/brain/companion';
import { completeReading, ReplySpeechStyles } from '../electron/mood/speech-emotion';
import { characterSpeechPersona } from '../electron/voice/speech-persona';
import { CompletedReplySpeech } from '../electron/voice/completed-reply-speech';
import { FrozenReadingVoices } from '../electron/voice/frozen-reading-voices';
import { SpeechRuntime, speechSynthesizer } from '../electron/voice/speech-runtime';
import { FishBudget } from '../electron/voice/fish-voice-host';
import { fishVoiceSynthesizer } from '../electron/voice/fish-retry';
import { readingScope, readingVoice } from '../electron/voice/stage-voices';
import { presentGreetingLine, type GreetingPorts } from '../src/brain/greeting-presenter';
import type { ProviderConfig } from '../shared/foundation/settings';
import { DEFAULT_TTS_CONFIG, type TtsConfig, type TtsProvider } from '../shared/voice/tts';
import { characterTtsConfig, GREETING_VOICE_KNOBS } from '../shared/voice';
import { until as waitUntil } from './helpers/until';

const provider: ProviderConfig = { kind: 'claude', baseUrl: 'http://127.0.0.1:11434/v1', model: '' };
const GREETING = '回来啦？外面冷不冷。';
const COMPANION = 7, CONTROLS = 8;
const settle = () => new Promise(resolve => setImmediate(resolve));
const until = (done: () => unknown) => waitUntil(done);

// What the wiring has for the greeting, when it has it (before the fix it has neither, and the window's line is simply spoken).
const optional = (read: () => string): string => { try { return read(); } catch { return ''; } };
const greetingDeclaration = optional(() => wiringDeclaration('voiceGreeting'));
const greetingHandler = optional(() => wiringHandler('voiceGreeting'));
const compiled = ts.transpileModule([WIRING_PRELUDE, 'const earlyOn = () => false;', wiringDeclaration('ownerScope'), wiringDeclaration('speechScope'), wiringFunction('beginInitiativeSpeech'), `const { begin } = (${wiringCallArguments('registerGreetingVoice')[1]});`, greetingDeclaration,
  `return { config: (${wiringArgument('speechRuntime', 0)}), synthesize: (${wiringHandler('synthesizeSpeech')}), greet: ${greetingHandler ? `(${greetingHandler})` : 'null'}, speechScope, beginInitiativeSpeech };`].join('\n'),
{ compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;

interface Host {
  config(owner: number, context?: { replyId: string }): TtsConfig;
  synthesize(sender: number, id: string, text: string, context?: { replyId: string }): Promise<void>;
  greet: ((sender: number, replyId: unknown, cardId: unknown) => Promise<boolean>) | null;
  speechScope(replyId?: string): string;
  beginInitiativeSpeech(sender: number, id: string): void;
}

async function rig(run: (world: Awaited<ReturnType<typeof makeWorld>>) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-greeting-voice-'));
  try {
    const world = await makeWorld(directory);
    try { await run(world); } finally { world.runtime.stop(); await world.companion.flush(); }
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
}

async function makeWorld(directory: string) {
  const companion = new CompanionService(directory, () => {});
  await companion.load(); await companion.context('gene', provider, '角色名称：Gene');
  const cards = new Map([['gene', { id: 'gene', name: 'Gene', greeting: GREETING, personality: '', description: '沉稳的人', systemPrompt: '' }], ['other', { id: 'other', name: 'Other', greeting: '另一句。', personality: '', description: '', systemPrompt: '' }]]);
  const active = { id: 'gene' };
  const characterCards = { getActive: () => cards.get(active.id)!, getCard: (id: string) => cards.get(id)! };
  const voice = { enabled: true, voiceURI: '', volume: 1 };
  const store = { current: { voice, model: { path: 'C:/m/one.pmx' }, tts: { ...structuredClone(DEFAULT_TTS_CONFIG) as TtsConfig, provider: 'fish' as TtsProvider, fishApiKey: 'placeholder-not-a-key', fishVoiceId: 'v-gene' } } };
  /** The voices that bill and were agreed to, as the host reads them: as shipped. */
  const knobs: { paidVoices: readonly TtsProvider[] } = { paidVoices: ['fish'] }; // handed in: the public source ships an empty list
  const replySpeechStyles = new ReplySpeechStyles(), completedReplySpeech = new CompletedReplySpeech(), frozenVoices = new FrozenReadingVoices();
  const tones: string[] = [];
  replySpeechStyles.onTone = (_owner, id) => { tones.push(id); };
  const heard: { voice: string; text: string; instruction: string; mood?: string }[] = [], events: { type: string; message?: string }[] = [];
  /** Every request a paid service would have been sent, each billed by its length; nothing leaves this process. */
  const fake = async (config: TtsConfig, text: string, _signal: AbortSignal, _emit: unknown, extra?: { mood?: string; charge?(bytes: number): { settle(): void } | null }) => {
    heard.push({ voice: config.fishVoiceId ?? '', text, instruction: config.instruction, mood: extra?.mood });
    extra?.charge?.(Buffer.byteLength(text))?.settle();
  };
  const fishBudget = new FishBudget({ directory: () => directory, write: async () => {} });
  const pet = { webContents: { id: COMPANION }, isDestroyed: () => false };
  let host!: Host;
  const runtime = new SpeechRuntime((owner, context) => host.config(owner, context), (_owner, event) => { events.push(event as never); }, speechSynthesizer(fishVoiceSynthesizer(fishBudget, fake as never)));
  const env: Record<string, unknown> = { characterTtsConfig, GREETING_VOICE_KNOBS: knobs, companion, characterCards, store, pet, controls: null, replySpeechStyles, completedReplySpeech, frozenVoices, fishBudget, speechRuntime: runtime,
    readingScope, readingVoice, completeReading, characterSpeechPersona, createHash, completedFatigueFeeling: () => undefined, journalExtras: null, textMemorialHost: null,
    lastAmbientSpeech: null, lastVisionSpeech: null, visionPresentation: null, petReply: null, replySurface: () => null, syncFatigueActivity: () => {}, unbound: null,
    greetingVoiceHost: await import('../electron/voice/greeting-voice').then(module => module.greetingVoiceHost, () => null) };
  host = new Function(...Object.keys(env), compiled)(...Object.values(env)) as Host;

  /** The window's side of her greeting, as src/wiring/greeting-wiring.ts builds it (a cloud voice: the line is synthesized by the host). */
  let turn = 0;
  const reading = { done: false };
  const show = (over: Partial<GreetingPorts> = {}, sender = COMPANION) => {
    reading.done = false;
    presentGreetingLine({
      card: () => characterCards.getActive(), companionBubble: () => {}, row: () => {}, mayVoice: () => voice.enabled,
      stopSpeech: () => { turn++; runtime.stop(); }, speechTurn: () => turn,
      hostVoice: async (id: string, cardId: string) => host.greet ? host.greet(sender, id, cardId) : true,
      speak: async (text: string, id: string) => { await host.synthesize(sender, `t_${heard.length}_${events.length}`, text, { replyId: id }); },
      ended: () => { reading.done = true; }, remember: () => {}, newId: () => `greeting-${crypto.randomUUID()}`, ...over,
    } as GreetingPorts, new Set());
  };
  const greet = async (over: Partial<GreetingPorts> = {}, sender = COMPANION) => { show(over, sender); await until(() => reading.done); };
  /** What the host does for 「新对话」 (electron/wiring/brain-wiring.ts): the old reading goes at once, then the conversation changes. */
  const newConversation = () => { runtime.stop(); replySpeechStyles.clear(); completedReplySpeech.clear(); return companion.newConversation(); };
  return { companion, cards, active, voice, knobs, fishBudget, tts: store.current.tts, replySpeechStyles, completedReplySpeech, runtime, heard, events, tones, host, show, greet, newConversation, reading, userActs: () => { turn++; runtime.stop(); } };
}

test('her greeting is synthesized in her cloud voice, with her mood like a line she says on her own', async () => {
  await rig(async world => {
    await world.greet();
    assert.deepEqual(world.heard.map(row => row.text), [GREETING], JSON.stringify(world.events));
    assert.equal(world.heard[0].voice, 'v-gene');
    assert.ok(world.heard[0].mood, 'her mood rides with the reading (completeReading)');
    assert.equal(world.tones.length, 1, 'the window is told her tone before it speaks (the system voice)');
    assert.equal(world.events.some(event => event.type === 'error' && /尚未就绪/.test(event.message ?? '')), false);
  });
});

test('「新对话」: asked while the new conversation is still settling, it is read once, in the new conversation', async () => {
  await rig(async world => {
    const settling = world.newConversation();
    await world.greet();
    await settling;
    assert.deepEqual(world.heard.map(row => row.text), [GREETING], JSON.stringify(world.events));
  });
});

test('a line id the host was never told about is still refused (an old voice does not come back after a switch)', async () => {
  await rig(async world => {
    await world.host.synthesize(COMPANION, 't_1', GREETING, { replyId: 'greeting-never-told' });
    assert.deepEqual(world.heard, []);
    assert.match(world.events.at(-1)?.message ?? '', /语音合成失败|尚未就绪/);
    await world.greet();
    await world.host.synthesize(COMPANION, 't_2', GREETING, { replyId: 'greeting-someone-else' }); // while the host holds her greeting's voice
    assert.equal(world.heard.length, 1, 'another id does not borrow it');
    world.replySpeechStyles.clear(); // a switch
    await world.host.synthesize(COMPANION, 't_3', GREETING, { replyId: 'greeting-never-told' });
    assert.equal(world.heard.length, 1);
  });
});

test('the host starts her greeting only for the companion window, her card as it is now, read-aloud on and no reply of hers in the way', async () => {
  await rig(async world => {
    const greet = world.host.greet;
    assert.ok(greet, 'the wiring has the voiceGreeting handler');
    const refused = async (label: string, sender: number, id: unknown, card: unknown) => {
      assert.equal(await greet(sender, id, card), false, label);
      assert.throws(() => world.replySpeechStyles.resolveStyle(sender, String(id), world.host.speechScope()), Error, label);
    };
    await refused('the chat page', CONTROLS, 'greeting-a', 'gene');
    await refused('a card she has left', COMPANION, 'greeting-b', 'other');
    await refused('an id that is not a greeting\'s', COMPANION, 'reply-c', 'gene');
    await refused('an id of no usable shape', COMPANION, 'greeting-../x', 'gene');
    world.voice.enabled = false;
    await refused('read-aloud off', COMPANION, 'greeting-d', 'gene');
    world.voice.enabled = true;
    world.cards.get('gene')!.greeting = '  ';
    await refused('a card without a greeting', COMPANION, 'greeting-e', 'gene');
    world.cards.get('gene')!.greeting = GREETING;
    // You typed at once: her reply is being planned and owns the frozen voice.
    world.completedReplySpeech.beginCommit(CONTROLS, 'reply-1', world.host.speechScope());
    world.replySpeechStyles.begin(CONTROLS, 'reply-1', world.host.speechScope());
    await refused('a reply of hers in the way', COMPANION, 'greeting-f', 'gene');
    assert.equal(world.replySpeechStyles.complete(CONTROLS, 'reply-1', world.host.speechScope(), { context: 'neutral', primary: 'calm' }), true, 'the reply keeps its slot');
  });
});

test('something else happens while the host answers: a stop or a newer reading, read-aloud off, another card: the greeting is not spoken', async () => {
  for (const [label, happens] of [
    ['you cut in', (world: Parameters<Parameters<typeof rig>[0]>[0]) => world.userActs()],
    ['read-aloud turned off', (world: Parameters<Parameters<typeof rig>[0]>[0]) => { world.voice.enabled = false; }],
    ['another character', (world: Parameters<Parameters<typeof rig>[0]>[0]) => { world.active.id = 'other'; }],
  ] as const) await rig(async world => {
    world.show(); happens(world);
    await until(() => world.reading.done);
    for (let i = 0; i < 10; i++) await settle();
    assert.equal(world.reading.done, true, `${label}: the bubble is let go`);
    assert.deepEqual(world.heard, [], label);
  });
});

test('it takes nobody\'s place: a line begun before it keeps its voice; a newer one, a cancel or a clear ends the greeting\'s', async () => {
  await rig(async world => {
    const { host, replySpeechStyles: styles } = world, has = (id: string) => { try { styles.resolveStyle(COMPANION, id, host.speechScope()); return true; } catch { return false; } };
    world.tts.provider = 'instrument'; // several greetings in one conversation: a voice that bills reads only the first
    host.beginInitiativeSpeech(COMPANION, 'line-1');
    assert.equal(await host.greet!(COMPANION, 'greeting-1', 'gene'), true);
    assert.deepEqual([has('line-1'), has('greeting-1')], [true, true], 'whichever the page reads is read');
    host.beginInitiativeSpeech(COMPANION, 'line-2');
    assert.deepEqual([has('line-1'), has('greeting-1'), has('line-2')], [false, false, true], 'the newer line');
    assert.equal(await host.greet!(COMPANION, 'greeting-2', 'gene'), true);
    assert.equal(styles.cancel('greeting-2'), true);
    assert.deepEqual([has('greeting-2'), has('line-2')], [false, true], 'cancelling it leaves the other line alone');
    assert.equal(await host.greet!(COMPANION, 'greeting-3', 'gene'), true);
    styles.clear();
    assert.deepEqual([has('greeting-3'), has('line-2')], [false, false], 'a switch ends both');
  });
});

test('as it ships only Drama 3 was agreed to for her greeting (the user, 2026-12-23): another voice on this list is a decision about money', () => {
  assert.throws(() => { (GREETING_VOICE_KNOBS.paidVoices as TtsProvider[]).push('bailian'); }, TypeError);
});

const bailian = (tts: TtsConfig): void => { tts.provider = 'bailian'; tts.apiKey = 'placeholder-not-a-key'; tts.apiHost = 'example.invalid'; };
type World = Parameters<Parameters<typeof rig>[0]>[0];
/** Her greeting shown: her words on the page, whether the window read them at all, and what was sent to a paid service and billed. */
async function shown(world: World) {
  let spoken = 0, text = '';
  const request = `s_${crypto.randomUUID()}`;
  const before = { sent: world.heard.length, bytes: world.fishBudget.view().bytes, events: world.events.length };
  await world.greet({ companionBubble: line => { text = line; }, speak: async (line, id) => { spoken++; await world.host.synthesize(COMPANION, request, line, { replyId: id }); } });
  world.runtime.release(COMPANION, request); // its sound has played out
  return { text, done: world.reading.done, spoken, sent: world.heard.length - before.sent, bytes: world.fishBudget.view().bytes - before.bytes, events: world.events.slice(before.events) };
}
const ON_THE_PAGE = { text: GREETING, done: true, spoken: 0, sent: 0, bytes: 0, events: [] };
const READ_AND_PAID_ONCE = { text: GREETING, done: true, spoken: 1, sent: 1, bytes: Buffer.byteLength(GREETING), events: [] };

test('Drama 3: her greeting is read once and paid for once; 百炼, which nobody was asked about, reads nothing and says nothing', async () => {
  await rig(async world => { assert.deepEqual(await shown(world), READ_AND_PAID_ONCE); });
  await rig(async world => { bailian(world.tts); assert.deepEqual(await shown(world), ON_THE_PAGE); });
});

test('an empty list: no voice that bills reads it', async () => {
  await rig(async world => { world.knobs.paidVoices = []; assert.deepEqual(await shown(world), ON_THE_PAGE); });
});

test('this month\'s limit is used up: her words stay, nothing is sent, no other voice, no message; a higher limit gives it back with the next conversation', async () => {
  await rig(async world => {
    world.tts.fishMonthlyCapUsd = 1;
    world.fishBudget.record(1_000_000, 1);
    assert.equal(world.fishBudget.admit(1), false, 'the limit is used up');
    assert.deepEqual(await shown(world), ON_THE_PAGE);
    world.tts.fishMonthlyCapUsd = 500;
    await world.newConversation();
    assert.deepEqual(await shown(world), READ_AND_PAID_ONCE);
  });
});

test('read-aloud off or the volume at zero: nothing is sent; her free voice does not ask about the volume', async () => {
  await rig(async world => {
    world.voice.enabled = false; world.show();
    for (let i = 0; i < 20; i++) await settle();
    assert.deepEqual([world.heard, world.events], [[], []]);
  });
  await rig(async world => {
    world.voice.volume = 0; assert.deepEqual(await shown(world), ON_THE_PAGE);
    world.tts.provider = 'instrument'; assert.equal(await world.host.greet!(COMPANION, 'greeting-1', 'gene'), true);
  });
  for (const change of [(world: World) => { world.voice.enabled = false; }, (world: World) => { world.voice.volume = 0; }]) await rig(async world => {
    assert.equal(await world.host.greet!(COMPANION, 'greeting-1', 'gene'), true);
    change(world);
    await world.host.synthesize(COMPANION, 't_1', GREETING, { replyId: 'greeting-1' });
    assert.deepEqual([world.heard, world.fishBudget.view().bytes], [[], 0], 'turned off while it was on its way');
  });
});

test('「新对话」 three times: each new greeting is paid for once; the same conversation shown again (a window opened again) is not paid for twice', async () => {
  await rig(async world => {
    for (let press = 1; press <= 3; press++) {
      await world.newConversation();
      assert.deepEqual(await shown(world), READ_AND_PAID_ONCE, `press ${press}`);
      assert.deepEqual(await shown(world), ON_THE_PAGE, `press ${press}, shown again`);
    }
    assert.equal(world.heard.length, 3);
    world.tts.provider = 'instrument';
    for (const id of ['greeting-1', 'greeting-2']) assert.equal(await world.host.greet!(COMPANION, id, 'gene'), true, 'her own instrument costs nothing and reads it again');
  });
});

test('who really reads her decides it, her card\'s own voice over the panel\'s, a cloud voice without its key not counted', async () => {
  await rig(async world => {
    let n = 0;
    const asked = async () => { await world.newConversation(); return world.host.greet!(COMPANION, `greeting-${++n}`, 'gene'); };
    const card = world.cards.get('gene') as { voice?: { provider: TtsProvider; voiceId: string } };
    const tts = world.tts;
    for (const provider of ['instrument', 'system', 'fish'] as const) { tts.provider = provider; assert.equal(await asked(), true, provider); }
    tts.provider = 'bailian';
    assert.equal(await asked(), true, 'no key for it: her instrument reads, which costs nothing');
    bailian(tts);
    assert.equal(await asked(), false, 'bailian');
    tts.provider = 'fish'; card.voice = { provider: 'bailian', voiceId: '' };
    assert.equal(await asked(), false, 'her card says 百炼');
    card.voice = { provider: 'instrument', voiceId: '' };
    assert.equal(await asked(), true, 'her card says instrument');
  });
});

test('a voice changed to one that was not agreed to after the greeting was begun still makes nothing', async () => {
  await rig(async world => {
    assert.equal(await world.host.greet!(COMPANION, 'greeting-1', 'gene'), true);
    bailian(world.tts);
    await world.host.synthesize(COMPANION, 't_1', GREETING, { replyId: 'greeting-1' });
    assert.deepEqual(world.heard, []);
  });
});

test('back and forth between two characters, then the window opened again: neither greeting is paid for a second time', async () => {
  await rig(async world => {
    const to = async (id: string) => { world.runtime.stop(); world.replySpeechStyles.clear(); world.active.id = id; await world.companion.context(id, provider, `角色名称：${id}`); };
    const sent: number[] = [];
    for (const id of ['gene', 'other', 'gene', 'other']) { await to(id); sent.push((await shown(world)).sent); }
    assert.deepEqual(sent, [1, 1, 0, 0]);
    await world.newConversation();
    assert.equal((await shown(world)).sent, 1, 'a new conversation of hers is read');
  });
});

test('a greeting already paid for is shown again while her free voice is chosen, and the voice changes back before it is made: not paid again', async () => {
  await rig(async world => {
    assert.equal((await shown(world)).sent, 1);
    world.tts.provider = 'instrument';
    assert.equal(await world.host.greet!(COMPANION, 'greeting-again', 'gene'), true);
    world.tts.provider = 'fish';
    await world.host.synthesize(COMPANION, 't_again', GREETING, { replyId: 'greeting-again' });
    assert.equal(world.heard.length, 1);
    assert.equal(world.fishBudget.view().bytes, Buffer.byteLength(GREETING));
  });
});
