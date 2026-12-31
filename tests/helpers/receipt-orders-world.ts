// no-pet-ok-file: the wiring this world runs names the companion window pet (its sandbox needs the same name)
// An evening of small controls, replies and changes between the host and the window that reads (docs/claude/2026-12-23-command-receipt-voice-review.md).
// Real: everything tests/helpers/receipt-voice-world.ts runs, and here also the command host (tickets, expiry, choices), its classifier, the
// host's cancels, the reading ledger with its late reading, and the window's queue with its own delay each way. Stand-ins: what a command
// writes, her bubble, the sound and the synthesizer (nothing paid is called). Time is node:test's mock timers.
import { createHash } from 'node:crypto';
import { chatWorld } from './chat-world';
import { readAloudHost, type ReadAloudHost } from './receipt-voice-world';
import { answerChatCommand } from '../../electron/wiring/brain-command-turn-wiring';
import { wireReadingSettlement } from '../../electron/wiring/reading-settlement-wiring';
import { completeReading, freezeTurnSpeechStyle, ReplySpeechStyles } from '../../electron/mood/speech-emotion';
import { CompanionCommandHost } from '../../electron/settings/companion-command-host';
import { stageTurn } from '../../electron/brain/turn-owner/stage-turn'; // the app's own, with only whose turn it is set here: a part added to it is here too
import { classifyCompanionCommand, formatCompanionCommandReceipt } from '../../electron/settings/companion-command-intent';
import { characterSpeechPersona } from '../../electron/voice/speech-persona';
import { CompletedReplySpeech } from '../../electron/voice/completed-reply-speech';
import { FrozenReadingVoices } from '../../electron/voice/frozen-reading-voices';
import { ReadingLedger } from '../../electron/voice/reading-ledger';
import { SpeechRuntime } from '../../electron/voice/speech-runtime';
import { readingScope, readingVoice } from '../../electron/voice/stage-voices';
import { CompletedReplySpeechQueue } from '../../src/voice/completed-reply-speech-queue';
import { characterTtsConfig } from '../../shared/voice/character-voice-resolver';
import { DEFAULT_TTS_CONFIG, isCloudTtsProvider, type TtsConfig, type TtsProvider } from '../../shared/voice/tts';

export const WINDOW = 7;
export interface OrdersOptions {
  provider: TtsProvider; paid?: boolean;
  /** One hop between the window and the host, her sentence's sound, the synthesizer, a command's save and a turn's archive, in ms. */
  hopMs: number; soundMs: number; synthMs: number; saveMs(): number; archiveMs(): number;
  /** Her bubble does not come up for this sentence (asked per sentence). */
  bubbleFails?(): boolean;
}
const REPLY = ['嗯，我在。', '今天也辛苦了。'];
const wait = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

export function ordersWorld(options: OrdersOptions) {
  const settings = { provider: options.provider, enabled: true, volume: 1, onTop: false, visible: true, follow: true, breath: 0.3 };
  const seat = { active: 'c1', stage: null as string | null, conversation: 1, call: false };
  const card = (id: string) => ({ id, name: id.toUpperCase(), personality: '', description: '沉稳的人', systemPrompt: '', voice: { provider: settings.provider, voiceId: `v-${id}` } });
  const characterCards = { getActive: () => card(seat.active), getCard: card };
  const store = { directory: 'tmp/profile', get current() { return { provider: { kind: 'claude', model: 'opus' }, persona: 'P', model: { path: 'm.pmx', url: 'u' },
    tts: { ...structuredClone(DEFAULT_TTS_CONFIG) as TtsConfig, provider: settings.provider, apiKey: 'placeholder-not-a-key', apiHost: 'https://example.invalid', fishApiKey: 'placeholder-not-a-key' },
    voice: { pauseTalk: false, firstChunk: 'sentence', enabled: settings.enabled, volume: settings.volume, voiceURI: '' }, pet: { alwaysOnTop: settings.onTop, visible: settings.visible, followMouse: settings.follow, breath: settings.breath } }; } };
  const styles = new ReplySpeechStyles(), plan = new CompletedReplySpeech();
  const rows: { id: string | undefined; by: string }[] = [];
  const ledger = new ReadingLedger({ timers: { set: (run, ms) => setTimeout(run, ms), clear: handle => clearTimeout(handle as never) }, idleMs: 60_000, write: (by, _noted, id) => { rows.push({ id, by }); } });
  const deskScope = () => `desk-${seat.active}-${seat.conversation}`;
  const said = new Map<string, string>();
  const companion = {
    currentScope: () => ({ characterId: seat.active, providerScope: 'claude' }), currentSpeechScope: deskScope, speechScopeOf: (id: string) => { if (seat.stage !== id) throw new Error('she left'); return `seat-${id}-${seat.conversation}`; },
    conversationId: 'conv', memory: { turnStartedAt: () => 0 }, moodOf: () => null,
    mood: { get: () => ({ snapshot: { context: 'neutral', primary: 'happy' }, characterId: seat.active }), isDeveloperMode: () => false, cancelChatGesture() {} },
    userState: { current: () => null }, newConversation: async () => {},
    begin: async (id: string, _text: string, _persona: string, emit: (type: string, text: string) => void) => {
      const from = deskScope(); let held = ''; // the real protocol lets short words out only when the turn is finished
      return { id, scope: { characterId: seat.active, providerScope: 'claude' }, persona: 'PERSONA', relationshipOpening: '', relationshipTag: '', relationshipMemes: true, withCurrentRecall: (persona: string) => persona,
        push: (type: string, text: string) => { if (type === 'delta') held += text; }, speechMood: () => ({ context: 'neutral', primary: 'happy' }), lookOffer: () => false, herFileProposal: () => null, settingProposal: () => null,
        profileReplyAccepted: () => false, textMemorialProposal: () => null, shownReply: () => said.get(id) ?? null, emptyReply: () => false, speakOnly: undefined,
        finish: async (_status: string) => { if (held && from === deskScope()) { said.set(id, held); emit('delta', held); } held = ''; await wait(options.archiveMs()); } };
    },
  };
  const made: { replyId: string | undefined; text: string; voice: string; provider: string }[] = [];
  let host!: ReadAloudHost;
  const runtime = new SpeechRuntime((owner, context) => host.config(owner, context), () => {},
    ((async (config: TtsConfig, text: string, signal: AbortSignal, _emit: unknown, extra?: { replyId?: string }) => { made.push({ replyId: extra?.replyId, text, voice: config.fishVoiceId || config.voice, provider: config.provider }); await wait(options.synthMs); signal.throwIfAborted(); }) as never));
  const surface = { waitForCompletedPrefix: async (full: () => string | null, _end: number, signal: AbortSignal, _ms: number, commit: (text: string) => boolean) => { await wait(3); return !signal.aborted && !options.bubbleFails?.() && commit(full() ?? ''); },
    bubbleLost: () => true, followingText: () => null, isCompletedPrefixCurrent: () => true, waitForPresentation: async () => true, isPresentationCurrent: () => true };
  const page = { webContents: { id: WINDOW, send: (channel: string, id: string) => { setTimeout(() => hear(channel, id), options.hopMs); }, isDestroyed: () => false, isCrashed: () => false }, isDestroyed: () => false, isVisible: () => true };
  const voiceCall = { get on() { return seat.call; }, breath: async () => false };
  const shared = { companion, characterCards, store, replySpeechStyles: styles, completedReplySpeech: plan, characterTtsConfig, completeReading, characterSpeechPersona,
    completedFatigueFeeling: () => undefined, journalExtras: { readingLedger: ledger, readNotes: { offered() {} }, reading: { unread() {} } }, voiceCall };
  host = readAloudHost({ ...shared, pet: page, controls: null, frozenVoices: new FrozenReadingVoices(), speechRuntime: runtime, readingScope, readingVoice, createHash, textMemorialHost: null, lastAmbientSpeech: null,
    lastVisionSpeech: null, visionPresentation: null, petReply: surface, replySurface: () => surface, syncFatigueActivity() {}, suspendAmbientSpeech() {}, unbound: null, herOnScreen: () => settings.visible, herHereNow: () => settings.visible, noteReadCancel() {},
    broadcast() {}, windows: () => [page], replyRhythm: { withGap: <T>(piece: T) => piece }, BUBBLE_FOLLOW_KNOBS: { proofWaitMs: 1000 } });
  wireReadingSettlement({ needs: { store, pet: page, controls: null, unbound: null, journalExtras: { readingLedger: ledger } } as never, here: () => settings.visible, plan, windows: () => [page as never], styles, voiceCall: voiceCall as never,
    sounding: () => runtime.busy || playing !== null, speechScope: id => host.speechScope(id), cancelSpeech: (owner, id) => { runtime.cancelReply(owner, id); }, freezeNow: (sender, id, owner) => host.begin(sender, id, owner) });

  // ---- the command host over what a command writes
  let revision = 0; const context = () => `${deskScope()}-${seat.stage ?? ''}`;
  const target = (value: boolean | number) => ({ contextId: context(), value, revision });
  const commit = async (write: () => void, value: boolean | number) => { await wait(options.saveMs()); write(); revision++; return { persistence: 'saved' as const, presentation: 'not-requested' as const, value }; };
  let choice = 0;
  const commands = new CompanionCommandHost({ now: Date.now, id: () => `choice-${++choice}`, classify: classifyCompanionCommand, format: formatCompanionCommandReceipt, enqueue: run => run(), publish() {},
    target: (_owner, action) => target(action === 'pet.set-always-on-top' ? settings.onTop : action === 'pet.set-visible' ? settings.visible : settings.follow) as never,
    volumeTarget: () => target(settings.volume) as never, breathTarget: () => target(settings.breath) as never, readoutTarget: () => ({ contextId: context(), value: false, revision: 0, identity: null }), stopReadout: () => { host.clearReplySpeech('stop'); return 'stopped'; },
    commitVolume: percent => commit(() => { settings.volume = percent / 100; }, percent), commit: (value, action) => commit(() => { if (action === 'pet.set-always-on-top') settings.onTop = value; else if (action === 'pet.set-follow-mouse') settings.follow = value; }, value) });

  // ---- the window: every message to or from the host takes a hop
  const read: { id: string; index: number; text: string; at: number }[] = [], errors: { id: string; message: string; at: number }[] = [], asked = new Set<string>();
  let playing: { cut(): void } | null = null, request = 0;
  const toHost = async <T>(run: () => Promise<T> | T): Promise<T> => { await wait(options.hopMs); try { return await run(); } finally { await wait(options.hopMs); } };
  const queue = new CompletedReplySpeechQueue({ nextReplySpeechSegment: (id, completed) => toHost(() => host.next(WINDOW, id, completed)),
    cancelReplySpeech: (id, by) => toHost(() => { if (plan.isOrdinary(WINDOW, id, host.speechScope(id))) host.cancelReplyStyle(id, by ?? undefined); }) }, async piece => {
    if (isCloudTtsProvider(characterTtsConfig(store.current as never, card(styles.ownerOf(piece.replyId) ?? seat.active)).provider)) {
      const id = `t_${++request}`; await toHost(() => host.synthesize(WINDOW, id, piece.text, piece.context)); runtime.release(WINDOW, id);
      if (queue.replyId !== piece.replyId) return;
    }
    read.push({ id: piece.replyId, index: piece.index, text: piece.text, at: Date.now() }); ledger.heard(piece.replyId);
    await new Promise<void>(resolve => { const timer = setTimeout(resolve, options.soundMs); playing = { cut: () => { clearTimeout(timer); resolve(); } }; });
    playing = null; plan.noteHeard(piece.replyId, piece.index, 'end'); ledger.recorded(piece.replyId);
  }, () => settings.enabled && settings.visible);
  const speak = (id: string) => { asked.add(id); void queue.speak(id).catch(error => { errors.push({ id, message: (error as Error).message, at: Date.now() }); }); };
  function hear(channel: string, id: string): void {
    if (channel === 'desk:reply-speech-cancelled' && queue.replyId === id) { queue.hostEnded(id); playing?.cut(); }
    if (channel === 'desk:reply-read-late') speak(id);
  }

  const words = new Map<string, string>(), over = new Map<string, string>(), silent = new Set<string>(), left = new Set<string>(); // what the page shows, how each turn ended, the lines shown apart (readout controls), the turns the page has left
  const chat = chatWorld({ stream: REPLY, env: { ...shared, speechScope: () => host.speechScope(), freezeTurnSpeechStyle, companionCommands: commands, companionCommandContext: context, windows: () => [],
    cancelReplyStyle: (id: string, by?: string) => host.cancelReplyStyle(id, by), clearReplySpeech: (by?: string) => host.clearReplySpeech(by),
    answerChatCommand: (needs: never, reply: never) => answerChatCommand(needs, reply, { paidVoice: options.paid === true }),
    stageTurn: { ...stageTurn, owner: (_line: number | undefined, current: string | undefined) => seat.stage ?? current, receive: () => seat.stage ?? null, settings: <T>(value: T) => value, ownHistory: () => true },
    send: (_owner: number, event: { id: string; type: string; text?: string }) => { setTimeout(() => {
      if (left.has(event.id)) return; // the page was cleared: a late piece of the old reply is not its reply any more
      if (event.type === 'delta') { words.set(event.id, (words.get(event.id) ?? '') + event.text); if (settings.enabled && settings.visible && !silent.has(event.id) && !asked.has(event.id)) speak(event.id); }
      if (event.type === 'done' || event.type === 'error') { over.set(event.id, event.type); if (event.type === 'done' && settings.enabled && settings.visible && !silent.has(event.id) && !asked.has(event.id) && words.get(event.id)) speak(event.id); }
    }, options.hopMs); } } });

  return { chat, commands, host, styles, plan, ledger, settings, seat, rows, made, read, errors, words, over,
    busy: () => chat.pending.size > 0,
    /** You type a line: the page stops what it reads. `apart`: the page shows its answer apart and never reads it (a readout control). */
    type(id: string, text: string, apart = false): boolean {
      if (chat.pending.size) return false;
      if (apart) silent.add(id); else { queue.cancel('newer-line'); playing?.cut(); }
      chat.send(id, text, WINDOW); return true;
    },
    readAloud(on: boolean) { settings.enabled = on; if (!on) { queue.cancel('switch'); playing?.cut(); } },
    stop(id: string) { queue.cancel('stop'); playing?.cut(); chat.cancel(WINDOW, id); },
    /** 「新对话」, another character, somebody else to talk to: what is under way ends, as its handlers do. */
    turnOver(change: () => void) { commands.invalidate(); queue.cancel('switch'); playing?.cut(); host.clearReplySpeech(); for (const [id, task] of chat.pending) { left.add(id); task.controller.abort(); } change(); },
    /** A line of her own, when nothing else is said. */
    ownLine(id: string): boolean {
      if (chat.pending.size || host.busy() || playing || !settings.enabled || !settings.visible) return false;
      host.begin(WINDOW, id); if (isCloudTtsProvider(characterTtsConfig(store.current as never, card(seat.active)).provider)) { const key = `t_${++request}`; void host.synthesize(WINDOW, key, '看，外面下雨了。', { replyId: id }).then(() => runtime.release(WINDOW, key), () => {}); } return true;
    } };
}
export type OrdersWorld = ReturnType<typeof ordersWorld>;
