/**
 * I-283 (looking at 萤 in the dev app: "嘴巴动的也不行"): her
 * talking mouth follows the voice she is heard with, instead of one fixed beat for every word. Record:
 * docs/claude/2026-12-06-i283-voice-mouth.md.
 *
 * Before, the mouth (../mouth.ts) opened 0.23 + |sin(12 t)| × 0.45 of its open-mouth morph while she spoke: about four swings a second
 * whatever she said, never shut inside a reply. On a cartoon face it passed; on a half-realistic face it read as trembling.
 *
 * Now the opening for this frame (0..FLAP_PEAK, the flap's old range, so the per-model calibration, floor, ceiling and vowel mix in
 * ../mouth.ts apply are unchanged) comes from one of two sources:
 *  - voice: the cloud voices (Fish, Bailian) report each scheduled chunk's loudness (RMS per 40 ms, how far ahead it plays) as the
 *    speech-face cue 'levels' (shared/voice/speech-face-cue.ts; until now only I-073's accents read it). The mouth keeps them on a real clock
 *    (../mouth.ts gives `now`: performance.now(), never a sum of capped frame times) and reads the level VOICE_MOUTH.leadS ahead (lips move a little before the sound), as a share of the loudness heard around
 *    that moment (the loudest level from `referenceBackS` before to `referenceAheadS` after it: each phrase's loudest syllable gets the
 *    full swing, a loud reader and a soft one alike; the first version let a reference sink from when a chunk was scheduled, and a reply
 *    scheduled at once ended with the lips held wide open, seen in the first live run on 12-06). Under `gate` of it the lips meet: a
 *    pause shuts the mouth, a loud syllable opens it wide, a soft one a little. While a reply has levels
 *    (the newest sample ended less than `recentS` ago, or is still ahead), a moment without samples is silence (a late chunk, the gap
 *    before the next sentence): the mouth closes instead of flapping on nothing.
 *  - beat: the system voice gives no PCM, and her short sounds in a call carry no levels: the old flap, but its pace drifts between
 *    `beatRate` bounds and every swing gets its own height, so no two seconds look alike. A fixed seed: the same model talks the same way
 *    run after run, and the tests are exact.
 * I-286 step 3 (docs/claude/2026-12-08-i286-lipsync-plan.md): the cloud voices' vowel frames (cue 'vowels', ./vowels.ts) add the shape: which of
 * あいうえお the lips make (`vowelShares`, read by ../mouth.ts, trusted as far as `vowelTrust`), and how shut they are, which is mixed into the
 * opening by `closedTrust`. Frames that do not cover the moment (a sentence's first instants), or a voice that cannot be read clearly,
 * leave everything as before: loudness opens the lips, あ is the shape.
 * Pure, no allocation per frame.
 */
import { isPreviewKey, isShortSoundKey, LevelTrack, sanitizeSpeechFaceCue, turnOf, type SpeechFaceCue } from '../../../shared/voice'; // the voice part's shared face (not src/voice: the Unbound window is its own bundle, see ../mouth.ts)
import { FLAP_PEAK } from '../../../shared/behaviors/part-mix/mouth';
import { VOICE_MOUTH } from './knobs';
import { VowelShaper, type VowelShares } from './vowels';

export { VOICE_MOUTH } from './knobs'; // the knobs (I-020 "想改什么 → 改哪里")

/** A small seeded generator (mulberry32): the beat's drift, the same every run. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const between = (range: readonly [number, number], r: number) => range[0] + (range[1] - range[0]) * r;

/** The voiced opening (0..FLAP_PEAK) for a level as a share of the reference loudness. */
export function levelOpening(level: number, reference: number, knobs = VOICE_MOUTH): number {
  if (!(level >= knobs.silence)) return 0;
  const ref = Math.max(knobs.referenceFloor, reference);
  const share = (level / ref - knobs.gate) / (knobs.full - knobs.gate);
  return share <= 0 ? 0 : FLAP_PEAK * Math.pow(clamp01(share), knobs.curve);
}

export type MouthSource = 'voice' | 'beat';

export class VoiceMouthDrive {
  private readonly track: LevelTrack;
  private readonly random: () => number;
  /** I-286: the vowel frames and the shape they give. */
  private readonly vowel: VowelShaper;
  private phase = 0;
  private rate: number;
  private rateTarget: number;
  private retargetIn = 0;
  private height = 1;
  private lastSwing = 0;
  private sourceNow: MouthSource = 'beat';
  /** The turn of the newest levels/start (the part of a cue's key before '#'): a new reply never inherits the last one's levels. */
  private turn = '';
  /** The segment that became audible ('start'), and whether it has levels in the track (false: a voice with no PCM reports: the beat). */
  private segment = '';
  private segmentVoiced = false;
  /** I-288: a sound of hers was cut by its own key: until this moment (s) no data means shut lips, not the beat. */
  private shutUntil = -Infinity;
  /** c602: an audition whose begin came while a reply still sounded: its turn and its data wait here until that reply's sound has drained. */
  private pending: { key: string; since: number; cues: { cue: SpeechFaceCue; at: number }[] } | null = null;

  constructor(seed = 0x283, private readonly knobs = VOICE_MOUTH) {
    this.track = new LevelTrack(knobs.capacity);
    this.vowel = new VowelShaper(knobs);
    this.random = seeded(seed);
    this.rate = this.rateTarget = (knobs.beatRate[0] + knobs.beatRate[1]) / 2;
  }

  /**
   * A speech-face cue from the voice output (this window or relayed): 'levels' are kept on the mouth's clock `now` (s); 'stop' forgets
   * every level still ahead (what was cut is never mouthed); 'start' says which segment is heard now. A cue from another turn (the part
   * of `key` before '#', a reply) clears what the last turn left: its loudness is not this reply's reference, and its latest sample is not
   * proof that this reply has levels (a later reply in the system voice must move the mouth, not hold it shut). Anything malformed
   * changes nothing.
   */
  cue(value: unknown, now: number): 'cut' | void {
    const cue = sanitizeSpeechFaceCue(value);
    if (!cue) return;
    // I-288: with a key, one sound's own end: what came after it (another turn) keeps its data, however late this arrives; its own lips close now
    // (the speaking flag is held a moment longer, and without data the beat would open them once more).
    if (cue.kind === 'begin') { this.begin(cue.key, now); return; }
    // A preview sends no unkeyed stop of its own (VoiceOutput.speechFace), so one that arrives while a preview is the turn is a reading's, late.
    if (cue.kind === 'stop' && cue.key === undefined && this.turn && isPreviewKey(this.turn)) return;
    if (cue.kind === 'stop' && cue.key !== undefined && this.pending && turnOf(cue.key) === turnOf(this.pending.key)) this.pending = null; // a stopped audition is never taken up late
    if (cue.kind === 'stop' && cue.key !== undefined) { if (turnOf(cue.key) !== this.turn) return; this.shutUntil = now + this.knobs.stopShutS; }
    if (cue.kind === 'stop') { this.track.clear(); this.vowel.clearFrames(); this.turn = ''; this.segment = ''; this.segmentVoiced = false; return cue.key === undefined ? 'cut' : undefined; }
    // The voice is held (a snack): what was to sound from the cut on is forgotten until it comes again, retimed; the turn and its segment stay.
    // Never a short sound of her own (I-288): it is heard because the reading is held, and the other window's hold may arrive after it began.
    if (cue.kind === 'hold' && isShortSoundKey(this.turn)) return;
    if (cue.kind === 'hold') { const from = now + cue.aheadMs / 1000; this.track.dropFrom(from); this.vowel.dropFrom(from); return; }
    const turn = turnOf(cue.key);
    if (turn !== this.turn || cue.kind === 'start') this.shutUntil = -Infinity;
    if (turn !== this.turn) {
      // I286-S4: a preview's face cues are relayed from the window that previews. In a window that is hearing a reply (or a call sound)
      // they are another sound, not its own: taking them would clear the loudness this mouth is following. Ignore them while that turn is
      // still sounding (it has levels or vowel frames from the last `recentS`); a turn left over from a reading that ended naturally has
      // no such frames, and the previewing window must still take the preview. (I286-S4 review)
      const live = Math.max(this.track.lastAt, this.vowel.lastAt) >= now - this.knobs.recentS;
      if (live && this.turn && isPreviewKey(cue.key) && !isPreviewKey(this.turn)) {
        // Its data waits for the reply's end when its begin was turned away at the same time (bounded: a few dozen cues).
        if (this.pending && turnOf(this.pending.key) === turn && this.pending.cues.length < this.knobs.pendingCues && (cue.kind === 'levels' || cue.kind === 'vowels')) this.pending.cues.push({ cue, at: now });
        return;
      }
      this.pending = null;
      this.turn = turn; this.track.clear(); this.vowel.clearFrames(); this.segment = ''; this.segmentVoiced = false;
    }
    if (cue.kind === 'start') {
      // A segment in a voice that reports loudness has its levels in the track before it becomes audible (the player schedules the PCM
      // first); no levels for it: this one falls back to a voice without PCM, so the beat must move the lips.
      if (cue.voiced) { this.segment = cue.key; this.segmentVoiced = this.track.span(cue.key) !== null; }
      return;
    }
    if (cue.kind === 'vowels') { this.vowel.add(now + cue.aheadMs / 1000, cue.stepMs / 1000, cue.frames); return; }
    if (cue.kind !== 'levels' || cue.levels.length === 0) return;
    this.track.add(cue.key, now + cue.aheadMs / 1000, cue.stepMs / 1000, cue.levels);
    if (cue.key === this.segment) this.segmentVoiced = true;
  }

  /**
   * 2026-12-19 (Codex T-1529): a preview begins. A reply that ended on its own sends no stop, so its turn, its segment and its latest
   * levels are still here (and a reply's silence would hold the mouth shut, or the old turn would make the preview's data count as "another
   * sound" and be dropped). The preview takes over unless a reply still has sound ahead of this moment (a preview relayed from the other
   * window while this one is hearing a reply, I286-S4). Its segment is its own and has no levels yet: the beat, until its levels come; levels that
   * are all zero are explicit silence, and the lips stay shut.
   */
  private begin(key: string, now: number): void {
    const turn = turnOf(key);
    if (turn === this.turn) { if (!this.segment) { this.segment = key; this.segmentVoiced = this.track.span(key) !== null; } return; }
    if (this.turn && !isPreviewKey(this.turn) && Math.max(this.track.lastAt, this.vowel.lastAt) > now) { this.pending = { key, since: now, cues: [] }; return; } // the reply still sounds: the audition follows when it has drained (frame)
    this.pending = null;
    this.turn = turn; this.track.clear(); this.vowel.clearFrames();
    this.segment = key; this.segmentVoiced = false; this.shutUntil = -Infinity;
  }

  /** c602: the reply that kept the mouth when an audition began has drained (or too long has passed): the audition takes over, with the data that waited. */
  private takeUpPending(now: number): void {
    const pending = this.pending;
    if (!pending) return;
    if (now - pending.since > this.knobs.pendingS) { this.pending = null; return; }
    if (Math.max(this.track.lastAt, this.vowel.lastAt) > now) return;
    this.pending = null;
    this.begin(pending.key, now);
    for (const item of pending.cues) this.cue(item.cue, item.at);
  }

  /** A voice with levels is speaking around `now` (its newest sample has not long ended), and the segment heard now has levels. */
  voiced(now: number): boolean {
    if (this.segment && !this.segmentVoiced) return false; // this segment's voice sent no levels: the beat, not a mouth held shut
    return this.track.lastAt >= now - this.knobs.recentS;
  }

  /** I-288: a short sound of hers with no speaking flag (a feeding "啊", the waiting hum, SHORT_SOUND_KEY_PREFIX) sounds now: its loudness covers this moment. */
  shortSound(now: number): boolean { return isShortSoundKey(this.turn) && this.track.at(now + this.knobs.leadS) !== null; }

  /**
   * This frame's opening, 0..FLAP_PEAK, before the hold's fade and the call's scale (mouth.ts). `speaking`: the held mouth is on; the beat
   * only moves then. Advances the beat's drift.
   */
  frame(dt: number, now: number, speaking: boolean): number {
    if (this.pending) this.takeUpPending(now);
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    this.track.prune(now - this.knobs.keepS);
    let open = -1; // -1: nothing sounds at this moment
    if (now < this.shutUntil) this.sourceNow = 'voice';
    else if (this.voiced(now)) {
      this.sourceNow = 'voice';
      const heard = now + this.knobs.leadS, level = this.track.at(heard);
      if (level !== null) open = levelOpening(level, this.knobs.referenceOfPeak * this.track.peak(heard - this.knobs.referenceBackS, heard + this.knobs.referenceAheadS), this.knobs);
    } else {
      this.sourceNow = 'beat';
      if (speaking) open = this.beat(step);
    }
    this.vowel.frame(step, now, open >= 0);
    if (open < 0) return 0;
    // I-286: how shut the reader sees the lips counts for part of the opening (closedTrust of it, as far as frames cover this moment). On
    // the beat (step 4: the system voice's shadow; no loudness) the reader's closedness is the only sign of a pause: beatClosedTrust of it, trusted or not.
    const mix = (this.sourceNow === 'beat' ? this.knobs.beatClosedTrust : this.knobs.closedTrust * this.vowel.trust) * this.vowel.cover;
    return mix > 0 ? open + (FLAP_PEAK * (1 - this.vowel.closed) - open) * mix : open;
  }

  /** The drifting beat's opening for a voice without levels; advances the drift. */
  private beat(step: number): number {
    this.retargetIn -= step;
    if (this.retargetIn <= 0) {
      this.rateTarget = between(this.knobs.beatRate, this.random());
      this.retargetIn = between(this.knobs.beatRetargetS, this.random());
    }
    this.rate += (this.rateTarget - this.rate) * (1 - Math.exp(-this.knobs.beatRateEase * step));
    this.phase += this.rate * step;
    const swing = Math.floor(this.phase / Math.PI);
    if (swing !== this.lastSwing) { this.lastSwing = swing; this.height = between(this.knobs.beatHeight, this.random()); }
    return this.knobs.beatBase + Math.abs(Math.sin(this.phase)) * (FLAP_PEAK - this.knobs.beatBase) * this.height;
  }

  /** Where the last frame's opening came from. */
  get source(): MouthSource { return this.sourceNow; }
  /** I-286: the five vowels' mix the lips make now (sum 1), and how far the mouth may follow it (0..1; 0 = the old あ). */
  get vowelShares(): Readonly<VowelShares> { return this.vowel.shares; }
  get vowelTrust(): number { return this.vowel.trust; }
  /** The easing rate (1/s) mouth.ts uses for this frame's opening. */
  get easeRate(): number { return this.sourceNow === 'voice' ? this.knobs.voiceRate : 16; }

  /** The window went away or another model came: no level, no drift carries over. */
  reset(): void {
    this.track.clear(); this.vowel.reset(); this.phase = 0; this.lastSwing = 0; this.height = 1; this.retargetIn = 0;
    this.rate = this.rateTarget = (this.knobs.beatRate[0] + this.knobs.beatRate[1]) / 2; this.sourceNow = 'beat';
    this.turn = ''; this.segment = ''; this.segmentVoiced = false; this.shutUntil = -Infinity; this.pending = null;
  }
}
