import { randomUUID } from 'node:crypto';
import { parseAudioCaptureAck, type AudioCaptureDescriptor, type AudioCaptureState, type ReadingCaptureToken } from '../../shared/senses/audio-capture';
import type { AudioReadingSource } from '../../shared/voice';
import type { MicLostWhy } from '../../shared/senses/audio-capture';
import { runMs } from '../../shared/foundation/run-clock';
import { OpeningWaits, type NeverOpened } from './opening-wait';
import { parseAudioDanceFrame, type AudioDanceFrame } from '../../shared/senses/audio-dance'; // direct, not via ../../shared/stage: audio-dance.ts imports the senses page, which comes back to the stage page (docs/claude/2026-11-16-overhaul-parts-4.md)

type Owner = 'controls' | 'pet';
/** The companion window's id as a capture owner. */
const COMPANION: Owner = 'pet'; // no-pet-ok: the window id every capture message already carries
interface AmbientReference {
  token: ReadingCaptureToken; signal: AbortSignal; removeAbort(): void;
  resolve(value: { captureId: string; release(): Promise<void> }): void;
  reject(error: Error): void; accepted: boolean;
}
interface Capture {
  value: AudioCaptureDescriptor; minimumRevision: number; ready: boolean; opened?: boolean; silent?: boolean; speakerAsleep?: boolean; ambient?: AmbientReference;
  released: Promise<void>; releaseDone(): void;
  lastDanceTime?: number; lastDanceAt?: number;
}
interface Ports {
  available(owner: Owner): boolean;
  publish(state: AudioCaptureState): void;
  /** `deviceLost`: the microphone or the sound itself went away (the capture's own report) or could not be opened, not a window leaving.
   * 'timeout' and 'speaker-asleep': its window never said that it is open and heard (./opening-wait.ts). Never open at all: why ('unopened': the window did not say). */
  lost(source: AudioReadingSource, owner: Owner, ambient: ReadingCaptureToken | null, deviceLost?: boolean | NeverOpened | 'unopened' | MicLostWhy): void;
  id?(): string;
  now?(): number;
  later?(run: () => void, ms: number): () => void;
}
const laterOnTimer = (run: () => void, ms: number) => { const timer = setTimeout(run, ms); timer.unref?.(); return () => clearTimeout(timer); };
const sources: AudioReadingSource[] = ['system-audio', 'microphone'];

/** What was asked for while the previous capture of the same source was still being released: opened as soon as it is. */
interface Queued { chat?: Owner; dance?: true }

/** Host-only physical ownership. Renderer acknowledgements report facts, not consent.
 * A last-reference release remains owned until its renderer releases or is destroyed. A new capture never starts before that:
 * what is asked for meanwhile waits and opens then (2026-12-22, docs/claude/2026-12-22-system-audio-while-out.md: it used to be
 * refused, so leaving full screen and coming back while a source was still opening left it switched on and hearing nothing).
 */
export class AudioCaptureHost {
  private slots: Record<AudioReadingSource, Capture | undefined> = { 'system-audio': undefined, microphone: undefined };
  private retiring: Record<AudioReadingSource, Capture | undefined> = { 'system-audio': undefined, microphone: undefined };
  private queued: Record<AudioReadingSource, Queued> = { 'system-audio': {}, microphone: {} };
  private revision = 0;
  /** The user locked the screen (`rest`): no microphone is open or opened. */
  private resting = false;
  /** The openings being timed, by what each waits for: a new capture gets its whole wait. */
  private readonly waits: OpeningWaits<AudioReadingSource>;
  constructor(private readonly ports: Ports) {
    this.waits = new OpeningWaits({ now: () => (ports.now ?? runMs)(), later: ports.later ?? laterOnTimer, over: (source, why) => this.giveUp(source, why) });
  }

  getState(): AudioCaptureState {
    const waiting = sources.filter(source => this.queued[source].dance);
    return { revision: this.revision, ...(waiting.length ? { waitingDance: waiting } : {}), slots: {
      'system-audio': this.slots['system-audio'] ? structuredClone(this.slots['system-audio']!.value) : null,
      microphone: this.slots.microphone ? structuredClone(this.slots.microphone.value) : null,
    } };
  }
  selectChatOwner(requested: Owner): Owner {
    if (requested !== 'pet' && requested !== 'controls' || !this.ports.available(requested)) throw Error('Microphone owner is unavailable.');
    const owner = this.slots.microphone?.value.owner ?? this.queued.microphone.chat ?? requested;
    if (!this.ports.available(owner)) throw Error('Microphone owner is unavailable.');
    return owner;
  }
  /** The first current owner remains the sole microphone owner across windows. */
  setChat(owner: Owner | null): Owner | null {
    const old = this.slots.microphone;
    if (owner === null) {
      delete this.queued.microphone.chat;
      if (old?.value.chat) { old.value.chat = false; this.changed(old); this.maybeRetire('microphone'); }
      this.timeOpenings();
      return null;
    }
    if (owner !== 'pet' && owner !== 'controls' || !this.ports.available(owner)) throw Error('Microphone owner is unavailable.');
    if (!old && (this.resting || this.retiring.microphone)) { const waiting = this.queued.microphone.chat ??= owner; this.timeOpenings(); return waiting; }
    const capture = old ?? this.create('microphone', owner);
    if (!this.ports.available(capture.value.owner)) throw Error('Microphone owner is unavailable.');
    if (!capture.value.chat) { capture.value.chat = true; this.changed(capture); }
    return capture.value.owner;
  }
  setDance(enabled: boolean, source: AudioReadingSource = 'system-audio'): AudioCaptureState {
    if (typeof enabled !== 'boolean' || !sources.includes(source)) throw Error('Invalid dance intent.');
    let capture = this.slots[source];
    if (!enabled) delete this.queued[source].dance;
    if (enabled) {
      if (!this.ports.available('pet')) throw Error('Pet is unavailable.');
      if (!capture && (this.rests(source) || this.retiring[source])) { this.queued[source].dance = true; this.timeOpenings(); return this.getState(); }
      capture ??= this.create(source, 'pet');
      if (!this.ports.available(capture.value.owner)) throw Error('Capture owner is unavailable.');
    }
    if (capture && capture.value.dance !== enabled) {
      capture.value.dance = enabled; this.changed(capture); this.maybeRetire(source);
    }
    this.timeOpenings();
    return this.getState();
  }
  /** Asked for and not open yet: its window has not said the device is ready, or the last capture is still being released. */
  opening(source: AudioReadingSource): boolean {
    const capture = this.slots[source], queued = this.queued[source];
    return capture ? !capture.ready : !this.rests(source) && !!(queued.chat || queued.dance); // behind a locked screen nothing is on its way
  }
  /** Not heard yet: on its way, or open without having brought a sound. That is timed as one wait. */
  private unheard(source: AudioReadingSource): boolean { return this.opening(source) || this.slots[source]?.silent === true; }
  /** Asked for, and its window says the speaker is not awake: the browser brings no sound of a microphone before it is. */
  speakerAsleep(source: AudioReadingSource): boolean { return this.slots[source]?.speakerAsleep === true; }
  private rests(source: AudioReadingSource): boolean { return source === 'microphone' && this.resting; }
  /**
   * The user locked the screen (true): the microphone is given up at once, whatever used it, and none opens until it is unlocked (false); then
   * what is still asked for opens again. The switches do not move and nothing is reported lost. A reading of the microphone (读取音频) is not taken
   * up again by itself: its token comes back for the caller to say so.
   */
  rest(on: boolean): ReadingCaptureToken | null {
    if (this.resting === on) return null;
    this.resting = on;
    if (!on) { if (!this.slots.microphone && !this.retiring.microphone) this.openQueued('microphone'); this.timeOpenings(); return null; }
    const capture = this.slots.microphone;
    if (!capture) { this.timeOpenings(); return null; }
    const token = capture.value.ambient, queued = this.queued.microphone;
    if (capture.value.chat) queued.chat = capture.value.owner;
    if (capture.value.dance) queued.dance = true;
    this.withdraw(capture); capture.value.chat = capture.value.dance = false;
    this.changed(capture); this.maybeRetire('microphone');
    return token;
  }
  /** The rhythm of this source is on, or waits to open. */
  dancing(source: AudioReadingSource): boolean { return this.slots[source]?.value.dance === true || this.queued[source].dance === true; }
  /** Only energy from the current ready, explicitly consented physical lifetime. */
  acceptDanceSample(owner: Owner, value: unknown): AudioDanceFrame | null {
    const frame = parseAudioDanceFrame(value);
    if (!frame) return null;
    const capture = this.slots[frame.source], now = (this.ports.now ?? Date.now)();
    if (!capture || !capture.ready || !capture.value.dance || !this.ports.available('pet')
      || !this.ports.available(owner) || capture.value.owner !== owner || capture.value.id !== frame.id
      || capture.value.revision !== frame.revision || !Number.isFinite(now)) return null;
    if (frame.sample === null) { this.setDance(false, frame.source); return frame; }
    if (frame.sample.time <= (capture.lastDanceTime ?? -Infinity)
      || now - (capture.lastDanceAt ?? -Infinity) < 20) return null;
    capture.lastDanceTime = frame.sample.time; capture.lastDanceAt = now;
    return frame;
  }
  acquire(input: { scopeId: string; source: AudioReadingSource; epoch: number; signal: AbortSignal }): Promise<{ captureId: string; release(): Promise<void> }> {
    if (!sources.includes(input.source) || typeof input.scopeId !== 'string' || !input.scopeId || input.scopeId.length > 128
      || /[\x00-\x1f\x7f]/.test(input.scopeId) || !Number.isSafeInteger(input.epoch) || input.epoch < 1)
      return Promise.reject(Error('Invalid ambient capture scope.'));
    if (input.signal.aborted) return Promise.reject(Error('Ambient capture cancelled.'));
    const retiring = this.slots[input.source] ? undefined : this.retiring[input.source];
    if (retiring) return new Promise((resolve, reject) => {
      const abort = () => reject(Error('Ambient capture cancelled.'));
      input.signal.addEventListener('abort', abort, { once: true });
      void retiring.released.then(() => {
        input.signal.removeEventListener('abort', abort);
        if (!input.signal.aborted) this.acquire(input).then(resolve, reject);
      });
    });
    let capture: Capture;
    try {
      capture = this.slots[input.source] ?? this.create(input.source, 'pet');
      if (!this.ports.available(capture.value.owner)) throw Error('Capture owner is unavailable.');
      if (capture.ambient) throw Error('Ambient reference already exists.');
    } catch (error) { return Promise.reject(error); }
    return new Promise((resolve, reject) => {
      const token = { scopeId: input.scopeId, source: input.source, epoch: input.epoch, captureId: capture.value.id };
      const abort = () => { void this.releaseAmbient(capture, reference, true); };
      const reference: AmbientReference = { token, signal: input.signal, accepted: false,
        resolve, reject, removeAbort: () => input.signal.removeEventListener('abort', abort) };
      capture.ambient = reference; capture.value.ambient = token;
      input.signal.addEventListener('abort', abort, { once: true });
      this.changed(capture);
      if (capture.ready && capture.ambient === reference) this.accept(capture, reference);
      if (input.signal.aborted) abort();
    });
  }
  ack(owner: Owner, value: unknown): boolean {
    const ack = parseAudioCaptureAck(value);
    if (!ack) return false;
    if (ack.phase === 'speaker-asleep' || ack.phase === 'speaker-awake') { // only about the capture that is wanted now: never a word that one let go of is closed
      const waiting = this.slots[ack.source];
      if (!waiting || !this.matchesFact(waiting, owner, ack.id, ack.revision)) return false;
      this.waits.speaker(ack.source, waiting.speakerAsleep = ack.phase === 'speaker-asleep'); return true;
    }
    const retired = this.retiring[ack.source];
    if (retired && ack.phase !== 'ready') {
      if (!this.matchesFact(retired, owner, ack.id, ack.revision)
        || ack.phase === 'released' && ack.revision !== retired.value.revision) return false;
      // A native loss can precede a concurrent off edit; it still certifies
      // teardown of this lifetime. Planned releases use the last descriptor.
      this.retiring[ack.source] = undefined; retired.releaseDone(); this.openQueued(ack.source); return true;
    }
    const capture = this.slots[ack.source];
    if (!capture || ack.phase === 'released' || !this.matchesFact(capture, owner, ack.id, ack.revision)) return false;
    if (ack.phase === 'ready') {
      capture.ready = capture.opened = true; capture.silent = ack.silent === true; this.timeOpenings();
      if (capture.ambient) this.accept(capture, capture.ambient);
      return true;
    }
    const token = capture.value.ambient;
    this.withdraw(capture); this.slots[ack.source] = undefined;
    // A device-loss acknowledgement follows local track/context teardown.
    capture.releaseDone(); this.revision++; this.publish();
    // Once open, only a changed default keeps its own word: the rest reads as gone.
    this.ports.lost(ack.source, owner, token, capture.opened ? (ack.why === 'changed' ? 'changed' : true) : ack.why ?? 'unopened'); return true;
  }
  /** Permission edits fence PCM buffered before an off/on of a purpose. */
  touch(source: AudioReadingSource): void {
    if (!sources.includes(source)) throw Error('Invalid audio source.');
    const capture = this.slots[source]; if (capture) this.changed(capture);
  }

  /** Navigation starts revoke consumers but cannot certify physical teardown. */
  revokeOwner(owner: Owner): void {
    this.dropQueued(owner); this.timeOpenings();
    for (const source of sources) {
      const capture = this.slots[source];
      if (capture?.value.owner !== owner) continue;
      const token = capture.value.ambient;
      this.withdraw(capture); capture.value.chat = capture.value.dance = false;
      this.changed(capture); this.maybeRetire(source);
      this.ports.lost(source, owner, token);
    }
  }
  /** Actual webContents destruction is an independent physical release boundary. */
  dropOwner(owner: Owner): void {
    this.dropQueued(owner);
    for (const source of sources) {
      const capture = this.slots[source];
      if (capture?.value.owner === owner) {
        const token = capture.value.ambient; this.withdraw(capture); this.slots[source] = undefined;
        capture.releaseDone(); this.ports.lost(source, owner, token);
      }
      const retired = this.retiring[source];
      if (retired?.value.owner === owner) { this.retiring[source] = undefined; retired.releaseDone(); this.openQueued(source); }
    }
    this.revision++; this.publish();
  }
  clear(): void {
    this.queued = { 'system-audio': {}, microphone: {} };
    for (const source of sources) {
      const capture = this.slots[source];
      if (!capture) continue;
      this.withdraw(capture); capture.value.chat = capture.value.dance = false; this.maybeRetire(source);
    }
    this.timeOpenings();
  }
  private timeOpenings(): void {
    for (const source of sources) this.waits.follow(source, this.unheard(source) ? this.slots[source]?.value.id ?? 'queued' : null);
  }
  /** Still not heard: taken back, so the switch reads off and says so. What its window holds by then it releases, as for any off. */
  private giveUp(source: AudioReadingSource, why: NeverOpened): void {
    if (!this.unheard(source)) return;
    const capture = this.slots[source];
    if (capture) {
      const owner = capture.value.owner, token = capture.value.ambient;
      this.withdraw(capture); capture.value.chat = capture.value.dance = false;
      this.changed(capture); this.maybeRetire(source);
      this.ports.lost(source, owner, token, why); return;
    }
    const owner = this.queued[source].chat ?? COMPANION;
    this.queued[source] = {}; this.revision++; this.publish();
    this.ports.lost(source, owner, null, why);
  }
  /** A window leaving takes what it was waiting for with it (the rhythm is always the companion window's). */
  private dropQueued(owner: Owner): void {
    for (const source of sources) {
      if (this.queued[source].chat === owner) delete this.queued[source].chat;
      if (owner === COMPANION) delete this.queued[source].dance;
    }
  }
  /** The old capture is certainly gone: open what was asked for meanwhile, or say that it cannot be. */
  private openQueued(source: AudioReadingSource): void {
    if (this.rests(source)) return; // it waits for the unlock
    const { chat, dance } = this.queued[source]; this.queued[source] = {};
    const owner = chat ?? (dance ? COMPANION : null);
    if (!owner) return;
    let capture: Capture;
    try {
      capture = this.slots[source] ?? this.create(source, owner);
    } catch { this.ports.lost(source, owner, null, true); return; } // an opening that failed: the device is lost, no window left
    if (chat) capture.value.chat = true;
    if (dance) capture.value.dance = true;
    this.changed(capture);
  }
  private create(source: AudioReadingSource, owner: Owner): Capture {
    if (this.rests(source)) throw Error('The screen is locked.'); // privacy: the one place a capture is made
    if (this.retiring[source]) throw Error('Previous capture release is still pending.');
    if (!this.ports.available(owner)) throw Error('Capture owner is unavailable.');
    const id = (this.ports.id ?? randomUUID)();
    if (!id || id.length > 128 || /[\x00-\x1f\x7f]/.test(id)) throw Error('Invalid host capture identity.');
    let releaseDone!: () => void;
    const released = new Promise<void>(resolve => { releaseDone = resolve; });
    const capture: Capture = { value: { id, source, owner, revision: ++this.revision, chat: false, dance: false, ambient: null },
      minimumRevision: this.revision + 1, ready: false, released, releaseDone };
    this.slots[source] = capture; return capture;
  }
  private matchesFact(capture: Capture, owner: Owner, id: string, revision: number): boolean {
    return capture.value.id === id && capture.value.owner === owner
      && revision >= capture.minimumRevision && revision <= capture.value.revision;
  }
  private changed(capture: Capture): void { capture.value.revision = ++this.revision; this.publish(); }
  private publish(): void { this.timeOpenings(); this.ports.publish(this.getState()); }
  private accept(capture: Capture, reference: AmbientReference): void {
    if (reference.accepted || reference.signal.aborted || capture.ambient !== reference) return;
    reference.accepted = true;
    reference.resolve({ captureId: capture.value.id, release: () => this.releaseAmbient(capture, reference) });
  }
  private withdraw(capture: Capture): void {
    const reference = capture.ambient;
    if (!reference) return;
    capture.ambient = undefined; capture.value.ambient = null; reference.removeAbort();
    if (!reference.accepted) reference.reject(Error('Ambient capture cancelled.'));
  }
  private releaseAmbient(capture: Capture, reference: AmbientReference, abort = false): Promise<void> {
    if (capture.ambient === reference) {
      this.withdraw(capture); this.changed(capture); this.maybeRetire(capture.value.source);
    }
    if (abort && !reference.accepted) reference.reject(Error('Ambient capture cancelled.'));
    return this.retiring[capture.value.source] === capture ? capture.released : Promise.resolve();
  }
  private maybeRetire(source: AudioReadingSource): void {
    const capture = this.slots[source];
    if (!capture || capture.value.chat || capture.value.dance || capture.ambient) return;
    this.slots[source] = undefined; this.retiring[source] = capture;
    // Keep the entire issued physical lifetime; PCM still requires the exact current revision.
    this.revision++; this.publish();
  }
}
