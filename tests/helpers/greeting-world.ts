// no-pet-ok-file: the wiring this world runs names the companion window pet (its sandbox needs the same name)
// Her card's greeting between the host and the two windows (docs/claude/2026-12-23-greeting-voice-review.md). What decides is the real thing,
// run as text or imported: the host's read-aloud wiring (its scope, config, own-line start, voiceGreeting, synthesizeSpeech, cancelSpeech),
// its 「新对话」 handler, clearVisionContext and the vision refresh; each window's clearChat, stopChat, refillChat, presentGreeting, `speech`
// facade, its answer to the host's clear and to what the other window tells it, with the real VoiceOutput. Stand-ins: the conversation lock, the files, the sound and the synthesizer
// (nothing paid is called). Every hop between a window and the host takes its own time, in order per direction, as Electron's channels do.
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { rendererSource } from './renderer-source';
import { wiringArgument, wiringCallArguments, wiringDeclaration, wiringFunction, wiringHandler } from './wiring-source';
import { completeReading, ReplySpeechStyles } from '../../electron/mood/speech-emotion';
import { characterSpeechPersona } from '../../electron/voice/speech-persona';
import { CompletedReplySpeech } from '../../electron/voice/completed-reply-speech';
import { FrozenReadingVoices } from '../../electron/voice/frozen-reading-voices';
import { FishBudget } from '../../electron/voice/fish-voice-host';
import { greetingVoiceHost } from '../../electron/voice/greeting-voice';
import { cancelReplySpeechTransport, SpeechRuntime, TtsError } from '../../electron/voice';
import * as visionContext from '../../electron/senses/vision-context';
import { readingScope, readingVoice } from '../../electron/voice/stage-voices';
import { clearAfterReply, createGreetingHold, greetingArchiveMode, mayShowOpeningGreeting, presentGreetingLine } from '../../src/brain';
import { draftAfterClear } from '../../src/senses/look-send';
import { VoiceOutput } from '../../src/voice/VoiceOutput';
import { FishVoiceFallback } from '../../src/voice/fish-voice-fallback';
import { fishMonthKey } from '../../shared/voice/fish-voice';
import { ReadingStops } from '../../src/voice/reading-stops';
import { characterTtsConfig } from '../../shared/voice/character-voice-resolver';
import { DEFAULT_TTS_CONFIG, type TtsConfig, type TtsProvider } from '../../shared/voice/tts';

export const COMPANION = 7, CONTROLS = 8;
export const GREETINGS: Record<string, string> = { a: '回来啦。', b: '嗯，我在。' };
export type Provider = TtsProvider;

/** Anything the lifted text names and this world does not care about: a call, a read or a truth test does nothing. */
const nothing: any = new Proxy(function () {}, { get: (_t, key) => key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : nothing, apply: () => nothing, construct: () => nothing, set: () => true });
/** Text of the wiring, evaluated over `names`; an unknown name is `nothing`, an assignment stays in `names`. */
function lift<T>(source: string, names: Record<string, unknown>): T {
  const scope = new Proxy(names, { has: (target, key) => typeof key === 'string' && (key in target || !(key in globalThis)), get: (target, key) => key === Symbol.unscopables ? undefined : key in target ? target[key as string] : nothing });
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText.replace(/^"use strict";\s*/, '');
  return new Function('__scope', `with (__scope) { ${code} }`)(scope) as T;
}

const renderer = ts.createSourceFile('renderer.ts', rendererSource(), ts.ScriptTarget.Latest, true);
function rendererText(name: string): string {
  let found: string | null = null;
  const visit = (node: ts.Node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.getText(renderer);
    if (ts.isVariableStatement(node) && node.declarationList.declarations.some(d => ts.isIdentifier(d.name) && d.name.text === name && d.initializer)) found = node.getText(renderer);
    if (!found) ts.forEachChild(node, visit);
  };
  visit(renderer);
  if (!found) throw new Error(`renderer: no ${name}`);
  return found;
}
/** The function a window gives `window.desktop.<name>(…)`. */
function rendererListener(name: string): string {
  let found: string | null = null;
  const visit = (node: ts.Node) => { if (ts.isCallExpression(node) && node.expression.getText(renderer) === `window.desktop.${name}`) found = node.arguments[0].getText(renderer); if (!found) ts.forEachChild(node, visit); };
  visit(renderer);
  if (!found) throw new Error(`renderer: no listener of ${name}`);
  return found;
}
const NEEDS = 'const needs = __needs;';
const HOST_TEXT = [NEEDS, wiringDeclaration('ownerScope'), wiringDeclaration('speechScope'), wiringFunction('noteReadCancel'), wiringFunction('cancelCompletedReply'), wiringFunction('clearReplySpeech'), wiringFunction('cancelReplyStyle'),
  wiringFunction('beginInitiativeSpeech'), wiringFunction('clearVisionContext'), wiringFunction('sightOff'), wiringFunction('clearMoodScope'), wiringFunction('refreshVisionContext'),
  `const greetingLinks = (${wiringCallArguments('registerGreetingVoice')[1]});`,
  `return { config: (${wiringArgument('speechRuntime', 0)}), synthesize: (${wiringHandler('synthesizeSpeech')}), cancelSpeech: (${wiringHandler('cancelSpeech')}), newConversation: (${wiringHandler('newConversation')}), greetingLinks, speechScope, clearReplySpeech, clearVisionContext, refreshVisionContext, beginInitiativeSpeech };`].join('\n');
const REGISTER_TEXT = `${wiringFunction('registerGreetingVoice')}\nreturn registerGreetingVoice;`;
const WINDOW_TEXT = [...['clearChat', 'stopChat', 'refillChat', 'showCharacterGreeting', 'openingGreetingFor', 'presentGreeting', 'archiveGreeting', 'archiveFirstGreeting', 'speech', 'receiveChat', 'chatWho'].map(rendererText),
  `return { receiveChat, clearChat, stopChat, refillChat, speech, visionCleared: (${rendererListener('onVisionContextCleared')}) };`].join('\n');

interface HostText {
  config(owner: number, context?: { replyId: string }): TtsConfig;
  synthesize(sender: number, id: string, text: string, context?: { replyId: string }): Promise<void>;
  cancelSpeech(sender: number, id: string): void;
  newConversation(): Promise<void>;
  greetingLinks: unknown;
  speechScope(): string; clearReplySpeech(): void; clearVisionContext(keepReply?: boolean, keepTalk?: boolean): void; refreshVisionContext(): string;
  beginInitiativeSpeech(sender: number, id: string): void;
}
interface WindowText {
  receiveChat(message: unknown): void;
  clearChat(broadcast?: boolean, greeting?: boolean, keepDraft?: boolean): void; stopChat(broadcast?: boolean): Promise<void>; refillChat(greeting: boolean): void;
  visionCleared(value: unknown): void;
  speech: { turn(): number; stop(why: string): void; speak(text: string, voice: unknown, context: { replyId: string }): Promise<void> };
}

export interface GreetingWorldOptions {
  /** How long the next hop from `from` to `to` takes (ms). */
  hop(from: string, to: string): number;
  provider?: Provider;
  /** How long the old conversation takes to be put away, a character's model to load, one line to be synthesized and to sound (ms). */
  sealMs?: number; loadMs?: number; synthMs?: number; soundMs?: number;
  /** A sense is on (「发图片」 or the shared screen): the host then watches the vision context on its clock. */
  senses?: boolean;
  /** Before the fix (main): the window speaks at once and the host is told nothing. */
  asBefore?: boolean;
  /** This month's Drama 3 limit is used up, and the windows know (src/voice/fish-voice-fallback.ts). */
  usedUp?: boolean;
}
export interface Made { /** The character and the conversation it was made in. */ talk: string; /** The reading volume then. */ volume: number; text: string; provider: string; replyId: string | undefined; voice: string; mood: string | undefined; character: string; enabled: boolean }
export interface Heard { text: string; replyId: string | undefined; provider: string; hostCharacter: string; windowCharacter: string; at: number }

/** This month's Drama 3 limit in these worlds. */
export const LIMIT_USD = 1;

export function greetingWorld(options: GreetingWorldOptions) {
  // The instrument voice lets its window work between two steps with a MessageChannel message (reply-voice.ts yieldToWindow). A real message
  // arrives when the machine's own loop gets to it, while this world's clock is mocked and moves on: here it arrives as soon as the step before it is done.
  const realChannel = globalThis.MessageChannel;
  globalThis.MessageChannel = class {
    port1 = { onmessage: null as ((event: { data: unknown }) => void) | null, close() {} };
    port2 = { postMessage: (data: unknown) => queueMicrotask(() => this.port1.onmessage?.({ data })), close() {} };
  } as never;
  const { hop, sealMs = 40, loadMs = 60, synthMs = 40, soundMs = 300 } = options;
  const card = (id: string) => ({ id, name: id.toUpperCase(), greeting: GREETINGS[id], personality: '', description: '沉稳的人', systemPrompt: '', voice: { provider: settings.provider, voiceId: `v-${id}` } });
  const settings = { provider: options.provider ?? 'fish' as Provider, enabled: true, volume: 1 };
  const host = { active: 'a', scopeId: 'a', model: 'C:/m/a.pmx', conversation: 1, generation: 0, changing: 0, opened: new Set<string>() };
  /** The conversation each character is in; coming back carries on the same one (electron/brain/scope-conversations.ts). */
  const talks = new Map<string, number>([['a', 1]]); let lastTalk = 1;
  const freshTalk = (): void => { talks.set(host.scopeId, ++lastTalk); host.conversation = lastTalk; };
  const made: Made[] = [], heard: Heard[] = [], notices: string[] = [], /** The line each notice was about. */ noticesOf: (string | undefined)[] = [], started = Date.now();

  // ---- channels: one queue per direction, each message with its own delay, never out of order in one direction
  const last = new Map<string, number>();
  const post = (from: string, to: string, run: () => void): void => {
    const way = `${from}>${to}`, at = Math.max(Date.now() + hop(from, to), last.get(way) ?? 0);
    last.set(way, at); setTimeout(run, at - Date.now());
  };
  const invoke = <T>(window: string, call: () => T | Promise<T>): Promise<T> => new Promise((resolve, reject) => post(window, 'host', () => {
    void (async () => call())().then(value => post('host', window, () => resolve(value)), error => post('host', window, () => reject(error))); }));

  // ---- the host
  const store = { get current() { return { voice: { enabled: settings.enabled, voiceURI: '', volume: settings.volume }, model: { path: host.model }, tts: { ...structuredClone(DEFAULT_TTS_CONFIG) as TtsConfig, provider: settings.provider, fishApiKey: 'placeholder-not-a-key', fishVoiceId: 'v-panel', apiKey: 'placeholder-not-a-key', apiHost: 'https://example.invalid', fishMonthlyCapUsd: LIMIT_USD } }; } };
  const characterCards = { getActive: () => card(host.active), getCard: card };
  const change = async (step: () => void, ms: number) => { host.changing++; host.generation++; try { await new Promise(resolve => setTimeout(resolve, ms)); step(); } finally { host.changing--; } };
  const companion = {
    currentScope() { if (host.changing) throw new Error('角色或对话正在切换，请稍后再试。'); return { characterId: host.scopeId, providerScope: 'claude' }; },
    currentSpeechScope() { companion.currentScope(); return `${host.scopeId}:${host.conversation}:${host.generation}`; },
    speechScopeOf: (): string => { throw new Error('nobody else is on stage'); },
    get conversationId() { return `${host.scopeId}:${host.conversation}`; },
    newConversation: () => change(freshTalk, sealMs),
    mood: { get: () => ({ token: `mood-${host.scopeId}`, characterId: host.scopeId, snapshot: { context: 'neutral', primary: 'happy' } }) },
  };
  const styles = new ReplySpeechStyles(), plan = new CompletedReplySpeech();
  const windows = new Map<number, ReturnType<typeof makeWindow>>();
  let revision = 1;
  const send = (id: number, channel: string, value: unknown) => { const target = windows.get(id); if (target) post('host', target.name, () => target.receive(channel, value)); };
  const broadcast = (channel: string, value: unknown) => { for (const id of windows.keys()) send(id, channel, value); };
  styles.onTone = (owner, id, tone) => send(owner, 'desk:speech', { id, type: 'tone', tone });
  const browserWindow = (id: number) => ({ webContents: { id, send: (channel: string, value: unknown) => send(id, channel, value) }, isDestroyed: () => false, getBounds: () => ({}) });
  const pet = browserWindow(COMPANION);
  const fishBudget = new FishBudget({ directory: () => 'nowhere', now: () => new Date(), write: async () => {}, publish: view => broadcast('desk:tts-budget', view),
    read: () => JSON.stringify({ month: fishMonthKey(new Date()), bytes: 1, spentMicroUsd: options.usedUp ? LIMIT_USD * 1_000_000 : 0, noticedMonth: null }) });
  const synthesize = async (config: TtsConfig, text: string, signal: AbortSignal, emit: (event: unknown) => void, context?: { replyId?: string; mood?: string }) => {
    if (config.provider !== 'fish' && config.provider !== 'bailian') throw new TtsError('当前未选择百炼情感语音。'); // as electron/voice/tts.ts: no service is asked
    if (config.provider === 'fish') { if (!fishBudget.admit(config.fishMonthlyCapUsd, context?.replyId)) throw new Error('the limit is used up'); fishBudget.record(Buffer.byteLength(text), config.fishMonthlyCapUsd, context?.replyId); }
    made.push({ talk: companion.conversationId, volume: settings.volume, text, provider: config.provider, replyId: context?.replyId, voice: config.fishVoiceId ?? '', mood: context?.mood, character: host.active, enabled: settings.enabled });
    await new Promise(resolve => setTimeout(resolve, synthMs));
    if (signal.aborted) return;
    emit({ type: 'audio', data: 'AAAA', format: 'pcm', sampleRate: 24_000, channels: 1, firstAudioMs: synthMs }); emit({ type: 'done', firstAudioMs: synthMs, audioBytes: 3 });
  };
  let text!: HostText;
  const runtime = new SpeechRuntime((owner, context) => text.config(owner, context), (owner, event) => send(owner, 'desk:speech', event), synthesize as never); // every voice that bills ends here, never at a service
  const names: Record<string, unknown> = { companion, characterCards, store, pet, controls: null, windows: () => [...windows.keys()].map(browserWindow), replySpeechStyles: styles, completedReplySpeech: plan, fishBudget, speechRuntime: runtime, frozenVoices: new FrozenReadingVoices(),
    readingScope, readingVoice, completeReading, characterSpeechPersona, createHash, cancelReplySpeechTransport, completedFatigueFeeling: () => undefined, journalExtras: null, textMemorialHost: null, lastAmbientSpeech: null, lastVisionSpeech: null, unbound: null,
    voiceHost: {}, pending: new Map(), broadcast, ...visionContext, visionContextIdentity: '', visionGeneration: 0, exiting: false, onScreen: () => true, awayVision: () => ({ visible: true, displayId: 1 }), screenFrom: (display: number | null) => display, screen: { getDisplayMatching: () => ({ id: 1 }) },
    media: { state: { screenSharing: options.senses === true, cameraSharing: false }, clearCamera() {} }, waitsForHer: () => false };
  names.__needs = new Proxy(names, { get: (target, key) => key in target ? target[key as string] : nothing });
  text = lift<HostText>(HOST_TEXT, names);
  for (const key of ['clearVisionContext', 'refreshVisionContext', 'clearReplySpeech'] as const) names[key] = text[key]; // what the handlers reach through needs
  const handlers = new Map<string, (sender: number, ...args: unknown[]) => unknown>();
  lift<(ipc: unknown, links: unknown) => void>(REGISTER_TEXT, { greetingVoiceHost, characterTtsConfig, GREETING_VOICE_KNOBS: { paidVoices: ['fish'] }, earlyOn: () => false })({ scopedHost: (name: string, run: (sender: number, ...args: unknown[]) => unknown) => { handlers.set(name, run); } }, text.greetingLinks);
  const clock = setInterval(() => { try { text.refreshVisionContext(); } catch { /* the host's own clock never stops */ } }, 25);
  text.refreshVisionContext();

  // ---- a window
  function makeWindow(name: 'companion' | 'chat', id: number) {
    const isPet = name === 'companion';
    const seen = { active: host.active, /** Which writing of the character cards this window has. */ revision: 1, provider: settings.provider, enabled: true, shown: true, greeted: [] as number[], bubble: null as string | null, answered: [] as string[] };
    const desktop: Record<string, unknown> = new Proxy({
      voiceGreeting: (replyId: string, cardId: string) => options.asBefore ? Promise.resolve(true) : invoke(name, () => handlers.get('voiceGreeting')!(id, replyId, cardId)),
      getRecentChat: () => invoke(name, () => { const scope = companion.currentScope(); return { characterId: scope.characterId, messages: [], opened: host.opened.has(scope.characterId) }; }),
      rememberGreeting: () => { const who = seen.active; return invoke(name, () => { if (isPet && who === host.active) host.opened.add(who); }); },
      newConversation: () => invoke(name, () => text.newConversation()), cancel: () => Promise.resolve(),
    }, { get: (target, key) => (target as Record<string, unknown>)[key as string] ?? nothing });
    const player = (callbacks: { onSpeaking(active: boolean): void; onMark?(mark: unknown): void }) => {
      let over!: () => void, gone = false, sounded = false; const finished = new Promise<void>(resolve => { over = resolve; });
      const sound = () => { if (!sounded && !gone) { sounded = true; note('player'); callbacks.onSpeaking(true); } };
      return { finished, begin: async () => {}, stop() { gone = true; }, dispose() { gone = true; }, acceptSamples: async () => sound(),
        accept: async (event: { type: string }) => { if (event.type === 'audio') sound(); else if (event.type === 'done') setTimeout(() => { if (!gone) { callbacks.onSpeaking(false); over(); } }, soundMs); } };
    };
    let reading: { text: string; replyId?: string } = { text: '' };
    const note = (_how: string) => { heard.push({ text: reading.text, replyId: reading.replyId, provider: seen.provider, hostCharacter: host.active, windowCharacter: seen.active, at: Date.now() - started }); };
    const month = new FishVoiceFallback(() => new Date());
    if (options.usedUp) month.update(fishBudget.view());
    let speechEvent: (event: never) => void = () => {}; // the page's own subscription
    const speechOutput = new VoiceOutput({
      getTtsConfig: () => month.speaking(characterTtsConfig(store.current as never, card(seen.active))), onState: state => { month.playback(state.phase); }, getVoiceConfig: () => ({ ...store.current.voice, enabled: seen.enabled }) as never,
      api: { synthesizeSpeech: (request, line, context) => invoke(name, () => text.synthesize(id, request, line, context as never)), cancelSpeech: request => invoke(name, () => text.cancelSpeech(id, request)), releaseSpeech: request => invoke(name, () => { runtime.release(id, request); }),
        beginSpeechPlaybackActivity: () => invoke(name, () => 'lease'), endSpeechPlaybackActivity: () => invoke(name, () => {}), onSpeechEvent: heardBy => { speechEvent = heardBy as never; return () => {}; } },
      onSpeaking: () => {}, onError: message => { notices.push(message); noticesOf.push(reading.replyId); }, audio: { prewarm() {}, wake() {}, wakeHoldMs: () => 0 } as never, createPlayer: player as never,
      createSystem: () => { let turn = 0; return { voices: () => [], stop() { turn++; }, speak: () => { const mine = ++turn; note('system'); return new Promise<void>(resolve => setTimeout(() => { if (mine === turn) resolve(); }, soundMs)); } }; },
    });
    const speak = speechOutput.speak.bind(speechOutput);
    speechOutput.speak = (line, voice, context) => { const done = speak(line, voice, context); reading = { text: line, replyId: context?.replyId }; return done; };
    const readingStops = new ReadingStops({ queue: { replyId: null, last: null, cancel() {}, hostEnded() {} }, output: speechOutput, waiting: () => null, endPause() {}, cancelCues() {}, tellHost() {} });
    const petUI = isPet ? new Proxy({ showAnswer: (line: string) => { seen.bubble = line; }, hideAnswer: () => { seen.bubble = null; } }, { get: (target, key) => (target as Record<string, unknown>)[key as string] ?? nothing }) : null;
    const page: Record<string, unknown> = { isPet, petUI, history: [], activeChat: null, attachments: [], chatRefillGeneration: 0, hostVisible: true, windowVisibility: { petVisible: true }, document: { hidden: false }, shown: () => seen.shown, greetedThisRun: new Set(), deviceSlow: { whole: (_id: string, done: Promise<void>) => done },
      get characterState() { return { activeId: seen.active, revision: seen.revision, cards: ['a', 'b'].map(card) }; }, get settings() { return { voice: { ...store.current.voice, enabled: seen.enabled }, pet: { visible: true } }; }, voiceReplyIds: new Set(), voiceUiGroups: new Map(), activeUser: null, replySpeechQueue: { replyId: null, cancel() {} },
      speechOutput, fishFallback: month, readingTtsConfig: () => characterTtsConfig(store.current as never, card(seen.active)), readingStops, mayShowOpeningGreeting, greetingArchiveMode, presentGreetingLine, clearAfterReply, restoredChatHistory: () => [], restoredChatRows: () => null, isTransientSwitch: () => true, TRANSIENT_SWITCH_DELAY_MS: 60, TRANSIENT_SWITCH_RETRIES: 20, chatRefill: { begin: () => () => {} },
      uiText: (line: string) => line, uiTemplate: () => '', $: () => ({ replaceChildren() { seen.answered = []; } }), text: () => {}, addMessage: (_role: string, line: string) => { seen.answered.push(line); }, window: { desktop }, endReplySpeech: () => {}, crypto: globalThis.crypto,
      draftAfterClear, chatChannel: { postMessage: (message: { type: string }) => { for (const other of windows.values()) if (other.name !== name) post(name, other.name, () => other.page.receiveChat(message)); } } };
    page.greetingHold = createGreetingHold(() => {}, () => page.chatRefillGeneration as number);
    const lifted = lift<WindowText>(WINDOW_TEXT, page);
    const show = page.presentGreetingLine as typeof presentGreetingLine;
    page.presentGreetingLine = (...args: Parameters<typeof presentGreetingLine>) => { const shown = show(...args); if (shown) seen.greeted.push(Date.now() - started); return shown; };
    return { name, id, seen, page: lifted, state: page,
      receive(channel: string, value: any) {
        if (channel === 'desk:speech') speechEvent(value as never);
        else if (channel === 'desk:tts-budget') month.update(value);
        else if (channel === 'desk:vision-context-cleared') lifted.visionCleared(value);
        else if (channel === 'desk:characters') { const changed = seen.active !== value.active; seen.active = value.active; seen.revision = value.revision; if (changed) { lifted.clearChat(false); lifted.refillChat(true); } }
        else if (channel === 'desk:settings') { const cuts = value.model !== page.model; page.model = value.model; seen.provider = value.provider; seen.enabled = value.enabled; if (cuts) lifted.speech.stop('switch'); if (!seen.enabled) lifted.speech.stop('switch'); }
        else if (channel === 'desk:own-line') { seen.bubble = value.text; void lifted.speech.speak(value.text, { ...store.current.voice, enabled: seen.enabled }, { replyId: value.id }).catch(() => {}); }
        else if (channel === 'desk:chat-started') { page.activeChat = value.id; lifted.speech.stop('new-reply'); seen.bubble = ''; }
        else if (channel === 'desk:chat-over') { if (page.activeChat === value.id) page.activeChat = null; }
      } };
  }
  const companionWindow = makeWindow('companion', COMPANION), chat = makeWindow('chat', CONTROLS);
  windows.set(COMPANION, companionWindow); windows.set(CONTROLS, chat);
  const settingsNow = () => ({ model: host.model, provider: settings.provider, enabled: settings.enabled });
  companionWindow.state.model = chat.state.model = host.model;

  return { host, now: () => Date.now() - started, fishBudget, styles, plan, runtime, made, heard, notices, noticesOf, companion: companionWindow, chat, text, settings,
    /** The window's own first question of a run. */
    start() { companionWindow.page.refillChat(true); chat.page.refillChat(true); },
    /** The companion window opened again with nothing kept (chat records off): it knows of no greeting and shows hers. */
    reopened() { (companionWindow.state.greetedThisRun as Set<string>).clear(); host.opened.clear(); companionWindow.state.history = []; companionWindow.page.speech.stop('window'); companionWindow.page.refillChat(true); },
    /** 「新对话」 on the chat page: the button's handler (src/wiring/settings-wiring.ts), both lines of it. */
    newChat() { chat.page.clearChat(true, true); void (chat.state.window as { desktop: { newConversation(): Promise<void> } }).desktop.newConversation().catch(() => {}); },
    /** Another character: the order of electron/wiring/cards-sync-wiring.ts. */
    async switchTo(id: string) {
      host.active = id; text.clearVisionContext(); runtime.stop(); text.clearReplySpeech();
      await new Promise(resolve => setTimeout(resolve, loadMs));
      if (host.active !== id) return;
      host.model = `C:/m/${id}.pmx`; broadcast('desk:settings', settingsNow());
      await change(() => { host.scopeId = id; const own = talks.get(id); if (own === undefined) freshTalk(); else host.conversation = own; }, sealMs);
      if (host.active !== id) return;
      try { text.refreshVisionContext(); } catch { /* settling */ }
      broadcast('desk:characters', { active: id, revision: ++revision });
    },
    /** A card is written for the chat page alone (cardVoiceNoticeShown answers only the page that asked): the companion window keeps the older writing. */
    writtenForChatPage() { chat.seen.revision = ++revision; },
    /** Another model for the same character: a settings save. */
    model(path: string) { host.model = path; runtime.stop(); text.clearReplySpeech(); broadcast('desk:settings', settingsNow()); },
    voice(provider: Provider) { settings.provider = provider; broadcast('desk:settings', settingsNow()); },
    /** The reading volume. */
    volume(value: number) { settings.volume = value; broadcast('desk:settings', settingsNow()); },
    readAloud(on: boolean) { settings.enabled = on; broadcast('desk:settings', settingsNow()); },
    /** A line she says on her own (a look, a feeding line): started by the host, shown and read by the companion window. */
    ownLine(id: string, line: string) { try { text.beginInitiativeSpeech(COMPANION, id); } catch { return; } send(COMPANION, 'desk:own-line', { id, text: line }); },
    /** You typed: the reply is accepted and planned; `over` ends it. */
    typed(id: string) { let scope: string; try { scope = text.speechScope(); } catch { return; } styles.begin(CONTROLS, id, scope); plan.beginCommit(CONTROLS, id, scope); broadcast('desk:chat-started', { id }); },
    over(id: string) { plan.cancelReply(id); if (plan.busy) plan.clear(); broadcast('desk:chat-over', { id }); },
    /** The microphone opens or a call starts: the window stops what it reads. */
    microphone() { companionWindow.page.speech.stop('voice-input'); },
    show(on: boolean) { companionWindow.seen.shown = on; if (!on) companionWindow.page.speech.stop('hidden'); },
    close() { clearInterval(clock); runtime.stop(); globalThis.MessageChannel = realChannel; },
  };
}
export type GreetingWorld = ReturnType<typeof greetingWorld>;
