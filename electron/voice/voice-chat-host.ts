import type { StageSentence } from './spoken-to-stage';
import { randomUUID } from 'node:crypto';
import type { ChatMessage } from '../../shared/foundation/chat';
import type { MemoryScope } from '../../shared/memory';
import { shiftCut, type CutRecord } from '../../shared/foundation/reply-cut';
import type { VoiceCaptureBinding, VoiceCancelReason } from '../../shared/voice/voice-segments';
import type { UserTone } from '../../shared/senses';
import { voiceUtteranceMessages, type VoiceConversationEvent, type VoiceConversationPayload } from '../../shared/voice/voice-conversation';
import { memoryProviderScope } from '../foundation/memory-provider-scope';
import type { MediaOwner } from '../../shared/foundation/runtime-state';
import { VoiceInputPipeline } from './voice-input-pipeline';
import { runVoiceLeg } from './voice-leg-run';
import { hadBegun, settleSaid } from './voice-said';
import { onlyStopsListening } from './voice-conversation-session';
import type { VoiceTextLeg, VoiceTextSettlement } from './voice-text-continuation';
import { voiceContinuationNote, voiceMergedNote } from './voice-notes';
import type { VoiceAppCapture, VoiceChatHostPorts, VoiceSegmentLook } from './voice-chat-host-ports';
import type { VoiceCallEndReason } from '../../shared/voice';
import { expectSpokenReply, handSpokenReply, leaveSpokenReply } from './speech-handover'; // 2026-11-24: a reply not handed to her voice says why
import { sendEarly, toneLineOf } from './voice-leg-task';
import { hearClip, markClip } from './voice-clip';
import type { OnWayClip } from './voice-call/add-on';
import { sentOverHer } from './utterance-gate';
import { herVoiceNow, VoiceHandover } from './voice-handover'; // I-298: a character switch in a call
import { voiceFaultEvent, type VoiceAppGroup } from './voice-chat-host-ports';
export { voiceFaultEvent };
export type { VoiceAppCapture, VoiceChatHostPorts, VoiceSegmentLook }; // the ports moved to ./voice-chat-host-ports.ts (size limit)

export { windowLead } from './voice-leg-task'; // moved with the rest of what a leg sends (size limit)
export { voiceContinuationNote, voiceMergedNote }; // R33's lines (and I-197's add-on line) live in ./voice-notes.ts

/**
 * R33 continuous voice on the Claude build: the microphone capture scope, the
 * per-sentence dispatch over the conversation-scoped Claude process, merging an
 * addition into a reply that is still being generated, and the one archive /
 * appraisal / reading per utterance. Moved out of electron/main.ts so it can be
 * tested by import. One leg's reply is ./voice-leg-run.ts; the members that are not `private` are also used there, and only there.
 *
 * Merging: Claude Code never folds a message written mid-turn into that turn
 * (2.1.316 queues it as a whole new turn; docs/claude/2026-11-02-R33-continuous-voice.md).
 * So when more of the utterance arrives while a reply is being generated, the
 * reply is stopped with Claude Code's own interrupt (ClaudeChatProcess.supersede):
 * what it already showed stays on screen, in the archive and in Claude's context,
 * nothing of it is read aloud, and only the new sentences go out as the next turn
 * on the same warm process. A reply that had already finished gets an explicit
 * continuation instead. Either way each sentence is sent once and the utterance
 * is archived and rewarded once, from its final reply.
 */
export class VoiceChatHost {
  readonly pipeline: VoiceInputPipeline;
  /** The last completed chat window (text or voice) for its scope/provider; a new utterance starts from it. */
  history: { scope: string; providerScope: string; messages: ChatMessage[] } | null = null;
  captureValue: VoiceAppCapture | undefined;
  readonly groups = new Map<string, VoiceAppGroup>();
  readonly drafts = new Map<string, { capture: VoiceAppCapture; text: string; inCall: boolean }>();
  readonly merges = new Map<string, { capture: VoiceAppCapture; supersede: () => boolean }>();
  effects: Promise<void> = Promise.resolve();
  /** Replies read while they streamed (a call): their settlement sends no whole-reply 'speech' event. */
  readonly streamed = new Set<string>();
  /** I-197: replies dropped for an add-on before her voice started (never read, kept on screen or archived). */
  readonly dropped = new Set<string>();
  /** Each leg's place in the archive (its utterance's scope and turn, and where its text starts in the one archived reply): for the cut record. */
  readonly cutPlaces = new Map<string, { scope: MemoryScope; turnId: string; base: number }>();
  /** Inside open(): a reading stop requested now lets the current sentence finish. */
  private opening = false;
  /** I-100: the closed tones of the clips recognized since the last voice turn was sent (null: neutral / unknown). */
  tones: (UserTone | null)[] = [];

  /** The clip being recognized now. */
  private hearing: Promise<unknown> | null = null;
  private finishing?: { capture: VoiceAppCapture; controller: AbortController; her: ReturnType<typeof herVoiceNow> };
  /** 2026-12-26: whom each clip sent to be recognized is for (./spoken-to-stage.ts), by its buffer. */
  private readonly saidTo = new WeakMap<ArrayBuffer, StageSentence | null>();
  /** T is held and a voice began: whom it was said to then (null: the first one). Until that T is over. */
  private voicedTo: { capture: VoiceAppCapture; stage: StageSentence | null } | null = null;
  readonly handover = new VoiceHandover({ arrive: () => this.arrive(), hear: (capture, wav, signal) => this.hear(capture, wav, signal),
    draft: (capture, text) => this.event(capture, { type: 'draft', groupId: 'left', text, left: true }), unheard: capture => this.event(capture, { type: 'unheard', failure: 'empty' }) });

  /** Every leg of an utterance is answered: archived, shown and handed to her voice. */
  readonly settled: (value: VoiceTextSettlement) => undefined;

  constructor(readonly ports: VoiceChatHostPorts) {
    this.pipeline = new VoiceInputPipeline({
      mark: said => markClip(ports, said),
      transcribe: (wav, signal, way) => {
        const capture = this.captureValue;
        if (!capture || !this.current(capture)) return Promise.reject(Error('语音输入已停止。'));
        const before = this.handover.busy, heard = before ? before.then(() => this.hear(capture, wav, signal, way)) : this.hear(capture, wav, signal, way);
        this.hearing = heard; const done = () => { if (this.hearing === heard) this.hearing = null; }; heard.then(done, done);
        return heard.then(text => { if (this.handover.of(capture)) this.handover.heard(capture, text); return text; }, // she was left meanwhile: back to the user
          error => { const left = this.handover.of(capture); if (left && !left.signal.aborted) this.event(capture, { type: 'unheard', failure: 'empty' }); throw error; });
      },
      arrived: wav => { const capture = this.captureValue; if (capture) this.saidTo.set(wav, this.voicedTo?.capture === capture ? this.voicedTo.stage : this.ports.toStage?.(capture.owner) ?? null); },
      dispatch: (leg, signal, emit) => runVoiceLeg(this, leg, signal, emit),
      merge: leg => this.merge(leg),
      addOn: leg => { const capture = this.merges.get(leg.replyId)?.capture ?? this.captureValue; return !!capture && this.current(capture) && this.ports.addOn?.heard(leg.replyId) === true; },
      progress: value => {
        const capture = this.captureValue;
        if (capture && capture.binding.epoch === value.epoch && this.current(capture)) this.event(capture,
          { type: 'continuation', groupId: value.groupId, replyId: value.replyId, state: value.state });
        return undefined;
      },
      userRow: value => {
        const capture = this.captureValue;
        if (capture && value.epoch === capture.binding.epoch && this.current(capture)) {
          if (!this.drafts.has(value.groupId) && this.drafts.size >= 4) throw Error('语音原文缓冲已满。');
          // At hang-up the call is already off when the microphone closes.
          this.drafts.set(value.groupId, { capture, text: value.canonicalUserText, inCall: ports.call?.on(capture.owner) === true }); ports.callOffers?.newWords?.();
          this.event(capture, { type: 'row', groupId: value.groupId, seq: value.seq, text: value.canonicalUserText });
        }
        return undefined;
      },
      reply: value => {
        const capture = this.captureValue;
        if (value.type === 'terminal') {
          const group = this.groups.get(value.groupId);
          if (group?.replyId === value.replyId) group.allowSpeech = value.allowSpeech;
        }
        if (capture && value.epoch === capture.binding.epoch && this.current(capture)) this.event(capture,
          value.type === 'delta' ? { type: 'delta', groupId: value.groupId, replyId: value.replyId, text: value.text }
            : { type: 'terminal', groupId: value.groupId, replyId: value.replyId,
                complete: value.completion.status === 'complete', superseded: value.completion.status === 'superseded',
                ...(this.dropped.has(value.replyId) ? { dropped: true } : {}) }); // I-197: never voiced, so it is not kept on screen
        return undefined;
      },
      settlement: this.settled = value => {
        const group = this.groups.get(value.groupId);
        if (!group || group.capture.binding.epoch !== value.epoch) return undefined;
        // How the chat shows this utterance from now on (renderer and session alike).
        const shown = voiceUtteranceMessages(value.canonicalUserText, group.answered.map(leg => leg.text));
        // The Claude session heard it sentence by sentence; regroup its record now, before the next message can
        // arrive, so that message stays on the warm process. Only a complete utterance: after a partial one the
        // chat shows sentences Claude never received, and the next message must open a fresh session instead.
        if (value.status === 'complete' && this.current(group.capture))
          try { ports.claude.regroup?.(group.answered.map(leg => leg.replyId), group.lead ? [{ role: 'user', content: group.lead + shown[0].content }, ...shown.slice(1)] : shown); } catch { /* Then it simply reopens. */ } // 2026-12-01: as her window will read it
        const say = () => ({ sender: group.capture.sender, scope: group.capture.scope, replyId: group.replyId, text: group.text });
        const left = () => { if (value.status === 'complete') leaveSpokenReply(ports, say(), this.streamed.has(group.replyId), !this.current(group.capture) ? 'switch' : group.allowSpeech ? 'error' : 'newer-line'); };
        const effect = group.turn.extend(value.canonicalUserText).then(() => group.turn.settle(value)).then(() => {
          if (!this.current(group.capture)) { left(); return; }
          this.event(group.capture, { type: 'continuation', groupId: value.groupId, replyId: group.replyId,
            state: value.status === 'complete' ? 'settled' : 'partial' });
          if (value.status === 'partial') this.event(group.capture, { type: 'draft', groupId: value.groupId, text: value.canonicalUserText });
          if (value.status === 'complete') this.history = { scope: group.capture.scope,
            providerScope: memoryProviderScope(group.capture.settings.provider), messages: [...group.base, ...shown] };
          const mood = group.turn.speechMood(), spoken = say();
          if (this.streamed.has(group.replyId)) {
            // Read as it streamed (a call): refine the voice's mood for what is not synthesized yet; no second, whole reading.
            // You spoke again or stopped her while it settled: decided, never read whole late (what has sounded keeps its records).
            if (value.status === 'complete') { if (group.allowSpeech) expectSpokenReply(ports, spoken, 'call'); else leaveSpokenReply(ports, spoken, true, 'newer-line'); }
            if (value.status === 'complete' && mood) try { ports.callSpeech?.refine?.(group.capture, group.replyId, mood); } catch { /* voice only */ }
          } else {
            handSpokenReply(ports, spoken, { status: value.status, allowSpeech: group.allowSpeech, mood, appraisalReplyId: value.appraisalReplyId }, () => {
              ports.prepareSpeech(group.capture, group.replyId, mood!);
              return () => this.event(group.capture, { type: 'speech', groupId: value.groupId, replyId: group.replyId, text: group.text });
            });
          }
        }, error => { left(); throw error; }).then(() => { this.drafts.delete(value.groupId); }).finally(() => {
          if (this.groups.get(value.groupId) === group) this.groups.delete(value.groupId);
          ports.memoryChanged();
        });
        this.track(group.capture, effect);
        return undefined;
      },
      stopTts: () => {
        // 2026-11-19 (the interruption rule that only a clear, complete sentence interrupts, for voice input too; it replaces the 11-03
        // finish-the-sentence rule): opening the microphone no longer touches her reading. A recognized clear sentence or stop command does
        // (accepted words → this stop, outside opening; fillers, fragments and her echo are held by the gate before that).
        if (this.ports.otherComing?.() === true) this.muteGroups(); else this.quiet(); // 2026-12-27: what someone else on stage has not begun to say stands
        return undefined;
      },
      cancelled: value => {
        const draft = this.drafts.get(value.groupId);
        const group = this.groups.get(value.groupId);
        const left = draft && this.handover.of(draft.capture);
        if (value.sealedWaiting && (value.reason === 'teardown' || this.ports.quitting?.()) && !group && draft && !left && !draft.capture.arriving
          && draft.capture.scope === this.ports.speechScope() && draft.capture === this.captureValue) {
          const keep = this.ports.companion().keepSealedVoice?.({ id: value.groupId, text: draft.text, after: this.effects, speaker: this.ports.speaker?.() });
          if (keep) { this.drafts.delete(value.groupId); this.track(draft.capture, keep); return undefined; }
        }
        if (group && draft && settleSaid(this, group, value.groupId, draft.text)) return undefined; // written in full and her voice had begun it: it was said
        if (group) this.track(group.capture, group.turn.finish('stopped').finally(() => {
          if (this.groups.get(value.groupId) === group) this.groups.delete(value.groupId);
        }));
        if (draft) {
          this.drafts.delete(value.groupId);
          if (!left && !this.handover.switching) {
            if (!hadBegun(this, group, value.activeReplyId)) this.event(draft.capture, { type: 'draft', groupId: value.groupId, text: draft.text,
              ...(draft.inCall && value.reason === 'voice-off' ? { callEnded: true as const } : {}) });
          } else if (!group?.text.trim() && !group?.answered.some(leg => leg.text.trim())) this.handover.heard(draft.capture, draft.text); // I-298: she had not begun to answer it
        }
        if (group) this.event(group.capture, { type: 'cancelled', groupId: value.groupId, replyId: value.activeReplyId, ...(onlyStopsListening(value.reason) ? { micClosed: true as const } : {}) });
        return undefined;
      },
      rejectedDraft: value => {
        if (this.captureValue && this.handover.switching) this.handover.heard(this.captureValue, value.text);
        else if (this.captureValue) this.event(this.captureValue, { type: 'draft', groupId: value.groupId, text: value.text });
        return undefined;
      },
      fault: value => {
        const capture = this.captureValue;
        if (capture) this.event(capture, voiceFaultEvent(capture, value.stage));
        return undefined;
      },
    });
  }

  /**
   * The user's voice cut reading `replyId` (electron/voice/voice-call/host.ts onCut; `cut`'s offsets are into that leg's text): filed beside the
   * archived reply (one record, offsets moved to the utterance's whole reply). Metadata only: the reply was and is archived once, whole.
   */
  fileCut(replyId: string, cut: CutRecord): void {
    const place = this.cutPlaces.get(replyId);
    if (!place) return;
    try { this.ports.cut?.(place.scope, place.turnId, shiftCut(cut, place.base)); } catch { /* a marker only */ }
  }

  /** Her reading stops, and nothing of a reply still being written is read later (not while a capture is only being opened: then her sentence goes on). */
  quiet(): void {
    this.muteGroups();
    if (!this.opening) this.ports.stopReading();
  }

  private muteGroups(): void { for (const group of this.groups.values()) group.allowSpeech = false; }

  /** I-250: whoever speaks over her is not the user: she goes on at once. */
  notYours(owner: MediaOwner): void { const open = this.captureValue; if (open?.owner === owner) this.event(open, { type: 'held', other: true }); }

  get capture(): VoiceAppCapture | undefined { return this.captureValue; }
  /** An utterance's archive or settlement work is still open. */
  get busy(): boolean { return this.groups.size > 0; }

  current(capture: VoiceAppCapture): boolean {
    try {
      const media = this.ports.media(), settings = this.ports.settings();
      return this.captureValue === capture && this.ports.windowVisible(capture.sender)
        && media.voiceInput && media.voiceOwner === capture.owner
        && (!!capture.arriving || this.ports.speechScope() === capture.scope && JSON.stringify(settings.provider) === JSON.stringify(capture.settings.provider)
        && JSON.stringify(settings.voiceInput) === JSON.stringify(capture.settings.voiceInput));
    } catch { return false; }
  }

  /** I-257: the capture a new line of `owner` would belong to, when she could be handed one this very moment; null while anything of a turn or her voice is open. */
  idle(owner: MediaOwner): VoiceAppCapture | null {
    const capture = this.captureValue;
    return capture?.owner === owner && !capture.arriving && !this.handover.switching && !this.hearing && !this.groups.size && !herVoiceNow(this.ports.gate).voice && this.current(capture) ? capture : null;
  }
  /** I-257: hands her words the user may still go on with (nothing of a turn begins). */
  think(id: string, words: { text: string; tone: UserTone | null }): ReturnType<typeof sendEarly> {
    return this.captureValue ? sendEarly(this.ports, this.captureValue, this.history, id, words.text, toneLineOf([words.tone])) : null;
  }

  /** Opens a fresh capture scope for this window (the caller checked consent and that no chat reply is running). */
  open(sender: number, owner: MediaOwner): VoiceCaptureBinding {
    // Opening the microphone leaves her reading alone; only a clear sentence or stop command stops it.
    let binding: VoiceCaptureBinding;
    this.opening = true;
    try {
      this.revoke('scope-change', true);
      this.effects = this.effects.catch(() => {}); // Preserve actual prior release before a new dispatch.
      binding = this.pipeline.open(sender, randomUUID());
    } finally { this.opening = false; }
    const arriving = this.handover.switching && this.ports.call?.on(owner) === true;
    const capture: VoiceAppCapture = { sender, owner, binding, scope: arriving ? '' : this.ports.speechScope(), settings: structuredClone(this.ports.settings()), ...(arriving ? { arriving: [], moved: true } : {}) };
    this.captureValue = capture; this.tones = [];
    if (!this.current(capture)) { this.revoke('hide'); throw Error('语音窗口当前不可用。'); }
    return { ...binding };
  }

  /**
   * I-298: her character is about to change (electron/wiring/cards-sync-wiring.ts). In a call the microphone the user opened for this call
   * goes on: the old capture ends here and a new one waits for her. Nothing else of voice input is kept by this (its caller revokes it
   * outside a call). The returned call says the switch has settled; `false`: it failed, so what was said for her goes to nobody.
   */
  changing(): (ok?: boolean) => void {
    const settled = this.handover.hold();
    this.handOver(false);
    return ok => { if (ok === false) this.handOver(true); settled(); };
  }

  private handOver(failed: boolean): void {
    this.ports.early?.clear();
    const old = this.captureValue, call = this.ports.call;
    if (!old || !call?.on(old.owner) || !!old.arriving !== failed) return; // one switch hands over once
    this.handover.leave(old, herVoiceNow(this.ports.gate), this.hearing, this.pipeline.waiting());
    try {
      this.pipeline.cancel(old.sender, old.binding.captureSessionId, 'scope-change'); // her unfinished reply stops here
      this.ports.senses?.end(old.binding.captureSessionId);
      call.moved();
      this.effects = this.effects.catch(() => {});
      this.opening = true;
      const binding = this.pipeline.open(old.sender, randomUUID());
      this.captureValue = { sender: old.sender, owner: old.owner, binding, scope: '', settings: old.settings, arriving: [], moved: true }; this.tones = [];
      this.event(old, { type: 'revoked', next: { ...binding } });
    } catch { this.revoke('scope-change', false, 'character'); } // no capture could be opened: the call says so
    finally { this.opening = false; }
  }

  /**
   * The user typed a line, or stopped the reply to one. What she reads stops, and so does a spoken turn that is not finished (its words go back to the
   * box, as before); voice input itself is the user's switch and stays on: a capture of its own begins at once, the window's microphone goes on
   * (docs/claude/2026-12-27-voice-walk.md, 2; until then the switch went off with it, and T did nothing any more). A call ends, as always.
   */
  typed(ends: VoiceCallEndReason): void {
    const old = this.captureValue;
    if (!old || old.arriving || this.ports.call?.on(old.owner) || !this.current(old)) { this.revoke('stop-generation', false, ends); return; }
    this.ports.early?.clear();
    if (ends === 'message' && this.hearing && this.pipeline.finalInFlight()) {
      const kept = this.finishing = { capture: old, controller: new AbortController(), her: herVoiceNow(this.ports.gate) };
      const clear = () => { if (this.finishing === kept) this.finishing = undefined; };
      void this.hearing.then(text => {
        const now = this.captureValue;
        if (this.finishing === kept && !kept.controller.signal.aborted && now && now !== old && this.current(now)
          && now.scope === old.scope && now.owner === old.owner && now.sender === old.sender && !this.ports.call?.on(now.owner)
          && typeof text === 'string' && text.trim() && text.length <= 4000 && !text.includes('\0'))
          this.event(now, { type: 'draft', groupId: randomUUID(), text });
      }).then(clear, clear);
    }
    try {
      this.pipeline.cancel(old.sender, old.binding.captureSessionId, 'stop-generation');
      this.ports.senses?.end(old.binding.captureSessionId);
      this.effects = this.effects.catch(() => {});
      this.opening = true;
      const binding = this.pipeline.open(old.sender, randomUUID());
      this.captureValue = { sender: old.sender, owner: old.owner, binding, scope: this.ports.speechScope(), settings: structuredClone(this.ports.settings()) }; this.tones = [];
      this.event(old, { type: 'revoked', next: { ...binding }, afresh: true });
    } catch { this.revoke('stop-generation', false, ends); } // no capture could be opened: the switch says so
    finally { this.opening = false; }
  }

  /** The switch has settled: the waiting capture is hers, and the windows show what was said to her meanwhile. */
  private arrive(): void {
    const capture = this.captureValue, waiting = capture?.arriving;
    if (!capture || !waiting) return;
    try { capture.scope = this.ports.speechScope(); capture.settings = structuredClone(this.ports.settings()); delete capture.arriving; if (!this.current(capture)) throw Error('hidden'); }
    catch { this.revoke('scope-change', false, 'character'); return; }
    for (const event of waiting) this.event(capture, event);
  }

  /**
   * What the window says of T that is about whom the user talks to. `voiced`: it heard a voice begin, and what is said until T comes up is for the one
   * it is said to now. T down, or up with everything said here: that is over (null: the signal is for the caller too).
   */
  voiced(sender: number, captureSessionId: string, signal: unknown): boolean | null {
    const capture = this.captureValue;
    if (signal === 'speech-start' || signal === 'endpoint') {
      if (capture && capture.sender === sender && capture.binding.captureSessionId === captureSessionId && this.current(capture)) {
        this.voicedTo = signal === 'speech-start' && this.ports.call?.on(capture.owner)
          ? { capture, stage: this.ports.toStage?.(capture.owner) ?? null } : null;
      }
      return null; // the pipeline still handles both edges, including barge-in
    }
    if (!signal || typeof signal !== 'object' || !('voiced' in signal)) return null;
    if (!capture || capture.sender !== sender || capture.binding.captureSessionId !== captureSessionId || !this.current(capture)) return false;
    this.voicedTo = { capture, stage: this.ports.toStage?.(capture.owner) ?? null };
    return true;
  }
  /** I-298: in a call, the user sends the words a switch gave back: a line said now to the one who is there. False: this call did not take it. */
  say(sender: number, captureSessionId: string, text: string): boolean {
    const capture = this.captureValue;
    if (!capture || capture.sender !== sender || capture.binding.captureSessionId !== captureSessionId || !this.current(capture) || !this.ports.call?.on(capture.owner)
      || typeof text !== 'string' || !text.trim() || text.length > 4000) return false;
    sentOverHer(this.ports.gate, capture.owner, text);
    return this.pipeline.say(sender, captureSessionId, text);
  }

  revoke(reason: VoiceCancelReason, preserveConsent = false, ends?: VoiceCallEndReason): void {
    this.ports.early?.clear();
    this.finishing?.controller.abort(); this.finishing = undefined;
    if (!preserveConsent) this.handover.forget(); // hung up or closed: nothing said before a switch is listened to any more
    const capture = this.captureValue;
    if (!capture) return;
    try { this.pipeline.cancel(capture.sender, capture.binding.captureSessionId, reason); }
    finally {
      if (this.captureValue === capture) this.captureValue = undefined;
      this.ports.senses?.end(capture.binding.captureSessionId); // I-161: its look and carried facts go with it
      try { this.event(capture, { type: 'revoked' }); }
      finally {
        const media = this.ports.media();
        if (!preserveConsent && media.voiceInput && media.voiceOwner === capture.owner) this.ports.turnOffVoiceInput(capture.owner, ends);
      }
    }
  }

  /** Resolves when accepted archive / settlement effects have finished (teardown, tests). */
  drain(): Promise<void> { return this.effects.then(() => {}, () => {}); }

  dispose(): void {
    try { this.revoke('teardown'); }
    finally { this.pipeline.dispose(); }
  }

  private hear(capture: VoiceAppCapture, wav: ArrayBuffer, signal: AbortSignal, way: OnWayClip | null = null): Promise<string> {
    return hearClip({ ports: this.ports, stage: this.saidTo.get(wav), current: () => this.current(capture), left: () => {
        const held = this.finishing;
        return held?.capture === capture ? { signal: held.controller.signal, her: held.her } : this.handover.of(capture);
      }, event: event => this.event(capture, event),
      tone: tone => { this.tones.push(tone); if (this.tones.length > 16) this.tones.shift(); } }, capture, wav, signal, way);
  }

  event(capture: VoiceAppCapture, event: VoiceConversationPayload): void {
    if (capture.arriving && this.captureValue === capture && (event.type === 'row' || event.type === 'continuation')) { capture.arriving.push(event); return; } // the windows still show the one before
    this.ports.broadcast({ ...event, epoch: capture.binding.epoch, owner: capture.owner } as VoiceConversationEvent);
  }

  private track(capture: VoiceAppCapture, effect: Promise<void>): void {
    this.effects = Promise.all([this.effects, effect]).then(() => {});
    void this.effects.catch(() => {
      const now = this.current(capture);
      try { // four kept drafts refuse more
        for (const [groupId, d] of this.drafts) if (d.capture === capture && this.drafts.delete(groupId) && now) this.event(capture, { type: 'draft', groupId, text: d.text });
        if (now) this.event(capture, { type: 'fault' });
      } finally { if (now) this.revoke('stop-generation', false, 'reply'); }
    }).catch(() => {}); // A closed renderer cannot turn cleanup notification into an unhandled rejection.
  }

  /** The session asks to merge more sentences into this leg's reply: stop it early (one request per leg). */
  private merge(leg: VoiceTextLeg): boolean {
    const entry = this.merges.get(leg.replyId);
    // I-197: her voice has not started for this leg: it is dropped when its stream ends (a written, silent reply is released now).
    if (this.ports.addOn?.request(leg.replyId)) { try { entry?.supersede(); } catch { /* it finished: dropped all the same */ } return true; }
    if (!entry || !this.current(entry.capture)) return false;
    try { return entry.supersede(); } catch { return false; }
  }
}
