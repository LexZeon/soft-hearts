/**
 * I-091 像打语音电话一样和她聊天: everything the host does for a call, behind the few calls electron/main.ts makes (its IPC
 * handlers and hooks). Electron-free; tests drive it with fakes.
 *
 * Privacy: a call opens the microphone, so it starts only from the user's own action — the window's button (the IPC below),
 * her chat card, or the user's own Claude after the dialog (the agent channel's set_setting voice_call, a sensitive setting).
 * Hanging up is always direct. Recognition stays the existing local path; no audio is kept here or anywhere.
 * Spending: paid filler clips are made only after the window showed the notice for that exact voice (CallFillerStore).
 */
import { chooseCallFiller, type CallFillerMood } from '../../../shared/behaviors/voice-call/choose';
import type { TtsConfig } from '../../../shared/foundation/tts-config';
import { VOICE_CALL_SPOKEN_STYLE, isCallFillerId, type CallFillerClips, type CallFillerId, type CallFillerPick, type CallFillerStatus, type VoiceCallEndReason, type VoiceCallOwner, type VoiceCallVia, type VoiceCallLive, type VoiceCallView } from '../../../shared/voice/voice-call';
import type { ClaudeTimingInfo, ClaudeTimingObserver } from '../../brain';
import type { GateNumbers, HeldKind, InterruptBy } from '../../../shared/behaviors/interrupt/judge';
import type { CardLanguage } from '../../../shared/foundation/character-card';
import type { HeardLine } from '../utterance-gate';
import type { SpeechSynthesizer } from '../speech-runtime';
import { VoiceCallController, type VoiceCallPorts, type VoiceCallTimers } from './controller';
import { CallFillerStore, callFillerVoiceKey, type CallFillerFs } from './fillers';
import { InterruptionLedger, type SentencePhase, type SentenceRange } from './interruption';
import { nothingCut } from '../../../shared/voice/call-cut-note';
import type { CutRecord } from '../../../shared/foundation/reply-cut';
import { CallAddOn } from './add-on';
import { teeCallTiming } from './timing';
import type { EarlyJournalRow } from './early-think';
import { callMoodMoments, type CallMoodMoment } from './mood-events';
import { VOICE_CALL_KNOBS } from '../../../shared/behaviors/voice-call/knobs';
import { callPace, pacedCallKnobs, type CallPace } from '../../../shared/behaviors/voice-call/pace';
import { isPlayerTtsProvider } from '../../../shared/voice/tts';

export type VoiceCallJournalInput =
  | { event: 'start'; via: VoiceCallVia }
  | { event: 'end'; reason: VoiceCallEndReason; seconds: number; turns: number; bargeIns: number; ducks?: { stop: number; resume: number } }
  | { event: 'claude'; process: ClaudeTimingInfo['process']; firstDeltaMs: number | null; reuse?: ClaudeTimingInfo['reuse']; early?: true }
  /** I-257: what became of one line thought about at the user's pause (numbers and a closed word). */
  | ({ event: 'early' } & EarlyJournalRow)
  /** a clip that did not interrupt her and was not a turn (a count, never words). I-204: its recognized characters and echo match. */
  | { event: 'held'; kind: HeldKind; overHer: boolean; call: boolean; chars?: number; match?: number }
  /** I-204: three or more recognized characters (not her echo) interrupted her; the numbers behind it. */
  | { event: 'interrupt'; by: InterruptBy; overHer: boolean; call: boolean; chars?: number; match?: number }
  /** I-197: a line added before her voice started joined the one before it (numbers and a flag only). */
  | { event: 'add-on'; gapMs: number; written: boolean; dropped: number };

export interface VoiceCallHostPorts {
  now(): number;
  timers?: VoiceCallTimers;
  media(): { voiceInput: boolean; voiceOwner: VoiceCallOwner | null | undefined };
  turnOnVoice: VoiceCallPorts['turnOnVoice'];
  turnOffVoice(owner: VoiceCallOwner): void;
  /** Hanging up a call that is on stops what she is saying: the one way a closing microphone does (2026-12-24). */
  stopHerVoice?(): void;
  /** This window and her companion window are on screen (electron/voice/voice-call/surface.ts: out in Unbound counts for her companion window). */
  windowShown(owner: VoiceCallOwner): boolean;
  /** Unbound v1 step 3: she is out in Unbound (the call goes on; her reply shows in her bubble there). */
  out?(): boolean;
  asleep(): boolean;
  /** Her current reading voice, or null while reading aloud is off (then she makes no sound either). */
  ttsConfig(): TtsConfig | null;
  /** Her card's voice whether or not reading aloud is on (for the clips kept from other voices); absent: ttsConfig. */
  cardVoice?(): TtsConfig | null;
  /** The reading volume is at zero: nothing is paid for that nobody hears. */
  muted?(): boolean;
  characterId(): string;
  /** Whether a character still has a card (a deleted one's clips are no longer written). */
  characterExists?(characterId: string): boolean;
  /** Her mood now and her card's baseline (read only). */
  mood(): CallFillerMood;
  keepWarm(on: boolean): void;
  /** Step 4: the user talked over her; stop the host's sentence-by-sentence reading (of `replyId`, or whatever is being read). */
  cancelReading?(replyId: string | null): void;
  /** I-204: where sentence `index` of the reply being read sits in its written text (CompletedReplySpeech.segmentRange), or null. */
  sentence?(replyId: string, index: number): SentenceRange | null;
  /** I-204: the reply's written text so far, read or not (CallStreamingSpeech.writtenText), or null when unknown. */
  writtenText?(replyId: string): string | null;
  broadcast(view: VoiceCallView): void;
  journal(input: VoiceCallJournalInput): void;
  directory(): string | null;
  synthesize: SpeechSynthesizer;
  random?(): number;
  fs?: CallFillerFs;
}

export class VoiceCallHost {
  readonly controller: VoiceCallController;
  readonly interruption = new InterruptionLedger();
  readonly fillers: CallFillerStore;
  /** I-197: from handing her a line until her voice starts, a clear line is added on (electron/voice/voice-call/add-on.ts). */
  readonly addOn: CallAddOn;
  private readonly ports: VoiceCallHostPorts;
  /** She could be heard when the user hung up (read before the microphone and her voice are closed). */
  private cutOff = false;
  /** This hang-up came while the window still said it was connecting: what she reads is from the chat and goes on. */
  private leaveHer = false;
  /** Character switches in calls so far (`talk`). */
  private moves = 0;
  private feelSource: { speaking(): boolean; moment(kind: CallMoodMoment, key: string): void } | null = null;
  /** Unbound v1 step 3: who listens for her name (set by the voice-input wiring, made after this: electron/senses/voiceprint/gate.ts). */
  private wakeSource: (() => VoiceCallOwner | null) | null = null;
  private stage: { talkedTo(): boolean; reading(): string | null } | null = null;
  /** The call whose microphone its window said is heard (`since`); null: none. */
  private heardIn: number | null = null;
  private herIn: number | null = null;
  /** I-298: the setting 「通话多久没人说话就挂断」 as milliseconds (null: 永不), read at every check of a call; set by the voice-input wiring, which holds the settings. */
  private hangUpSource: (() => number | null) | null = null;
  /** What of the call its window goes by and may change while it is on (I-257); set by the voice-input wiring. */
  private liveSource: (() => VoiceCallLive) | null = null;
  /** 2026-11-23/24: where a reply's cut record goes (the archive, beside the reply), set by the voice-input wiring. */
  private cutSink: ((replyId: string, cut: CutRecord) => void) | null = null;
  /** I-177 batch 2: this call's clips said over her with a cloud voice (the window ducked her first): stopped her / she went on. */
  private ducks = { stop: 0, resume: 0 };
  private readonly timers: VoiceCallTimers;
  constructor(private readonly given: VoiceCallHostPorts) {
    const ports = this.ports = { ...given, journal: row => { try { given.journal(row); } finally { this.felt(row); } } };
    this.timers = ports.timers ?? { set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };
    this.addOn = new CallAddOn({ now: ports.now, timers: ports.timers, inCall: owner => this.controller.on && this.controller.owner === owner,
      journal: row => { try { ports.journal({ event: 'add-on', ...row }); } catch { /* a record only */ } } });
    this.fillers = new CallFillerStore({ directory: ports.directory, synthesize: ports.synthesize, fs: ports.fs, exists: ports.characterExists });
    this.controller = new VoiceCallController({
      now: ports.now, timers: ports.timers,
      voiceInput: () => { const media = ports.media(); return { on: media.voiceInput === true, owner: media.voiceOwner ?? null }; },
      turnOnVoice: (owner, wanted) => ports.turnOnVoice(owner, wanted),
      turnOffVoice: owner => ports.turnOffVoice(owner),
      hungUp: () => { if (!this.leaveHer) ports.stopHerVoice?.(); },
      windowShown: owner => ports.windowShown(owner),
      out: () => ports.out?.() === true,
      wake: () => { try { return this.wakeSource?.() ?? null; } catch { return null; } },
      asleep: () => ports.asleep(),
      fillers: () => this.fillerStatus(),
      keepWarm: on => ports.keepWarm(on),
      live: () => { const pace = this.pace(); return { ...this.liveSource?.(), ...(pace ? { pace } : {}), ...(this.herIn !== null && this.herIn === this.controller.since ? { herTurn: true as const } : {}) }; },
      silenceHangUpMs: () => this.hangUpSource?.() ?? null,
      publish: view => { if (!view.on) { this.interruption.clear(); this.addOn.clear(); } ports.broadcast(view); },
      journal: entry => { if (entry.event === 'end') { const ducks = this.ducks; this.ducks = { stop: 0, resume: 0 }; ports.journal(ducks.stop + ducks.resume > 0 ? { ...entry, ducks } : entry); } else { this.ducks = { stop: 0, resume: 0 }; ports.journal(entry); } },
    });
  }

  get on(): boolean { return this.controller.on; }
  get connecting(): boolean { return this.controller.connecting; }
  view(): VoiceCallView { return this.controller.view(); }
  viewFor(owner: VoiceCallOwner): VoiceCallView { return this.controller.viewFor(owner); }

  /** The window's own button (or the channel / her chat card through the same handler, with their consent already given). */
  async set(owner: VoiceCallOwner, on: unknown, via: unknown = 'button'): Promise<VoiceCallView> {
    if (typeof on !== 'boolean' && on !== 'connecting') throw Error('通话开关不正确。');
    if (on !== true) {
      // As the interruption gate reads it (its `herVoice`): a reply still being written is silence, her short sound is her voice (talking over it counts as cutting her off too).
      // 'connecting': a hang-up while the call is on here but its window has not heard the microphone listen: nothing was said in it, nobody was cut off.
      this.leaveHer = on === 'connecting';
      this.cutOff = !this.leaveHer && this.controller.on && this.addOn.herVoice(() => this.feelSource?.speaking() === true);
      try { return this.controller.stop('user'); } finally { this.cutOff = this.leaveHer = false; }
    }
    return this.controller.start(owner, via === 'chat' || via === 'channel' ? via : 'button');
  }

  /** Why the microphone is being closed (controller `because`); the window's microphone failed (`end`); the computer slept and woke. */
  because<T>(reason: VoiceCallEndReason | undefined, action: () => T): T { return this.controller.because(reason, action); }
  end(reason: VoiceCallEndReason): void { this.controller.stop(reason); }
  /** This window's page is gone (a new one, a crash, closed): a call it asked for whose microphone is still on its way does not start in the next one. */
  pageGone(owner: VoiceCallOwner): void { this.controller.pageGone(owner); }
  /** I-298: her character changed, the call goes on: nothing of the reply she was cut in is told to the one who is there now. */
  moved(): void { this.controller.moved(); this.interruption.clear(); this.addOn.clear(); this.moves++; }
  /** Who the user talks to in which call, as one value: what was heard over the one who left is nothing of the one who is there now. */
  get talk(): string { return `${this.controller.view().since}/${this.moves}`; }
  /** The call's window says whether its microphone is heard (another call begins unheard); every window is told of a change. */
  hearing(on: unknown, her: unknown = false): boolean {
    const heard = on === true ? this.controller.since : null, speaking = her === true ? this.controller.since : null;
    if (heard !== this.heardIn || speaking !== this.herIn) { this.heardIn = heard; this.herIn = speaking; this.controller.refresh(); }
    return true;
  }
  /** This call's microphone is heard, as far as its window said. */
  get hears(): boolean { return this.heardIn !== null && this.heardIn === this.controller.since; }
  suspended(): void { this.controller.suspended(); }
  resumed(): void { this.controller.resumed(); }

  /** Unbound v1 step 3: she heard her name (and it was your voice) in the window listening for it: the call starts there. */
  called(owner: VoiceCallOwner): Promise<VoiceCallView> {
    return this.controller.start(owner, 'name');
  }
  /** I-298: where the call reads how long nobody may speak before it hangs up (a change reaches a call already on); absent: never. */
  hangUpAfter(source: (() => number | null) | null): void { this.hangUpSource = typeof source === 'function' ? source : null; }
  /** What the call's window is told while it is on; absent: nothing more than before. */
  liveFrom(source: () => VoiceCallLive): void { this.liveSource = source; }
  /** Her mood hears what happens in the call (./mood-events.ts); set by the voice-input wiring. `speaking`: a reply of hers is on its way to her voice or sounding; whether it can be heard yet is the add-on window's (`set`). */
  feltBy(source: { speaking(): boolean; moment(kind: CallMoodMoment, key: string): void }): void { this.feelSource = source; }
  private felt(row: VoiceCallJournalInput): void {
    for (const kind of callMoodMoments(row, this.cutOff, !!this.liveSource?.().listen)) try { this.feelSource?.moment(kind, `call${this.ports.now()}`); } catch { /* her mood stays as it is */ }
  }
  /** I-257: one line she thought about early, for the journal. */
  noteEarly(row: EarlyJournalRow): void { this.ports.journal({ event: 'early', ...row }); }
  /** Unbound v1 step 3: the window listening for her name now (with no call on), from the voice-input wiring. */
  listenForName(source: () => VoiceCallOwner | null): void { this.wakeSource = source; }
  /** With others on the full-screen stage: whether you are talking to one of them, and which reply of theirs is read aloud (../stage-reading.ts). */
  onStage(source: { talkedTo(): boolean; reading(): string | null }): void { this.stage = source; }
  /** The window listening for her name, or null (also null while a call is on). */
  wakeOwner(): VoiceCallOwner | null { return this.controller.on ? null : this.controller.view().wake ?? null; }

  /** The call's window says the user talked over her reading of `replyId` (`line`: what they said, for her next turn only). */
  bargeIn(owner: VoiceCallOwner, replyId: unknown, line = ''): boolean {
    if (!this.controller.on || this.controller.owner !== owner) return false;
    this.controller.bargeIn();
    // Step 4: she reads while she writes, so the host stops the plan too: nothing more of that reply is read (even sentences not yet written).
    try { this.ports.cancelReading?.(typeof replyId === 'string' ? replyId : null); } catch { /* the window already stopped its own playback */ }
    const marked = this.interruption.mark(replyId, line);
    if (marked) this.fileCut(replyId as string);
    return marked;
  }

  /** Where the cut record of a reply goes (replyId, its record: offsets into the reply's written text); null: nowhere. */
  onCut(sink: ((replyId: string, cut: CutRecord) => void) | null): void { this.cutSink = typeof sink === 'function' ? sink : null; }

  /** The user's voice cut `replyId` just now: one record with the cause, from where the reading window says her voice was (nothing when it had said it all). */
  private fileCut(replyId: string): void {
    let text: string | null = null;
    try { text = this.ports.writtenText?.(replyId) ?? null; } catch { text = null; }
    const point = this.interruption.point(), known = point.known && !!text;
    if (known && nothingCut({ ...point, known, text: text!, userLine: '' })) return;
    try { this.cutSink?.(replyId, { cause: 'user-spoke', known, saidEnd: known ? point.saidEnd : 0, sentenceEnd: known ? point.sentenceEnd : 0 }); } catch { /* a marker only */ }
  }

  /**
   * I-204: three or more recognized characters, not her echo, came while she was speaking
   * (electron/voice/utterance-gate.ts). In this call's window it is the barge-in (counted, the plan stopped, the reply marked at the point
   * her voice stopped, the user's line kept for her next turn). Sound alone never comes here.
   */
  heardOverHer(owner: VoiceCallOwner, by: InterruptBy, overHer = true, heard?: HeardLine): boolean {
    const call = this.controller.on && this.controller.owner === owner;
    if (call && overHer && this.cloudVoice()) this.ducks.stop++;
    try { this.ports.journal({ event: 'interrupt', by, overHer, call, ...gateNumbers(heard) }); } catch { /* a count only */ }
    return call ? this.bargeIn(owner, this.ask(stage => stage.reading()) ?? this.interruption.current, typeof heard?.text === 'string' ? heard.text : '') : false;
  }

  /** A clip was held (under three characters, her echo; noise heard as "嗯"): one journal count with its numbers, nothing else. */
  held(kind: HeldKind, overHer: boolean, owner: VoiceCallOwner | null, gate?: GateNumbers): void {
    if (overHer && this.controller.on && this.controller.owner === owner && this.cloudVoice()) this.ducks.resume++;
    try { this.ports.journal({ event: 'held', kind, overHer, call: this.controller.on && this.controller.owner === owner, ...gateNumbers(gate) }); } catch { /* a count only */ }
  }

  /** I-204: the reading window says sentence `index` of `replyId` started or ended being heard (where her voice is, for the cut and the echo check). */
  sentenceHeard(replyId: unknown, index: unknown, phase: SentencePhase): void {
    if (!this.controller.on || typeof replyId !== 'string' || replyId !== this.interruption.current || !Number.isInteger(index) || (index as number) < 0) return;
    let range: SentenceRange | null = null;
    if (phase === 'start') { try { range = this.ports.sentence?.(replyId, index as number) ?? null; } catch { range = null; } }
    this.interruption.heard(replyId, index, phase, range);
  }

  /** I-204: what the echo check compares a clip with: the stretch she is reading now (or `fallback`, her whole reading text, when unknown). */
  herText(fallback: string, back = 1): string {
    const id = this.controller.on ? this.interruption.current : null;
    let text: string | null = null;
    if (id) { try { text = this.ports.writtenText?.(id) ?? null; } catch { text = null; } }
    return text ? this.interruption.echoWindow(text, back) : fallback;
  }

  private ask<T>(read: (stage: NonNullable<VoiceCallHost['stage']>) => T): T | null { try { return this.stage ? read(this.stage) : null; } catch { return null; } }
  /** Her pick for this pause; null outside a call, with reading aloud off, or when she makes no sound this time. */
  filler(owner: VoiceCallOwner, last: unknown): CallFillerPick | null {
    const status = this.controller.on && this.controller.owner === owner ? this.fillerStatus() : null;
    if (!status?.ready || this.ask(stage => stage.talkedTo())) return null; // you are talking to someone else: this sound is not hers to make; a paid voice without its clips: no sound (the window asks for them after the notice)
    let mood: CallFillerMood = {};
    try { mood = this.ports.mood() ?? {}; } catch { mood = {}; }
    const pick = chooseCallFiller({ ...mood, last: isCallFillerId(last) ? last as CallFillerId : null, random: this.ports.random ?? Math.random },
      pacedCallKnobs(VOICE_CALL_KNOBS, callPace(mood))); // how soon, by her mood; a tense moment's breath is her reply's (`breath`), not this sound's too
    return pick && { ...pick, voiceKey: status.voiceKey };
  }

  /** Her mood now and her card's baseline (read only). */
  moodNow(): CallFillerMood { return this.ports.mood(); }
  /** Her pace in this call now, from her mood; null: as in the knobs. */
  private pace(): CallPace | null { try { return callPace(this.ports.mood()); } catch { return null; } }
  /** Before the first sentence of a reply in a call: the small breath of a tense moment (nothing at all otherwise). Its words are ready by then; never a reason to stop. */
  breath(): Promise<false> | null {
    const ms = this.controller.on ? this.pace()?.breathMs ?? 0 : 0;
    return ms > 0 ? new Promise(resolve => { this.timers.set(() => resolve(false), ms); }) : null;
  }

  async clips(owner: VoiceCallOwner): Promise<CallFillerClips | null> {
    const config = this.ports.ttsConfig();
    if (!this.controller.on || this.controller.owner !== owner || !config) return null;
    return this.fillers.clips(this.ports.characterId(), config);
  }

  /** 「她的声音」: the short sounds still kept from her earlier voices; `clear`: the user's button removes them. Only for the character on stage. */
  async keptClips(characterId: string, clear: boolean): Promise<{ voices: number; bytes: number }> {
    if (characterId !== this.ports.characterId()) throw Error('只能整理正在使用的角色的声音。');
    const config = this.ports.cardVoice?.() ?? this.ports.ttsConfig();
    if (!config) return { voices: 0, bytes: 0 };
    if (clear) { await this.fillers.clearOthers(characterId, config); this.controller.refresh(); }
    return this.fillers.kept(characterId, config);
  }

  /** After the window showed the spending notice for `voiceKey`: make the missing clips of the current voice. */
  async prepare(owner: VoiceCallOwner, voiceKey: unknown): Promise<{ generated: number; failed: number }> {
    const config = this.ports.ttsConfig();
    if (!this.controller.on || this.controller.owner !== owner || !config) return { generated: 0, failed: 0 };
    // Each clip is paid: asked again before every one, so hanging up, volume 0 or another voice or character ends it.
    const character = this.ports.characterId(), wanted = () => {
      if (!this.controller.on || this.ports.muted?.() === true || this.ports.characterId() !== character) return false;
      const now = this.ports.ttsConfig();
      return !!now && callFillerVoiceKey(now) === voiceKey;
    };
    const result = await this.fillers.generate(character, config, voiceKey, wanted);
    this.controller.refresh();
    return result;
  }

  // Hooks from the existing voice path (electron/main.ts).
  /** A voice reply's reading was authorized ('speech' event) in the call. */
  noteSpeech(replyId: string): void { if (this.controller.on) { this.interruption.noteReading(replyId); this.controller.spoke(); } }
  /** A verified speech start in the call's window. */
  heard(): void { this.controller.heard(); this.addOn.speechStart(); } // I-197: a line begun before her voice still joins
  /** A user voice turn was handed to her. */
  turn(): void { this.controller.turn(); }
  /** Voice input, visibility or her sleep may have changed. */
  check(): void { this.controller.check(); }
  /** Step 4: the spoken-style lines of this call turn's private context (empty outside a call). */
  callStyle(): string { return this.controller.on ? VOICE_CALL_SPOKEN_STYLE : ''; }
  /** The private line for the next utterance, in her chat's language (empty outside a call). I-204: where she was cut, what she said and meant to say, the user's line. */
  turnNote(language?: CardLanguage | null): string {
    return this.controller.on ? this.interruption.takeNote(id => { try { return this.ports.writtenText?.(id) ?? null; } catch { return null; } }, language) : '';
  }
  /** The settings or character changed: the windows learn the filler status of the new voice. */
  voiceChanged(): void { this.controller.refresh(); }
  /** Claude's timing during a call, as journal numbers. */
  timing(base: ClaudeTimingObserver | undefined, now?: () => number): ClaudeTimingObserver {
    return teeCallTiming(base, { on: () => this.controller.on, record: (process, firstDeltaMs, reuse, early) => this.ports.journal({ event: 'claude', process, firstDeltaMs, ...(reuse ? { reuse } : {}), ...(early ? { early } : {}) }) }, now);
  }
  dispose(): void { this.controller.dispose(); }

  /** Her call voice goes through the window's shared output (a cloud one, or her instrument voice since I-288 batch 2): the only kinds the window can duck. */
  private cloudVoice(): boolean { try { return isPlayerTtsProvider(this.ports.ttsConfig()?.provider); } catch { return false; } }

  private fillerStatus(): CallFillerStatus | null {
    const config = this.ports.ttsConfig();
    return config ? this.fillers.status(this.ports.characterId(), config) : null;
  }
}

/** I-204: the gate's numbers as journal fields (closed numbers only; absent when unknown). */
function gateNumbers(gate: GateNumbers | undefined): { chars?: number; match?: number } {
  if (!gate) return {};
  const chars = Number.isInteger(gate.chars) && gate.chars >= 0 ? Math.min(gate.chars, 100_000) : undefined;
  const match = typeof gate.match === 'number' && Number.isFinite(gate.match) ? Math.max(0, Math.min(1, Math.round(gate.match * 100) / 100)) : undefined;
  return { ...(chars === undefined ? {} : { chars }), ...(match === undefined ? {} : { match }) };
}
