// no-pet-ok-file: the wiring this world runs names the companion window pet (its sandbox needs the same name)
// A sentence the app says itself in the chat, from your line to what her voice makes of it (docs/claude/2026-12-23-command-receipt-voice.md).
// Real: the chat turn as the wiring wrote it (tests/helpers/chat-world.ts), the local command dialogue and its classifier, the host's
// read-aloud wiring (its scope, config, own-line start, nextReplySpeechSegment, acknowledgeReplySpeechReady, synthesizeSpeech), her reading
// styles, the reading plan, the speech runtime, and the window's reading queue. Stand-ins: the command's effect, her bubble, the sound and the
// synthesizer (nothing paid is called).
// Reads as text (test-affected selects the tests that use it when they change): 'electron/wiring/voice-wiring.ts', 'electron/wiring/reading-settlement-wiring.ts'.
import { createHash } from 'node:crypto';
import ts from 'typescript';
import { chatWorld, settle, tick } from './chat-world';
import { answerChatCommand } from '../../electron/wiring/brain-command-turn-wiring';
import { wireReadingSettlement } from '../../electron/wiring/reading-settlement-wiring';
import { wiringArgument, wiringDeclaration, wiringFunction, wiringHandler, WIRING_PRELUDE } from './wiring-source';
import { completeReading, freezeTurnSpeechStyle, ReplySpeechStyles } from '../../electron/mood/speech-emotion';
import { stageTurn } from '../../electron/brain/turn-owner/stage-turn'; // the app's own, with only whose turn it is set here: a part added to it is here too
import { classifyCompanionCommand, formatCompanionCommandReceipt } from '../../electron/settings/companion-command-intent';
import { createCommandDialogueTurn } from '../../electron/settings/companion-command-dialogue';
import { characterSpeechPersona } from '../../electron/voice/speech-persona';
import { CompletedReplySpeech } from '../../electron/voice/completed-reply-speech';
import { FrozenReadingVoices } from '../../electron/voice/frozen-reading-voices';
import { SpeechRuntime } from '../../electron/voice/speech-runtime';
import { readingScope, readingVoice } from '../../electron/voice/stage-voices';
import { CompletedReplySpeechQueue } from '../../src/voice/completed-reply-speech-queue';
import { characterTtsConfig } from '../../shared/voice/character-voice-resolver';
import { DEFAULT_TTS_CONFIG, isCloudTtsProvider, type ApprovedReplySpeechSegment, type TtsConfig, type TtsProvider } from '../../shared/voice/tts';

export const WINDOW = 7;
export const PROVIDERS: readonly TtsProvider[] = ['instrument', 'system', 'bailian', 'fish'];
export const COMMAND = '朗读音量调到50%';

const HOST_TEXT = [WIRING_PRELUDE, wiringDeclaration('ownerScope'), wiringDeclaration('speechScope'), wiringFunction('beginInitiativeSpeech'), wiringFunction('withCompletedPrefixProof'), ...['cancelCompletedReply', 'cancelReplyStyle', 'clearReplySpeech', 'replySpeechBusy'].map(name => wiringFunction(name)),
  `return { config: (${wiringArgument('speechRuntime', 0)}), synthesize: (${wiringHandler('synthesizeSpeech')}), next: (${wiringHandler('nextReplySpeechSegment')}), ready: (${wiringHandler('acknowledgeReplySpeechReady')}), speechScope, begin: beginInitiativeSpeech, cancelReplyStyle, clearReplySpeech, busy: replySpeechBusy };`].join('\n');
const hostCode = ts.transpileModule(HOST_TEXT, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;

export interface ReadAloudHost {
  config(owner: number, context?: { replyId: string }): TtsConfig;
  synthesize(sender: number, id: string, text: string, context?: unknown): Promise<void>;
  next(sender: number, id: string, completed?: number): Promise<ApprovedReplySpeechSegment | null>;
  ready(sender: number, id: string): Promise<boolean>;
  speechScope(replyId?: string): string;
  /** Her own line's start (nobody asked). */
  begin(sender: number, id: string, owner?: string): void;
  cancelReplyStyle(id: string, by?: string): boolean;
  clearReplySpeech(by?: string): void;
  busy(): boolean;
}
/** The host's read-aloud wiring over these names. */
export const readAloudHost = (names: Record<string, unknown>): ReadAloudHost => new Function(...Object.keys(names), hostCode)(...Object.values(names)) as ReadAloudHost;

export interface ReceiptWorldOptions {
  provider: TtsProvider;
  /** A cloud voice with no key saved: her instrument voice reads for it. */
  noKey?: boolean;
  voiceOff?: boolean;
  inCall?: boolean;
  /** Somebody else on the full-screen stage is the one you are talking to. */
  stage?: boolean;
  /** COMMAND_RECEIPT_VOICE_KNOBS.paidVoice for this run. Left out: off, as it ships. */
  paid?: boolean;
  /** How she feels when she answers (her mood's main label). */
  feels?: string;
  /** What the command turns out to have done (left out: the reading volume set to 50). */
  did?: { actionId: string; value: number | string };
  /** The command cannot be judged (the admission throws). */
  unconfirmed?: boolean;
  /** You sent a picture with the line. */
  picture?: boolean;
  /** Holds the turn's finish until this resolves. */
  finishing?: Promise<void>;
}

export function receiptWorld(options: ReceiptWorldOptions) {
  const card = (id: string) => ({ id, name: id.toUpperCase(), personality: '', description: '沉稳的人', systemPrompt: '', voice: { provider: settings.provider, voiceId: `v-${id}` } });
  const settings = { enabled: !options.voiceOff, provider: options.provider };
  const characterCards = { getActive: () => card('c1'), getCard: card };
  const store = { directory: 'tmp/profile', get current() { return { provider: { kind: 'claude', model: 'opus' }, persona: 'P', model: { path: 'm.pmx', url: 'u' },
    tts: { ...structuredClone(DEFAULT_TTS_CONFIG) as TtsConfig, provider: settings.provider, ...(options.noKey ? { apiKey: '', fishApiKey: '' } : { apiKey: 'placeholder-not-a-key', apiHost: 'https://example.invalid', fishApiKey: 'placeholder-not-a-key' }) },
    voice: { pauseTalk: false, firstChunk: 'sentence', enabled: settings.enabled, volume: 1, voiceURI: '' }, pet: { alwaysOnTop: false, visible: true, followMouse: false, breath: 35 } }; } };
  const styles = new ReplySpeechStyles(), plan = new CompletedReplySpeech(), ledger: unknown[][] = [];
  const readingLedger = { expect: (...args: unknown[]) => { ledger.push(['expect', ...args]); }, cancelled: (...args: unknown[]) => { ledger.push(['cancelled', ...args]); },
    isSettled: () => false, asked() {}, ended() {}, heard() {}, ownerGone() {} };
  const companion = {
    currentScope: () => ({ characterId: 'c1', providerScope: 'claude' }), currentSpeechScope: () => 'scope-1', speechScopeOf: (id: string) => `seat-${id}`,
    conversationId: 'conv', memory: { turnStartedAt: () => 0 }, moodOf: () => null,
    mood: { get: () => ({ snapshot: { context: 'neutral', primary: options.feels ?? 'happy' }, characterId: 'c1' }), isDeveloperMode: () => false, cancelChatGesture() {} },
    userState: { current: () => null }, newConversation: async () => {},
    begin: async (id: string, _text: string, _persona: string, emit: (type: string, text: string) => void) => ({
      id, scope: { characterId: options.stage ? 'guest' : 'c1', providerScope: 'claude' }, persona: 'PERSONA', push: (type: string, text: string) => emit(type, text),
      finish: async (status: string) => { await options.finishing; finishes.push(status); }, speakOnly: undefined, emptyReply: () => false,
    }),
  };
  const synthesized: { text: string; voice: string; provider: string; mood: string | undefined }[] = [], events: { type: string; message?: string }[] = [];
  const finishes: string[] = [];
  let host!: ReadAloudHost;
  const runtime = new SpeechRuntime((owner, context) => host.config(owner, context), (_owner, event) => { events.push(event as never); },
    // Every provider goes to the fake: the real Bailian client is never reached.
    ((async (config: TtsConfig, text: string, _signal: unknown, _emit: unknown, extra?: { mood?: string }) => { synthesized.push({ text, voice: config.provider === 'fish' ? config.fishVoiceId ?? '' : config.voice, provider: config.provider, mood: extra?.mood }); }) as never));
  /** Her bubble: it shows what is asked of it at once. */
  const surface = { waitForCompletedPrefix: async (full: () => string | null, _end: number, _signal: unknown, _ms: number, commit: (text: string) => boolean) => commit(full() ?? ''),
    bubbleLost: () => true, followingText: () => null, isCompletedPrefixCurrent: () => true, waitForPresentation: async () => true, isPresentationCurrent: () => true };
  const shared = { companion, characterCards, store, replySpeechStyles: styles, completedReplySpeech: plan, characterTtsConfig, completeReading, characterSpeechPersona,
    completedFatigueFeeling: () => undefined, journalExtras: { readingLedger, readNotes: { offered() {} }, reading: { unread() {} } }, voiceCall: { on: options.inCall === true, breath: async () => false } };
  const hostEnv: Record<string, unknown> = { ...shared, pet: { webContents: { id: WINDOW }, isDestroyed: () => false }, controls: null, frozenVoices: new FrozenReadingVoices(), speechRuntime: runtime,
    readingScope, readingVoice, createHash, textMemorialHost: null, lastAmbientSpeech: null, lastVisionSpeech: null, visionPresentation: null, petReply: surface, replySurface: () => surface,
    syncFatigueActivity: () => {}, suspendAmbientSpeech: () => {}, unbound: null, herOnScreen: () => true, herHereNow: () => true, noteReadCancel: () => {},
    broadcast: () => {}, windows: () => [], replyRhythm: { withGap: <T>(piece: T) => piece }, BUBBLE_FOLLOW_KNOBS: { proofWaitMs: 1000 } };
  host = readAloudHost(hostEnv);

  const owner = options.stage ? 'guest' : 'c1';
  const chat = chatWorld({ ...(options.picture ? { attachments: [{ source: 'screen', dataUrl: 'data:image/png;base64,AA==' }] } : {}), env: { ...shared, speechScope: () => host.speechScope(), freezeTurnSpeechStyle, createCommandDialogueTurn, classifyCompanionCommand, formatCompanionCommandReceipt,
    companionCommands: { admit: () => { if (options.unconfirmed) throw new Error('synthetic'); return { opaque: {} }; }, invalidate() {}, run: async () => { const requestId = [...chat.pending.keys()].at(-1)!; return { requestId, receipt: { requestId, status: 'applied', persistence: 'saved', presentation: 'not-requested', ...(options.did ?? { actionId: 'voice.set-volume', value: 50 }) } }; } },
    stageTurn: { ...stageTurn, owner: (_line: number | undefined, current: string | undefined) => options.stage ? owner : current, receive: () => options.stage ? owner : null, settings: <T>(value: T) => value },
    cancelReplyStyle: (id: string, by?: string) => host.cancelReplyStyle(id, by), clearReplySpeech: (by?: string) => host.clearReplySpeech(by),
    ...(options.paid ? { answerChatCommand: (needs: never, reply: never) => answerChatCommand(needs, reply, { paidVoice: true }) } : {}) } });

  /** The host's late reading (electron/wiring/reading-settlement-wiring.ts), as the ledger would ask for it. */
  let late!: (job: unknown) => number | null, expected!: (job: unknown) => void;
  wireReadingSettlement({ here: () => true, needs: { store, pet: null, controls: null, unbound: null, journalExtras: { readingLedger: { connect: (ledgerHost: { readLate(job: unknown): number | null; expected(job: unknown): void }) => { late = ledgerHost.readLate; expected = ledgerHost.expected; } } } } as never,
    plan, windows: () => [{ webContents: { id: WINDOW, send() {}, isDestroyed: () => false, isCrashed: () => false }, isDestroyed: () => false } as never], styles, voiceCall: { on: false }, sounding: () => false,
    speechScope: id => host.speechScope(id), cancelSpeech() {}, freezeNow: (sender, id) => { styles.begin(sender, id, host.speechScope(id)); styles.complete(sender, id, host.speechScope(id), { context: 'neutral', primary: 'calm' }, { instruction: '', emotion: 'custom' }); } });

  // ---- the window: it asks for the reply's sentences with its own queue; a cloud sentence goes back to the host to be synthesized
  const read: string[] = [], errors: string[] = [];
  let turn = 0;
  const queue = new CompletedReplySpeechQueue({ nextReplySpeechSegment: (id, completed) => host.next(WINDOW, id, completed), cancelReplySpeech: async () => {} },
    async piece => {
      read.push(piece.text);
      if (!isCloudTtsProvider(characterTtsConfig(store.current as never, card(owner)).provider)) return; // the free voices are made in the window
      const request = `t_${++turn}`;
      await host.synthesize(WINDOW, request, piece.text, piece.context);
      runtime.release(WINDOW, request);
    }, () => settings.enabled);
  const speak = async (id: string) => { try { await queue.speak(id); } catch (error) { errors.push((error as Error).message); } };

  return { chat, host, styles, plan, runtime, settings, read, synthesized, errors, events, ledger, finishes, speak, late: (id: string, scope: string) => late({ replyId: id, sender: WINDOW, scope, text: COMMAND, how: 'typed', inCall: false }),
    /** The reading ledger's word that this reply may be read late from here on (told when the turn is finished). */
    expected: (id: string) => expected({ replyId: id }),
    /** The words of the reply so far, as the window got them. */
    shown: (id: string) => chat.events.filter(event => event.id === id && event.type === 'delta').map(event => event.text).join(''),
    /**
     * You type `text`. `early`: the window asks for her voice at the first words (as it does while a reply streams); otherwise once the reply
     * is done. Resolves once the reply is over and the window's reading ended.
     */
    async say(id: string, text = COMMAND, early = false) {
      chat.send(id, text, WINDOW);
      let reading: Promise<void> | null = null;
      if (early) {
        for (let i = 0; i < 400 && !chat.events.some(event => event.id === id && event.type === 'delta'); i++) await tick();
        if (settings.enabled) reading = speak(id);
      }
      await settle(() => chat.settled(id), 'the reply is over');
      if (!early && settings.enabled) reading = speak(id);
      await reading;
    } };
}
