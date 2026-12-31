/**
 * Her short sounds in a call ("嗯……" before the reply), played in her current voice (taken out of call-controls.ts, 2026-12-26). When one sounds is
 * CallFillerScheduler's (./filler-scheduler.ts); this only makes it heard and moves her lips with it.
 */
import { CALL_FILLER_TEXT, type CallFillerId } from '../../../shared/voice/voice-call';
import type { CallFillerPlayer } from './filler-scheduler';
import type { SpeechFaceCue } from '../../../shared/voice/speech-face-cue';
import { VoiceVowels } from '../voice-vowels'; // I-286: her short sound's vowels move her lips
import { SystemShadowMouth, shadowCues } from '../system-shadow'; // I-286 step 4: in the system voice too
import type { ShadowRequest } from '../../../shared/voice/system-shadow';
import type { AppSettings } from '../../../shared/foundation/settings';
import type { SharedAudioOutput } from '../audio-output';
import { instrumentSentence, shortSoundCues, type InstrumentSound, type InstrumentVoiceSpec } from '../instrument'; // I-288 batch 2: her short sounds in her instrument voice
import { deliverAsHers, fallbackUtteranceLang, pickSystemVoice } from '../voice-language';
import { handToSystemEngine, takeBackFromSystemEngine } from '../system-engine';
import { LoudnessFollower } from '../loudness/follower'; // 2026-12-14: her short sounds are brought to the same loudness as her reading

/** The short sounds in her current voice: cached clips (a paid voice), her instrument voice making the fixed text (I-288 batch 2), or the free system voice saying it. */
export class FillerPlayer implements CallFillerPlayer {
  clips = new Map<CallFillerId, Float32Array>();
  provider = 'system';
  /** I-286: which paid voice the clips are in (the reader keeps what it learned about that speaker) and where their vowels go (her face). */
  voiceKey = '';
  private readonly vowels = new VoiceVowels();
  /** They go straight to the output (no limiter after them): nothing is raised past full scale. */
  private readonly leveler = (() => { const follower = new LoudnessFollower(); follower.setReach(1); return follower; })();
  private current: { stop(fadeMs?: number): void } | null = null;
  /** I-288: one number per sound in her instrument voice: each is its own turn for her mouth, and one whose device opened late knows it was stopped. */
  private serial = 0;
  /** Her voice in this call is another one now: nothing of the old one stays playable; a paid voice is silent until its own clips are here. */
  use(provider: string, voiceKey: string): void { this.clips.clear(); this.provider = provider; this.voiceKey = voiceKey; }
  constructor(private readonly audio: SharedAudioOutput, private readonly voice: () => AppSettings['voice'], private readonly face?: (cue: SpeechFaceCue) => void, private readonly shadow?: (request: ShadowRequest) => Promise<unknown>,
    private readonly instrument?: () => Pick<InstrumentVoiceSpec, 'instrument' | 'pitch'> | null) {}
  async play(id: CallFillerId): Promise<{ ended: Promise<void>; began?: Promise<void> } | null> {
    this.stop();
    const voice = this.voice();
    if (!voice.enabled) return null;
    if (this.provider === 'system') return this.say(id, voice);
    const made = this.provider === 'instrument' ? this.made(id) : null;
    const samples = made?.pcm ?? (this.provider === 'instrument' ? undefined : this.clips.get(id)), rate = made?.sampleRate ?? 24000;
    if (!samples) return null;
    const serial = ++this.serial;
    const lease = await this.audio.acquire().catch(() => null);
    if (!lease) return null;
    if (serial !== this.serial) { lease.release(); return null; } // stopped while the device was opening: it never sounds
    const context = lease.context;
    let source: AudioBufferSourceNode, gain: GainNode;
    try {
      this.leveler.beginReading();
      const buffer = context.createBuffer(1, samples.length, rate); buffer.getChannelData(0).set(this.leveler.apply(samples, rate));
      gain = context.createGain(); gain.gain.value = Math.max(0, Math.min(1, voice.volume)); gain.connect(context.destination);
      source = context.createBufferSource(); source.buffer = buffer; source.connect(gain);
    } catch { lease.release(); return null; }
    let finish!: () => void, done = false;
    const ended = new Promise<void>(resolve => { finish = resolve; });
    const end = () => { if (done) return; done = true; try { source.disconnect(); gain.disconnect(); } catch { /* detached */ } lease.release(); finish(); if (this.current === handle) this.current = null; };
    const key = made ? `filler:${serial}#${id}` : `filler#${id}`, aheadMs = () => (0.005 + (context.baseLatency || 0) + (context.outputLatency || 0)) * 1000;
    const tell = (cue: SpeechFaceCue) => { try { this.face?.(cue); } catch { /* presentation only */ } };
    const handle = { stop: (fadeMs = 30) => {
      if (made) tell({ kind: 'stop', key }); // I-288: its score stops with it
      // A fade (30 ms when her real reply's first sound comes after it), never a click.
      try { const at = context.currentTime; gain.gain.setValueAtTime(gain.gain.value, at); gain.gain.linearRampToValueAtTime(0, at + fadeMs / 1000); source.stop(at + fadeMs / 1000 + 0.005); } catch { end(); }
    } };
    source.onended = end;
    source.start(context.currentTime + 0.005);
    // I-286: the same read of the vowels as a reply's, whole (a clip is under a second): her lips take the clip's own vowels.
    // I-288: her instrument voice brings its own (the score).
    if (this.face) for (const cue of made ? shortSoundCues(key, made, aheadMs()) : this.vowels.whole(`filler|${this.provider}|${this.voiceKey}`, key, samples, aheadMs(), rate)) tell(cue);
    this.current = handle;
    setTimeout(end, Math.ceil(samples.length / (rate / 1000)) + 500);
    return { ended };
  }
  /** System voice: the reply's own start stops the engine (src/voice/speech.ts), cutting this sound; stop() here only takes back what the engine has not begun and nothing followed, so it can never cut her reply. */
  private say(id: CallFillerId, voice: AppSettings['voice']): Promise<{ ended: Promise<void>; began?: Promise<void> } | null> {
    try {
      const utterance = new SpeechSynthesisUtterance(CALL_FILLER_TEXT[id]);
      utterance.voice = pickSystemVoice(speechSynthesis.getVoices(), voice.voiceURI);
      utterance.lang = utterance.voice?.lang ?? fallbackUtteranceLang();
      deliverAsHers(utterance, voice.rate); utterance.volume = voice.volume;
      // I-286 step 4: the same words said silently in the same voice give her lips their vowels from the engine's start (none: the beat).
      const face = this.face, shadow = this.shadow;
      const lips = face && shadow ? new SystemShadowMouth({ ask: shadow, emit: run => { for (const cue of shadowCues(`filler#${id}`, run)) face(cue); }, now: () => performance.now() }) : null;
      lips?.track({ type: 'part', text: utterance.text, voice: utterance.voice?.name ?? null, lang: utterance.lang, rate: utterance.rate });
      let finish!: () => void, begin!: () => void;
      const ended = new Promise<void>(resolve => { finish = () => { lips?.cut(); resolve(); }; });
      const began = new Promise<void>(resolve => { begin = resolve; }); // the engine's own start: the mouth moves when the sound does, never earlier
      let begun = false;
      utterance.onstart = () => { begun = true; begin(); lips?.track({ type: 'start' }); };
      utterance.onend = () => finish(); utterance.onerror = () => finish();
      setTimeout(() => finish(), 3000);
      handToSystemEngine(utterance);
      this.current = { stop: () => { if (!begun) takeBackFromSystemEngine(utterance); finish(); } };
      return Promise.resolve({ ended, began });
    } catch { return Promise.resolve(null); }
  }
  stop(fadeMs?: number): void { this.serial++; const current = this.current; this.current = null; current?.stop(fadeMs); }
  /** I-288 batch 2: the fixed text in her instrument voice, made now (a few ms; nothing cached, nothing paid). */
  private made(id: CallFillerId): InstrumentSound | null {
    let spec: Pick<InstrumentVoiceSpec, 'instrument' | 'pitch'> | null = null;
    try { spec = this.instrument?.() ?? null; } catch { spec = null; }
    return spec ? instrumentSentence(CALL_FILLER_TEXT[id], { ...spec, tone: null }, () => performance.now()) : null;
  }
}
