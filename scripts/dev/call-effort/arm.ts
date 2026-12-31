// A/B measurements on the app's own parts (I-257 thinking strength; 2026-12-22 the chat model): one arm = one character's call, or (mode
// 'typed', ./typed.ts) her typed chat. CompanionService with the preinstalled card's compiled
// persona, the real VoiceChatHost (the ports a call turn has in electron/wiring/senses-voice-input-wiring.ts), PersistentClaudeChat with the
// options electron/wiring/brain-wiring.ts gives it, ClaudeChatProcess with the app's argument builder and the app's own launcher. The one
// difference between the arms, at the spawn: arm B appends arguments (`--effort low`) or has another value after `--model`. Replaced: the recognizer (the words come in as
// text), the reading (only its input is timed), the windows; no camera, screen or microphone, no app profile (a temporary folder per arm).
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { DEFAULT_SETTINGS } from '../../../shared/foundation/defaults';
import { cardLanguageOf, compileCharacterPersona, effectiveCharacterMood } from '../../../shared/cards';
import { speechRecognitionNote } from '../../../shared/voice';
import { VOICE_CALL_SPOKEN_STYLE } from '../../../shared/voice/voice-call';
import { resolveLongChatKnobs } from '../../../shared/behaviors/long-chat/knobs';
import { DEFAULT_EMOJI_SETTINGS, EMOJI_CATALOG } from '../../../shared/stage/single-emoji';
import { CompanionService } from '../../../electron/brain/companion';
import { PersistentClaudeChat, type ClaudeTimingInfo } from '../../../electron/brain/claude-session';
import { ClaudeChatProcess } from '../../../electron/brain/claude-process';
import { launchClaude, type ClaudeLaunch } from '../../../electron/brain/claude-launch';
import { APP_REPLY_OPENING } from '../../../electron/brain/reply-opening';
import { ChatSettingProposals } from '../../../electron/brain/chat-settings';
import { i139ChatEdge } from '../../../electron/brain/i139-chat';
import { longChatHistory } from '../../../electron/brain/long-chat/host';
import { speakOnlyJudgeOptions, speakOnlySessionOptions } from '../../../electron/brain/speak-only/wiring';
import { speechBeatsFor } from '../../../electron/brain/speech-beats/host';
import { relationshipCardOf } from '../../../electron/memory/relationship/host';
import { MediaRuntime } from '../../../electron/senses/media-runtime';
import { VoiceChatHost } from '../../../electron/voice/voice-chat-host';
import { CallOffers } from '../../../electron/voice/call-offers';
import { encodeWav } from '../../../src/senses/MediaInput';
import { IncrementalReplySegments } from '../../../shared/voice/incremental-reply-segments';
import { typedChat } from './typed';
import type { Character } from './lines';

export type ArmId = 'A' | 'B';
/** What one arm changes at the spawn: arguments appended, and/or the value after --model replaced (null: as the app put it). */
export interface ArmSpec { add: readonly string[]; model: string | null }
export const EFFORT_ARMS: Readonly<Record<ArmId, ArmSpec>> = { A: { add: [], model: null }, B: { add: ['--effort', 'low'], model: null } };
export const modelArms = (model: string): Readonly<Record<ArmId, ArmSpec>> => ({ A: { add: [], model: null }, B: { add: [], model } });
export type TurnMode = 'call' | 'typed';

/** The arguments as this arm starts Claude Code. Throws when the app gave no --model to replace. */
export function armArguments(args: readonly string[], spec: ArmSpec): string[] {
  const out = [...args, ...spec.add];
  if (spec.model === null) return out;
  const at = out.indexOf('--model');
  if (at < 0 || at + 1 >= out.length) throw new Error('the app started Claude Code without --model: nothing to replace');
  out[at + 1] = spec.model;
  return out;
}
const modelOf = (args: readonly string[]) => args.includes('--model') ? args[args.indexOf('--model') + 1] : '';
/** Everything but the model value and the system prompt, as one short hash: equal in both arms of a model comparison. */
const restOf = (args: readonly string[]) => createHash('sha256').update(JSON.stringify(args.filter((_, i) => !['--model', '--system-prompt'].includes(args[i - 1])))).digest('hex').slice(0, 12);

export interface Usage { input: number | null; output: number | null; cacheRead: number | null; cacheWrite: number | null }
export interface TurnRecord {
  /** From the moment the app hands this turn to her Claude chat (ms). */
  firstDeltaMs: number | null; audibleMs: number | null; endMs: number | null;
  /** From the moment the recognized words go into the voice host to that hand-over (ms). */
  dispatchMs: number | null;
  raw: string; visible: string; chars: number;
  openingOk: boolean; leadChars: number; tailOk: boolean; tailAtEnd: boolean;
  /** This turn's instructions asked for a private state tail (a typed turn usually does not: speak-only). */
  tailAsked: boolean;
  usage: Usage | null; thinkingBlocks: number; thinkingChars: number; firstThinkingMs: number | null;
  model: string | null; process: string | null; reuse: string | null; sessionTurn: number | null; inputChars: number | null;
  leg: string | null; error: string | null;
  /** The end of the first whole sentence, as the app's own splitter releases it from the visible text (the end when it never did). */
  sentenceMs: number | null; sentenceAtEnd: boolean;
  /** Every text delta of the model (markers and tail included) and every visible one: [ms from the hand-over, text]. */
  rawDeltas: [number, string][]; visibleDeltas: [number, string][];
  /** What this arm's processes were started with (--model values, hash of the rest) and what Claude Code and the API reported. */
  modelArgs: string[]; argsRest: string[]; initModels: string[]; replyModels: string[];
  billed: Record<string, { contextWindow: number | null; maxOutputTokens: number | null }>;
  /** New stderr lines of this arm's processes since its last turn. */
  stderr: string[];
}

export interface ArmOptions {
  id: ArmId;
  spec: ArmSpec;
  mode: TurnMode;
  character: Character;
  /** Counted before a user message is written to Claude Code; throws at the cap, and then nothing is written. */
  take(): void;
  /** Dry run: the fake Claude's script, run with node. Absent: the user's own Claude Code, started as the app starts it. */
  fake?: string;
  log(line: string): void;
  /** Typed turns only (scripts/dev/she-hears/): another fixed prompt, the script's own setting cards, one more block of a turn's private context. */
  system?: string;
  proposals?: ChatSettingProposals;
  extra?: (text: string) => string;
  /** Which of the user's switches are on, so she is told what the app would tell her (no picture goes along). */
  open?: { cameraImages?: boolean; screenSharing?: boolean };
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const fresh = (): TurnRecord => ({ firstDeltaMs: null, audibleMs: null, endMs: null, dispatchMs: null, raw: '', visible: '', chars: 0,
  openingOk: false, leadChars: 0, tailOk: false, tailAtEnd: false, tailAsked: false, usage: null, thinkingBlocks: 0, thinkingChars: 0, firstThinkingMs: null,
  model: null, process: null, reuse: null, sessionTurn: null, inputChars: null, leg: null, error: null,
  sentenceMs: null, sentenceAtEnd: false, rawDeltas: [], visibleDeltas: [], modelArgs: [], argsRest: [], initModels: [], replyModels: [], billed: {}, stderr: [] });
const once = (list: string[], value: unknown) => { if (typeof value === 'string' && value && !list.includes(value)) list.push(value); };

/** The opening marker first, and the state tail of this turn's code present, readable and last. */
export function markersOf(raw: string, nonce: string): Pick<TurnRecord, 'openingOk' | 'leadChars' | 'tailOk' | 'tailAtEnd'> {
  const at = raw.indexOf('<sh-open>');
  const leadChars = at < 0 ? [...raw].length : [...raw.slice(0, at).trim()].length;
  const tail = nonce ? new RegExp(`<sh-state-${nonce}>([\\s\\S]*?)</sh-state-${nonce}>`, 'u').exec(raw) : null;
  let tailOk = false;
  if (tail) { try { tailOk = typeof JSON.parse(tail[1]) === 'object'; } catch { tailOk = false; } }
  return { openingOk: at >= 0 && leadChars === 0, leadChars, tailOk, tailAtEnd: !!tail && !raw.slice(tail.index + tail[0].length).trim() };
}

export async function makeArm(options: ArmOptions) {
  const { id, spec, mode: turnMode, character, log } = options;
  const card = character.card(), persona = compileCharacterPersona(card), mood = effectiveCharacterMood(card);
  const directory = await mkdtemp(path.join(os.tmpdir(), 'call-effort-'));
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.provider.kind = 'claude'; // model '' stays: the app's default chat model
  settings.persona = persona;
  const longChat = resolveLongChatKnobs('development', true, {});
  const language = () => cardLanguageOf(card);

  let current = fresh(), dispatchedAt = 0, nonce = '', info: ClaudeTimingInfo | null = null;
  const since = () => Math.round(performance.now() - dispatchedAt);
  const modelArgs: string[] = [], argsRest: string[] = [], stderrNew: string[] = [];
  let segments = new IncrementalReplySegments();
  const shown = (text: string) => {
    if (current.audibleMs === null && /\S/u.test(text)) current.audibleMs = since();
    current.visible += text;
    current.visibleDeltas.push([since(), text]);
    if (current.sentenceMs === null && segments.push(text).length) current.sentenceMs = since();
  };

  // ---- her companion service, as electron/wiring/brain-wiring.ts sets the parts a call turn reads
  const companion = new CompanionService(directory, () => {});
  await companion.load();
  companion.setReplyOpening(APP_REPLY_OPENING);
  companion.setDraftFill(true);
  const emoji = { offered: () => EMOJI_CATALOG, manner: () => ({ density: DEFAULT_EMOJI_SETTINGS.density, playfulOnly: DEFAULT_EMOJI_SETTINGS.playfulOnly }), chosen: () => {}, dropped: () => {} };
  companion.setSpeakOnly(speakOnlyJudgeOptions(async () => '', true, emoji, async () => '')); // the voice leg reads only the emoji list from it
  companion.relationship.setCardSource(() => relationshipCardOf(card));
  companion.stageMoods.setTemplateSource(() => mood);
  companion.setLanguageSource(language);
  companion.memory.setSpeakerSource(characterId => ({ characterId, name: card.name }));
  await companion.context(character.id + '-preinstalled', settings.provider, persona, mood);

  // ---- her warm process. The tap only counts, times and reads; the arm's one change to the arguments is made here.
  const spawn: ClaudeLaunch = (file, args, launchOptions) => {
    const sent = armArguments(args, spec);
    once(modelArgs, modelOf(sent)); once(argsRest, restOf(sent));
    const child = launchClaude(file, sent, launchOptions);
    child.stderr.on('data', chunk => { for (const line of String(chunk).split('\n')) if (line.trim()) stderrNew.push(line.trim().slice(0, 300)); });
    const write = child.stdin.write.bind(child.stdin);
    (child.stdin as { write(text: string): boolean }).write = text => {
      let user = false;
      try { user = JSON.parse(text)?.type === 'user'; } catch { user = false; }
      if (user) options.take();
      return write(text);
    };
    let buffer = '';
    child.stdout.on('data', chunk => {
      buffer += chunk;
      for (let end = buffer.indexOf('\n'); end >= 0; end = buffer.indexOf('\n')) {
        const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
        let event: Record<string, any>;
        try { event = JSON.parse(line); } catch { continue; }
        if (event.type === 'stream_event') {
          const inner = event.event ?? {};
          if (inner.type === 'content_block_start' && /thinking/u.test(inner.content_block?.type ?? '')) { current.thinkingBlocks++; current.firstThinkingMs ??= since(); }
          if (inner.delta?.type === 'thinking_delta') current.thinkingChars += String(inner.delta.thinking ?? '').length;
          if (inner.delta?.type === 'text_delta') current.rawDeltas.push([since(), String(inner.delta.text ?? '')]);
          if (inner.type === 'message_start') once(current.replyModels, inner.message?.model);
        }
        if (event.type === 'system' && event.subtype === 'init') once(current.initModels, event.model);
        if (event.type === 'assistant') once(current.replyModels, event.message?.model);
        if (event.type === 'result' && event.modelUsage) for (const [name, value] of Object.entries(event.modelUsage as Record<string, any>))
          current.billed[name] = { contextWindow: value?.contextWindow ?? null, maxOutputTokens: value?.maxOutputTokens ?? null };
        if (event.type === 'result' && event.usage) {
          const number = (value: unknown) => typeof value === 'number' ? value : null;
          current.usage = { input: number(event.usage.input_tokens), output: number(event.usage.output_tokens),
            cacheRead: number(event.usage.cache_read_input_tokens), cacheWrite: number(event.usage.cache_creation_input_tokens) };
        }
      }
    });
    return child;
  };
  const chat = new PersistentClaudeChat({
    enabled: true, provider: () => settings.provider, chattedBefore: () => true, longChat, ...speakOnlySessionOptions(true), ...(options.system ? { systemPrompt: options.system } : {}),
    perMessage: async () => { throw new Error('the one-process-per-message path was taken: not a warm turn'); },
    timing: { dispatched: (_reply, value) => { info = value; }, firstDelta: (_reply, model) => { current.firstDeltaMs ??= since(); current.model = model ?? null; } },
    startProcess: processOptions => ClaudeChatProcess.start({ ...processOptions, spawn }),
    log: line => log(`[${character.id} ${id}] ${line}`),
    ...(options.fake ? { binary: async () => process.execPath, binaryArgs: [options.fake] } : {}),
  });

  const timedStream = async (task: Parameters<PersistentClaudeChat['stream']>[0], signal: AbortSignal, emit: Parameters<PersistentClaudeChat['stream']>[2],
    control?: Parameters<PersistentClaudeChat['stream']>[3]) => {
    dispatchedAt = performance.now();
    current.dispatchMs = Math.round(dispatchedAt - wordsAt);
    nonce = /<sh-state-([a-f0-9]+)>/u.exec(task.session?.persona ?? '')?.[1] ?? '';
    try {
      const outcome = await chat.stream(task, signal, emit, control);
      current.endMs = since();
      current.raw = outcome.output;
      return outcome;
    } catch (error) { current.endMs = since(); current.error = String((error as { detail?: string }).detail || (error as Error).message).slice(0, 300); throw error; }
  };

  // ---- the voice host, as a call has it
  const media = new MediaRuntime(undefined, { mode: () => 'share', blocked: () => 'needs-component' });
  media.update({ voiceInput: true }, 'controls');
  if (options.open && Object.values(options.open).some(Boolean)) media.update(options.open, 'controls');
  const i139 = i139ChatEdge({ on: () => false, card: () => card });
  const chatSettings = options.proposals ?? new ChatSettingProposals({ settings: () => structuredClone(DEFAULT_SETTINGS), send: () => {} });
  chatSettings.connect(async () => ({ ok: false, error: { code: 'failed', message: 'measurement only' } }) as never);
  const windowOf = (turnId: string, extra?: { content: string; createdAt: number | null }) => longChatHistory({ knobs: longChat,
    archives: [companion.cutMarkedWindow?.() ?? companion.memory], scope: companion.currentScope(), turnId, labels: i139.labels(), language: i139.cardLanguage(),
    ...(extra ? { current: extra as never } : {}) });
  const pending = new Set<string>(), words: string[] = [];
  const host = new VoiceChatHost({
    broadcast: event => {
      if (event.type === 'continuation') current.leg ??= event.state;
      if (event.type === 'fault') current.error ??= 'voice host fault';
    },
    memoryChanged() {}, windowVisible: () => true, media: () => media.state, turnOffVoiceInput() {},
    speechScope: () => companion.currentSpeechScope(), settings: () => settings, companion: () => companion, ambient: () => null,
    reserveChat: replyId => { if (pending.size) return false; pending.add(replyId); return true; }, releaseChat: replyId => { pending.delete(replyId); },
    userTurn() {}, activityChanged() {}, cancelProactive() {}, stopReading() {}, prepareSpeech() {},
    longChatHistory: turnId => windowOf(turnId),
    longChatCurrent: (turnId, text) => windowOf(turnId, { content: text, createdAt: companion.memory.turnStartedAt(companion.currentScope(), turnId) })?.at(-1)?.content ?? null,
    turnNote: () => '', // she was not cut off
    speechNote: () => speechRecognitionNote(language()),
    callStyle: () => VOICE_CALL_SPOKEN_STYLE,
    callOffers: new CallOffers({ takeMeThere: { beginTurn: () => ({ destination: null }) as never, offer: () => null }, chatSettings, interconnected: () => true, relaxed: () => null }),
    relaxedChat: () => null,
    callSpeech: { begin: () => true, complete: () => true, cancel() {},
      delta: (_reply, text) => shown(text) },
    speechBeats: { begin: (on, send) => speechBeatsFor(directory).begin(on, send), enabled: () => true,
      record: (scope, replyId, outcome) => { void speechBeatsFor(directory).archive.record(scope as never, replyId, outcome); } },
    call: { on: () => true, moved() {} },
    claude: { stream: timedStream },
    languageProfile: () => null, chatDirectory: () => directory, tempDirectory: () => directory,
    transcribe: async () => words.shift() ?? '',
  });
  const binding = host.open(77, 'controls');
  let seq = 0, wordsAt = 0;
  chat.holdWarm(turnMode === 'call'); // a call is on
  const typed = typedChat({ companion, stream: timedStream, settings, directory, knobs: longChat, labels: () => i139.labels(), cardLanguage: () => i139.cardLanguage(),
    settingProposal: text => chatSettings.beginTurn(text), media: media.state, shown, ...(options.extra ? { extra: options.extra } : {}) });
  if (turnMode === 'typed') chat.prewarm('start');

  return {
    persona,
    async turn(text: string): Promise<TurnRecord> {
      current = fresh(); info = null; nonce = ''; segments = new IncrementalReplySegments();
      wordsAt = performance.now();
      if (turnMode === 'typed') {
        try { await typed(text); } catch (error) { current.error ??= String((error as Error).message).slice(0, 300); }
      } else {
        words.push(text);
        host.pipeline.submit(77, { captureSessionId: binding.captureSessionId, captureSeq: ++seq, wav: encodeWav(new Float32Array(4096).fill(0.1)) });
        host.pipeline.finishSpeaking(77, binding.captureSessionId);
        for (let k = 0; k < 40_000 && (pending.size || (current.dispatchMs === null && !current.error)); k++) await wait(5);
      }
      await host.drain();
      await wait(100); // the result line's usage
      if (current.dispatchMs === null) current.error ??= 'the words never reached her';
      const timing = info as ClaudeTimingInfo | null;
      current.process = timing?.process ?? null; current.reuse = timing?.reuse ?? null;
      current.sessionTurn = timing?.sessionTurn ?? null; current.inputChars = timing?.inputChars ?? null;
      Object.assign(current, markersOf(current.raw, nonce));
      current.tailAsked = !!nonce;
      current.visible = current.visible.trim();
      current.chars = [...current.visible].length;
      if (current.sentenceMs === null) { current.sentenceMs = current.endMs; current.sentenceAtEnd = true; }
      current.modelArgs = [...modelArgs]; current.argsRest = [...argsRest]; current.stderr = stderrNew.splice(0);
      return current;
    },
    async dispose(): Promise<void> {
      chat.holdWarm(false);
      chat.dispose();
      host.dispose();
      await host.drain().catch(() => {});
      await companion.flush().catch(() => {});
      await wait(1500);
      await rm(directory, { recursive: true, force: true }).catch(() => {});
    },
  };
}
export type Arm = Awaited<ReturnType<typeof makeArm>>;
