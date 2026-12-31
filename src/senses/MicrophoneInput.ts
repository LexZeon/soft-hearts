import { MIC_DEFAULT_CHANGED, type AudioCaptureAck, type AudioCaptureDescriptor, type MicLostWhy } from '../../shared/senses/audio-capture';
import type { AudioDanceSample } from '../../shared/senses/audio-dance';
import { audioEnergy } from './audio-energy';
import { MIC_AGAIN_WAITS_MS, MIC_SILENT_MS, MIC_STEADY_MS, micDevice, presenceOfMic, changedDefault, type MicDevice } from './mic-again';
import { askMicrophone, untilOff } from './mic-ask';
import { readCovered, twoNames, type Reading } from './mic-cover';
import { listeningContext } from './listening-context';
import { SpeakerWait } from './speaker-wait';
import { tellClosed } from './tell-closed';
import { askSpeaker } from '../voice';
import { uiText } from '../foundation/ui-language';

/**
 * What the user reads when the microphone could not start. A computer without one, or one another program holds, is said in words
 * (src/settings/notice-policy.ts shows these two as they are; the browser's own "Requested device not found" reads there as "did not finish").
 */
const startFailed = (error: unknown): string => {
  if (!(error instanceof Error)) return uiText('麦克风无法启动，请重新开启。');
  if (error.name === 'NotFoundError') return uiText('没有找到麦克风。接上麦克风后再打开一次。');
  if (error.name === 'NotReadableError') return uiText('麦克风打不开，可能正被别的程序占用。关掉那个程序后再打开一次。');
  return error.message;
};

/** The kind of a start failure, for the host: the call's last line says which, not "disconnected". */
const lostWhy = (error: unknown): MicLostWhy | undefined => {
  const name = error instanceof Error ? error.name : '';
  return name === 'NotFoundError' ? 'missing' : name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotReadableError' ? 'busy' : undefined;
};

interface Options {
  owner: 'controls' | 'pet';
  acknowledge(value: AudioCaptureAck): Promise<boolean>;
  onPcm(samples: Float32Array, rate: number, endedAt: number): void;
  onError(message: string): void;
  /** A safe reason the voice-input switch can keep after the failed start turns it off. */
  onVoiceStartFailed?(line: string): void;
  onReady?(value: boolean): void;
  onSample?(value: AudioDanceSample | null): void;
  /** Until when her sound was last on (performance.now() time; Infinity while it is): nothing a stand-in without echo cancellation heard before that is taken (./mic-cover.ts). */
  herSoundUntil?(): number;
  /** The clock of her voice on the system's speaker (null: none runs there), and how that speaker is asked whether it is awake: ./speaker-wait.ts. */
  speakerClock?(): number | null;
  askSpeaker?: typeof askSpeaker;
  /**
   * I-177: the call's microphone choice (the user's own priority list; deviceId null = the system default, exactly as before). Asked before
   * the microphone opens and, when the names were still blank, once more after the first grant. It picks WHICH microphone; no new permission.
   */
  micChoice?(): Promise<{ deviceId: string | null; labelsKnown: boolean }>;
}
interface Owned {
  descriptor: AudioCaptureDescriptor; stream: MediaStream;
  /** The audio graph, only once something needs one (the dance analyser, or no frame reader): see graph(). */
  context: AudioContext | null; source: MediaStreamAudioSourceNode | null; building?: Promise<void> | null;
  processor: ScriptProcessorNode | null; mute: GainNode | null;
  /** Stops the reader that keeps the sound of a busy window (src/senses/mic-reader.ts, ./mic-cover.ts); null with the ScriptProcessor. */
  reader?: Reading | null;
  /** A stand-in opened and not yet read (./mic-cover.ts). */
  standIn?: MediaStream | null;
  analyser: AnalyserNode | null; frame: number;
  /** The reader failed on this stream: the ScriptProcessor reads it. */
  unreadable?: boolean;
  /** The purposes on now, and since when the last of them was turned on: kept sound from before that is dropped. */
  uses?: { chat: boolean; ambient: boolean; since: number };
  unwatch(): void;
  /** I-190: the device this stream was asked for (null: the system default), so a new choice knows whether it changes anything. */
  asked?: string | null;
  /** The device this stream is of, its tries to get it back, and since when the stream itself brings sound (./mic-again.ts). */
  device: MicDevice | null; tries: number; openedAt: number; heardAt?: number;
  /** This stream ended by itself; it is being asked for again. */
  over?: MediaStream; regaining?: boolean;
  /** The user chose the microphone that stands in here: it can be opened with echo cancellation once the stand-in is done (reselect). */
  chosenLater?: boolean;
  /** Nothing is heard yet, or not any more: not ready, whatever is open. */
  deaf?: boolean;
  /** Not heard even once, and the host knows it: it times the wait (electron/senses/opening-wait.ts) and ends it. */
  silent?: boolean;
}

const stop = (stream: MediaStream | null | undefined): void => { stream?.getTracks().forEach(track => track.stop()); };
/** Still wanted: the capture as it is asked for at this moment. Turned off, replaced, the window gone: null. */
type Wanted = () => AudioCaptureDescriptor | null;
/** It takes a microphone's sound with her voice in it: the processing of the stand-in beside it (./mic-cover.ts). */
const uncancelled = (stream: MediaStream): boolean => stream.getAudioTracks?.()[0]?.getSettings?.().echoCancellation === false;
/** The browser ended it: no reader can be made of it any more, and no sound comes. */
const isOver = (stream: MediaStream): boolean => stream.getTracks()[0]?.readyState === 'ended';

/** Exactly one host-selected microphone. Chat and ambient consume this same PCM;
 * no caller can choose a device or disable chat's echo/noise processing. The one exception is this file's own: until the echo-cancelling
 * stream delivers sound (the speaker is not open yet, so there is nothing to cancel), a second one without it hears (./mic-cover.ts).
 */
export class MicrophoneInput {
  private desired: AudioCaptureDescriptor | null = null;
  private owned: Owned | null = null;
  private pending: { descriptor: AudioCaptureDescriptor } | null = null;
  private releasing: Promise<void> = Promise.resolve();
  private work: Promise<void> | null = null;
  private disposed = false;
  private changes = 0;
  /** I-190: the device the last open asked for and got (null: the system default); a swap under way. */
  private opened: string | null = null;
  /** What opens under way have open already (a start and a change of microphone can both be): off closes it at once, without waiting for the answer they wait for. */
  private standBy = new Set<MediaStream>();
  private swapping = false;
  /** What is waited for right now ends with it: the capture it is for was turned off (or lost). An answer that never comes keeps nothing waiting (./mic-ask.ts). */
  private going = new AbortController();
  /** Another choice (or device change) came while the microphone was opening or swapping: looked at again after it. */
  private stale = false;
  /** How to undo the menu pick that is still waiting for its microphone; dropped when there turns out to be no capture for it. */
  private switchFailed?: () => void;
  /** From asking for a microphone until it is heard (or not wanted): is it the speaker that keeps it waiting? */
  private readonly speaker = new SpeakerWait({ ask: () => (this.options.askSpeaker ?? askSpeaker)(), goes: () => this.options.speakerClock?.() ?? null,
    tell: asleep => { const { desired } = this; if (desired && !this.disposed) void this.options.acknowledge(this.ack(desired, asleep ? 'speaker-asleep' : 'speaker-awake')).catch(() => { /* the host's shorter wait stands */ }); } });
  constructor(private readonly options: Options) {}

  apply(descriptor: AudioCaptureDescriptor | null): Promise<void> {
    const next = !this.disposed && descriptor?.source === 'microphone' && descriptor.owner === this.options.owner ? structuredClone(descriptor) : null;
    const last = this.desired;
    this.desired = next; this.changes++;
    // Taken back before anything was opened for it (still busy with the one before): the host holds it until this window says so.
    if (last && last.id !== next?.id && last.id !== this.pending?.descriptor.id && last.id !== this.owned?.descriptor.id)
      this.releasing = this.releasing.then(() => this.closed(last, 'released'));
    if (this.pending && next?.id !== this.pending.descriptor.id) this.leave();
    if (this.pending && next?.id === this.pending.descriptor.id) this.pending.descriptor = next;
    if (this.owned && next?.id === this.owned.descriptor.id) { this.owned.descriptor = next; this.syncAgain(this.owned); }
    else if (this.owned) this.retireOwned('released');
    if (!this.work) {
      const started = this.changes;
      this.work = this.drive().finally(() => {
        this.work = null;
        if (this.changes !== started && this.desired && !this.owned && !this.disposed) void this.apply(this.desired).catch(error => this.options.onError(error instanceof Error ? error.message : '麦克风释放未完成。'));
        this.lookAgain();
      });
    }
    return this.work;
  }
  dispose(): Promise<void> { this.disposed = true; return this.apply(null); }

  private async drive(): Promise<void> {
    for (;;) {
      await this.releasing;
      if (!this.desired || this.disposed) return;
      if (this.owned?.descriptor.id === this.desired.id) return;
      const pending = this.pending = { descriptor: this.desired };
      const wanted: Wanted = () => !this.disposed && this.desired?.id === pending.descriptor.id ? this.desired : null;
      const { signal: off } = this.going;
      let stream: MediaStream | null = null, standIn: MediaStream | null = null;
      this.speaker.begin();
      try {
        const first = await untilOff(off, this.choose());
        ({ stream, standIn } = await this.open(first, wanted, off));
        if (!first.labelsKnown) { // the names are blank until the first grant: look again with the stream open
          const held = stream; this.standBy.add(held); // the second look, and the second open, can wait behind the speaker
          const again = await untilOff(off, this.choose());
          if (again.labelsKnown && again.deviceId) {
            stop(standIn); standIn = null; // the same microphone may be asked for again
            const next = await this.open(again, wanted, off).catch(() => null); if (next) { stop(stream); ({ stream, standIn } = next); }
          }
          this.standBy.delete(held);
        }
        if (!wanted()) {
          stop(stream); stop(standIn); stream = standIn = null;
          await this.closed(pending.descriptor, 'released');
          continue;
        }
        const descriptor = this.desired!;
        const owned: Owned = { descriptor, stream, context: null, source: null, processor: null, mute: null, analyser: null, frame: 0, unwatch: () => {}, asked: this.opened, standIn, device: micDevice(stream), tries: 0, openedAt: performance.now() };
        owned.unwatch = this.watch(owned);
        this.owned = owned; if (standIn) this.standBy.delete(standIn); standIn = null;
        // The frame reader needs no audio graph, so she hears as soon as the microphone is open, whatever the sound service is doing
        // (2026-12-22). Only a window without one waits for the graph before it says it is ready.
        this.syncConsumers(owned);
        if (owned.reader || isOver(owned.stream)) owned.deaf = !owned.reader?.covered; // open is not heard: without a stand-in the first sound can be 13 s and more away
        else owned.heardAt = performance.now();
        if ((descriptor.chat || descriptor.ambient) && !owned.reader) await untilOff(off, Promise.resolve(owned.building));
        if (this.owned !== owned || this.disposed || this.desired?.id !== descriptor.id) {
          if (this.owned === owned) this.retireOwned('released');
          continue;
        }
        // A metadata-only revision change keeps the same physical stream.
        owned.descriptor = this.desired;
        owned.silent = !!owned.deaf;
        const accepted = await this.options.acknowledge({ ...this.ack(owned.descriptor, 'ready'), ...(owned.silent ? { silent: true as const } : {}) });
        // Lost or turned off while the host answered: retiring it already said so. It is not ready, and a newer request is not this answer's.
        if (this.owned !== owned) continue;
        if (!accepted) {
          this.desired = null; this.retireOwned('released');
          continue;
        }
        if (!owned.deaf) this.speaker.end(true);
        this.options.onReady?.(!owned.deaf);
        return;
      } catch (error) {
        const current = !!wanted(); // turned off meanwhile: whatever failed is nobody's trouble any more
        if (current) this.desired = null;
        if (this.owned?.descriptor.id === pending.descriptor.id) this.retireOwned('lost', lostWhy(error));
        else {
          stop(stream); stop(standIn);
          await this.closed(pending.descriptor, current ? 'lost' : 'released', current ? lostWhy(error) : undefined);
        }
        if (current && !this.disposed) {
          const line = startFailed(error), why = lostWhy(error);
          if (pending.descriptor.chat && (why === 'missing' || why === 'busy')) this.options.onVoiceStartFailed?.(line);
          this.options.onError(line);
        }
      } finally { if (this.pending === pending) this.pending = null; if (!this.owned) this.speaker.end(); }
    }
  }
  private async choose(): Promise<{ deviceId: string | null; labelsKnown: boolean }> {
    if (!this.options.micChoice) return { deviceId: null, labelsKnown: true };
    try { return await this.options.micChoice(); } catch { return { deviceId: null, labelsKnown: true }; }
  }
  /** Nobody waits any more for what was on its way, and what it had open already is closed. */
  private leave(): void { this.speaker.end(); this.closeStandBy(); const { going } = this; this.going = new AbortController(); going.abort(); }
  private closeStandBy(): void { this.standBy.forEach(stop); this.standBy.clear(); }
  /**
   * One microphone; a chosen device that is gone falls back to the system default. For a listening capture, the stand-in without echo cancellation is
   * opened just before, under the device's other name (./mic-cover.ts). Every request goes through ./mic-ask.ts, which looks first whether it is still wanted.
   */
  private async open(choice: { deviceId: string | null; labelsKnown: boolean }, wanted: Wanted, off: AbortSignal): Promise<{ stream: MediaStream; standIn: MediaStream | null }> {
    const chosen = choice.deviceId && choice.labelsKnown ? choice.deviceId : null;
    if (chosen) { try { return await this.openOne(chosen, wanted, true, off); } catch { /* unplugged since: the default */ } }
    return this.openOne(null, wanted, !chosen, off);
  }
  /** This device (null: the system default) and no other. `cover`: with a stand-in, when something listens. */
  private async openOne(deviceId: string | null, wanted: Wanted, cover: boolean, off: AbortSignal): Promise<{ stream: MediaStream; standIn: MediaStream | null }> {
    const listens = () => { const now = wanted(); return !!now && (now.chat || !!now.ambient); };
    let standIn: MediaStream | null = null;
    if (cover && listens()) {
      const names = await untilOff(off, Promise.resolve(navigator.mediaDevices.enumerateDevices?.().then(list => twoNames(list, deviceId), () => null)));
      if (names) standIn = await askMicrophone(listens, names.stand, false, off).catch(() => null);
      // Asked by a name that already carries cancellation (a stream still open), it would be as deaf as the other: no use.
      if (standIn && !uncancelled(standIn)) { stop(standIn); standIn = null; }
      if (standIn) this.standBy.add(standIn);
    }
    try {
      let stream = await askMicrophone(() => !!wanted(), deviceId, true, off);
      // It took the stand-in's processing after all: the stand-in goes, and it is asked for again.
      if (standIn && uncancelled(stream)) { stop(standIn); stop(stream); stream = await askMicrophone(() => !!wanted(), deviceId, true, off); }
      this.opened = deviceId;
      return { stream, standIn };
    } catch (error) { stop(standIn); throw error; }
  }
  /** The stream's tracks ending by themselves: see regain(). One that ended before anybody watched says so no more, so it is looked at. */
  private watch(owned: Owned): () => void {
    const stream = owned.stream, tracks = stream.getTracks();
    const over = () => { if (this.owned !== owned || owned.stream !== stream || owned.over === stream) return; owned.over = stream; void this.regain(owned); };
    for (const track of tracks) track.addEventListener('ended', over);
    if (tracks.some(track => track.readyState === 'ended')) queueMicrotask(over);
    return () => tracks.forEach(track => track.removeEventListener('ended', over));
  }
  /** Still this capture, and not turned off. */
  private stillWanted(owned: Owned): boolean { return this.owned === owned && !this.disposed && this.desired?.id === owned.descriptor.id; }
  private wantedBy(owned: Owned): Wanted { return () => this.stillWanted(owned) ? this.desired : null; }
  /**
   * The stream ended and nobody turned it off. Unplugged or revoked: every use stops, as before. Otherwise the browser gave it up (./mic-again.ts):
   * the same device is asked for again, quietly, a few times; a stand-in still heard is heard on until the new stream has sound. The consent and
   * the host's capture are the same all along, so whoever turns it off meanwhile turns this off: what still arrives is closed unheard.
   */
  private async regain(owned: Owned): Promise<void> {
    if (owned.regaining) return;
    const gone = (moved = false) => {
      this.desired = null; this.retireOwned('lost', moved ? 'changed' : undefined);
      this.options.onError(moved ? uiText(MIC_DEFAULT_CHANGED) : '麦克风已断开，相关音频功能已停止，请明确重新开启。');
    };
    if (!owned.device) return gone(); // which one it was is not known
    owned.regaining = true;
    try {
      if (performance.now() - (owned.heardAt ?? Infinity) >= MIC_STEADY_MS || owned.silent && performance.now() - owned.openedAt >= MIC_SILENT_MS) owned.tries = 0;
      owned.heardAt = undefined;
      while (owned.tries < MIC_AGAIN_WAITS_MS.length) {
        if (!owned.reader?.covered) this.unheard(owned);
        const wait = MIC_AGAIN_WAITS_MS[owned.tries];
        if (wait) await new Promise(resolve => setTimeout(resolve, wait));
        const there = await presenceOfMic(owned.device);
        if (!this.stillWanted(owned) || owned.stream !== owned.over) return;
        if (there !== 'same') return gone(there === 'changed');
        if (this.swapping) return; // another microphone is being opened in its place; reselect comes back here if that fails
        owned.tries++;
        if (await this.again(owned, owned.device, gone)) return;
      }
      if (this.stillWanted(owned)) gone();
    } finally {
      owned.regaining = false;
      if (this.stillWanted(owned) && owned.over === owned.stream && !this.swapping) void this.regain(owned); // the new one had ended before it was put in
    }
  }
  /** Sound came: the microphone is ready again if it was not, and (not the stand-in's sound) the stream itself works. */
  private heard(owned: Owned): void {
    if (this.owned !== owned || owned.over === owned.stream && !owned.reader?.covered) return; // the last of a stream that is over, read late
    if (!owned.reader?.covered) {
      owned.heardAt ??= performance.now();
      if (owned.chosenLater) { owned.chosenLater = false; void this.reselect().catch(() => false); }
    }
    this.sounded(owned);
    if (owned.deaf) { owned.deaf = false; this.speaker.end(true); this.options.onReady?.(true); }
  }
  /** Its first sound (or nobody listens for one any more): the host stops timing it. */
  private sounded(owned: Owned): void {
    if (!owned.silent) return;
    owned.silent = false;
    void this.options.acknowledge(this.ack(owned.descriptor, 'ready')).catch(() => { /* the host's wait ends it */ });
  }
  /** Nothing is heard at the moment: it says so. */
  private unheard(owned: Owned): void { if (!owned.deaf) { owned.deaf = true; this.options.onReady?.(false); } }
  /** One try: true when there is nothing more to do (it is back, or it is not wanted any more). */
  private async again(owned: Owned, prior: MicDevice, fail: (changed: boolean) => void): Promise<boolean> {
    this.swapping = true;
    try {
      const covered = !!owned.reader?.covered, { signal: off } = this.going;
      let stream: MediaStream, standIn: MediaStream | null;
      try { ({ stream, standIn } = await this.openOne(owned.asked ?? null, this.wantedBy(owned), !covered, off)); } catch { return !this.stillWanted(owned); }
      if (standIn) this.standBy.delete(standIn);
      if (!this.stillWanted(owned)) { stop(stream); stop(standIn); return true; }
      // The default may have moved while the request was waiting. Never feed an unverified replacement to a reader.
      const next = micDevice(stream);
      const originalName = owned.stream.getAudioTracks()[0]?.label;
      if (!next || next.deviceId !== prior.deviceId || next.groupId !== prior.groupId
        || (originalName && stream.getAudioTracks()[0]?.label !== originalName)
        || (standIn && micDevice(standIn)?.groupId !== prior.groupId)) {
        const gone = () => fail(changedDefault(prior, next));
        stop(stream); stop(standIn); gone(); return true;
      }
      // It took the processing of the stand-in it was asked for beside: that one goes, and it is asked for once more.
      if (covered && uncancelled(stream)) { stop(stream); owned.reader?.uncover(); return false; }
      this.putIn(owned, stream, standIn);
      return true;
    } finally { this.swapping = false; this.lookAgain(); }
  }
  /** Another stream takes the place of the one that is open, for the same consumers. */
  private putIn(owned: Owned, stream: MediaStream, standIn: MediaStream | null): void {
    const old = owned.stream, oldSource = owned.source, source = owned.context?.createMediaStreamSource(stream) ?? null;
    owned.unwatch();
    for (const node of [owned.processor, owned.analyser]) if (node && source) { try { oldSource?.disconnect(node); } catch { /* already apart */ } source.connect(node); }
    oldSource?.disconnect();
    owned.stream = stream; owned.source = source; owned.asked = this.opened; owned.device = micDevice(stream); owned.openedAt = performance.now(); owned.heardAt = undefined;
    if (owned.reader?.covered) owned.reader.renew(stream.getAudioTracks()[0]); // the stand-in goes on until this one is heard
    else {
      owned.reader?.(); owned.reader = null; stop(owned.standIn); owned.standIn = standIn;
      this.syncConsumers(owned);
      stop(owned.standIn); owned.standIn = null; // not taken: nothing reads it (the ScriptProcessor, or nothing listens)
    }
    if (owned.reader) { if (!owned.reader.covered) this.unheard(owned); }
    else if (!isOver(stream)) this.heard(owned); // nothing here tells when its sound begins
    owned.unwatch = this.watch(owned);
    stop(old);
  }
  /** Identity from the open track, not the requested device. Never leaves this window. */
  get activeMicrophone(): MicDevice | undefined {
    const owned = this.owned;
    return owned && this.stillWanted(owned) && !isOver(owned.stream) && owned.device ? { ...owned.device } : undefined;
  }
  /**
   * I-190: the user picked another microphone (the toolbar's ▾, the Unbound input box's panel, another window) while it is open: the same
   * consumers (chat, listening, rhythm) are fed from the chosen device. No new grant (this window already holds the microphone) and no
   * acknowledgement (the host's capture did not change); a device that will not open leaves everything as it is, the stand-in too: while the speaker
   * is not open it is the only one that hears. Closed: nothing (the next open reads the list anyway). Never opens a microphone that is not already open.
   */
  async reselect(onFailure?: () => void): Promise<boolean> {
    if (this.disposed) return false;
    if (onFailure && (this.owned || this.work)) this.switchFailed = onFailure;
    if (this.work || this.swapping) { this.stale = true; return false; } // the one under way may have read the list before this
    const owned = this.owned, failed = this.switchFailed;
    this.switchFailed = undefined; // used now or never: with nothing open there is no switch left to undo
    if (!owned) return false;
    this.swapping = true;
    const { signal: off } = this.going;
    try {
      const choice = await untilOff(off, this.choose()).catch(() => null);
      if (!choice) return false;
      const want = choice.labelsKnown ? choice.deviceId : null;
      if (this.owned !== owned || want === (owned.asked ?? null)) return false;
      const covered = !!owned.reader?.covered;
      if (!covered) owned.reader?.uncover(); // in the middle of the change to the first: done now, the microphone asked for may be the stand-in's
      let stream: MediaStream, standIn: MediaStream | null;
      try { ({ stream, standIn } = await this.openOne(want, this.wantedBy(owned), !covered, off)); }
      catch {
        if (this.stillWanted(owned) && !off.aborted) failed?.();
        return false;
      }
      if (standIn) this.standBy.delete(standIn);
      if (!this.stillWanted(owned)) { stop(stream); stop(standIn); return false; }
      // The very microphone that stands in: it came with the stand-in's processing. It is heard already; asked for again when the stand-in is done.
      if (covered && uncancelled(stream)) {
        this.switchFailed ??= failed;
        stop(stream); if (owned.reader?.covered) owned.chosenLater = true; else this.stale = true; return false;
      }
      this.putIn(owned, stream, standIn); owned.tries = 0;
      return true;
    } finally { this.swapping = false; this.lookAgain(); }
  }
  /** After an open or a swap: a stream that ended meanwhile (also of a capture newer than the swap) is asked for again; a choice made meanwhile is looked at. */
  private lookAgain(): void {
    const owned = this.owned;
    if (owned && owned.over === owned.stream) void this.regain(owned);
    if (!this.stale) return; this.stale = false; void this.reselect().catch(() => false);
  }
  private retireOwned(phase: 'released' | 'lost', why?: MicLostWhy): void {
    const owned = this.owned; if (!owned) return;
    this.switchFailed = undefined; // what still waited for its turn was for this one
    this.owned = null; this.leave(); this.options.onReady?.(false); owned.unwatch();
    this.releasePcm(owned); this.releaseAnalyser(owned); owned.source?.disconnect();
    owned.stream.getTracks().forEach(track => track.stop());
    const close = !owned.context || owned.context.state === 'closed' ? Promise.resolve() : owned.context.close().catch(() => {}); // one still being built is closed by graph()
    this.releasing = this.releasing.then(() => close).then(() => this.closed(owned.descriptor, phase, why));
  }
  /** Its streams are closed: the host is told. It never fails: every later opening waits for it. */
  private closed(descriptor: AudioCaptureDescriptor, phase: 'released' | 'lost', why?: MicLostWhy): Promise<void> {
    return tellClosed(() => this.options.acknowledge({ ...this.ack(descriptor, phase), ...(why ? { why } : {}) }))
      .then(() => {}, () => { this.options.onError(uiText('麦克风已经关了，但没能告诉后台。再打开可能没有反应，重启应用就好。')); });
  }
  private ack(descriptor: AudioCaptureDescriptor, phase: AudioCaptureAck['phase']): AudioCaptureAck {
    return { source: 'microphone', id: descriptor.id, revision: descriptor.revision, phase };
  }
  private releasePcm(owned: Owned): void {
    owned.reader?.(); owned.reader = null; stop(owned.standIn); owned.standIn = null;
    if (owned.processor) {
      owned.processor.onaudioprocess = null;
      try { owned.source?.disconnect(owned.processor); } catch { /* Context may already be closing. */ }
      owned.processor.disconnect(); owned.processor = null;
    }
    owned.mute?.disconnect(); owned.mute = null;
  }
  private releaseAnalyser(owned: Owned): void {
    if (owned.frame) cancelAnimationFrame(owned.frame);
    owned.frame = 0;
    if (owned.analyser) {
      try { owned.source?.disconnect(owned.analyser); } catch { /* Owned closure continues. */ }
      owned.analyser.disconnect(); owned.analyser = null;
    }
  }
  /** Builds the graph once, after the sound service answers (./listening-context.ts), then adds what waits for it. A failure stops the microphone, as before. */
  private graph(owned: Owned): void {
    owned.building ??= listeningContext().then(async context => { // no output device: headphones coming or going never reach it
      if (this.owned !== owned) { await context.close(); return; }
      owned.context = context;
      owned.source = context.createMediaStreamSource(owned.stream);
      this.syncConsumers(owned);
      if (context.state === 'suspended') await context.resume();
    }).catch(error => {
      if (this.owned !== owned) return;
      this.desired = null; this.retireOwned('lost');
      this.options.onError(startFailed(error));
    });
  }
  /** Its purposes changed. Listening that begins on a microphone open for the rhythm only has heard nothing yet, and may have to wait for the speaker: not ready until it does. */
  private syncAgain(owned: Owned): void {
    const before = owned.reader;
    this.syncConsumers(owned);
    if (owned.reader && owned.reader !== before && !owned.reader.covered) this.unheard(owned);
    if (!owned.descriptor.chat && !owned.descriptor.ambient && owned.silent) { this.speaker.end(true); this.sounded(owned); } // the rhythm alone: nothing tells when its sound begins
  }
  private syncConsumers(owned: Owned): void {
    // Dance cannot start a PCM/ASR branch or a connection to an output endpoint.
    const chat = owned.descriptor.chat, ambient = !!owned.descriptor.ambient, before = owned.uses;
    owned.uses = { chat, ambient, since: chat && !before?.chat || ambient && !before?.ambient ? performance.now() : before?.since ?? 0 };
    if (!chat && !ambient) this.releasePcm(owned);
    else if (!owned.processor && !owned.reader && !isOver(owned.stream)) { // an ended one is read by nothing: regain() puts another in its place
      const wanted = (startedAt: number) => this.owned === owned && this.desired?.id === owned.descriptor.id && (owned.descriptor.chat || !!owned.descriptor.ambient) && startedAt >= (owned.uses?.since ?? 0);
      const standIn = owned.standIn ?? null; owned.standIn = null;
      standIn?.getTracks()[0]?.addEventListener('ended', () => { if (this.owned === owned && owned.heardAt === undefined) this.unheard(owned); });
      if (!owned.unreadable) owned.reader = readCovered(owned.stream.getTracks()[0], standIn, () => this.options.herSoundUntil?.() ?? -Infinity,
        (samples, rate, endedAt) => { this.heard(owned); if (wanted(endedAt - samples.length / rate * 1000)) this.options.onPcm(samples, rate, endedAt); },
        () => { if (this.owned !== owned) return; owned.reader = null; owned.unreadable = true; this.syncConsumers(owned); this.heard(owned); }); // read by the ScriptProcessor: nothing tells when its sound begins
      else stop(standIn);
    }
    const processing = (chat || ambient) && !owned.reader && !isOver(owned.stream);
    const dancing = !!owned.descriptor.dance && !!this.options.onSample;
    if (!dancing) this.releaseAnalyser(owned);
    if (!processing && !dancing) return;
    const context = owned.context, source = owned.source;
    if (!context || !source) { this.graph(owned); return; }
    if (processing && !owned.processor) {
      const processor = owned.processor = context.createScriptProcessor(4096, 1, 1);
      const mute = owned.mute = context.createGain(); mute.gain.value = 0;
      processor.onaudioprocess = event => {
        if (this.owned !== owned || this.desired?.id !== owned.descriptor.id
          || !owned.descriptor.chat && !owned.descriptor.ambient) return;
        this.options.onPcm(event.inputBuffer.getChannelData(0), context.sampleRate, performance.now());
      };
      // Existing separately consented chat/understanding needs a silent processor
      // sink. Its output buffer stays zero; microphone audio is never monitored.
      source.connect(processor); processor.connect(mute); mute.connect(context.destination);
    }
    if (!dancing || owned.analyser) return;
    const analyser = owned.analyser = context.createAnalyser();
    analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.65; source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize), spectrum = new Float32Array(analyser.frequencyBinCount);
    let lastAt = -Infinity;
    const read = (now: number) => {
      owned.frame = 0;
      if (this.owned !== owned || this.desired?.id !== owned.descriptor.id || !owned.descriptor.dance || owned.analyser !== analyser) return;
      if (now - lastAt >= 1000 / 30) {
        lastAt = now;
        try {
          analyser.getFloatTimeDomainData(samples); analyser.getFloatFrequencyData(spectrum);
          this.options.onSample?.(audioEnergy(samples, spectrum, context.sampleRate, now / 1000));
        } catch {
          this.releaseAnalyser(owned); this.options.onSample?.(null);
          this.options.onError('麦克风律动分析已停止；其他已开启用途保持，请明确重新开启律动。'); return;
        }
      }
      owned.frame = requestAnimationFrame(read);
    };
    owned.frame = requestAnimationFrame(read);
  }
}
