/**
 * Unbound v1 step 2: her mouth moves with the voice while she is out. The same signal the companion's stage uses: the voice output's
 * "she is speaking" flag (the host forwards it, electron/unbound/host.ts speaking), run through the same hold (a stream's short
 * stalls are one utterance, the last syllable eases shut: src/voice/speech-hold.ts) and the same flap (0.23 + |sin(12 t)| × 0.45
 * of the model's open-mouth morph, damped at 16 /s: src/stage/MmdStage.ts). Only the mouth: the companion's richer speaking face
 * (speech accents, mouth shapes) is a later step.
 *
 * The morph is written after her frame and put back before the next one, so a model whose motion animates the same morph is not
 * left changed. A flag that never comes back false (the report was lost) ends by itself after STUCK_S seconds: an open mouth must
 * not flap on forever.
 *
 * I-175 (shared/behaviors/part-mix/mouth.ts):
 * the flap opens on top of her expression's base shape. With a `face` (the figure) the flap reads the base her face wrote this frame: its
 * amplitude is scaled by talkThroughMouth (exactly 0.6 under a full base, 1 with none, never 0 while she speaks) and it opens the vowel the
 * base leans to (a pout → う/お, a smile → い/え, else あ; a vowel the model lacks falls back to あ). The mouth's eased "lip-sync owns the
 * opening" goes back to the figure (setMouthTalk) so the expression's own open mouth and closed-mouth shapes give way to the flap.
 *
 * 2026-11-22: a smile
 * leaned the flap fully onto い, which on One parts the lips by nothing at all, so she talked with her mouth shut while a smile beat held. Now the
 * lean is a blend (mostly あ), a smile cuts the amplitude less than a pout, and a floor keeps the lips parting at least flapFloor of an ordinary
 * flap, measured on the model's own lips (mouth-geometry.ts). The same measurement calibrates each model ("也要防止嘴太小" / "嘴长得太大"): the
 * flap's peak parts the lips about flapPeakGap of her eye-to-mouth distance on every model, never more than flapGapCeiling.
 *
 * 2026-12-01 (docs/claude/2026-12-01-pout-talk.md; a pout while she talked could not be seen): a pout holds its う as the base while she speaks
 * (base.round). Its own parting counts: the flap opens あ in the room the round mouth leaves under flapPeakGap (never less than the floor's
 * share of a flap), and the ceiling is the two together.
 *
 * 2026-12-06 I-283: the opening no longer comes from one
 * fixed beat (0.23 + |sin(12 t)| × 0.45). voice-mouth/ gives it: with a cloud voice, the loudness of what is heard now (silence shuts the
 * lips); without levels (the system voice, a call's short sounds), the beat with a drifting pace and a height per swing. Everything after
 * the opening (hold, call scale, calibration, floor, ceiling, vowels) is as before. `voiceCue` takes the speech-face cues.
 * The levels are kept on a real clock (`clock`, performance.now() in seconds): the voice schedules them against the sound card's time,
 * and the frame deltas are capped (0.1 s in the loop, 0.25 here), so a sum of deltas falls behind the voice for good after any hitch.
 */
import type { Mesh, SkinnedMesh } from 'three';
// Direct, not through src/voice/index.ts: the Unbound window is its own bundle, and the page would pull every voice panel into it.
import { SpeechHold } from '../voice/speech-hold';
import { damp } from '../stage/procedural'; // direct, not via ../stage: the Unbound window does not take the stage page (docs/claude/2026-11-16-overhaul-parts-4.md)
import { legacyMorphIndices, type StageModelProfile } from '../stage/model-profile';
import { MouthScale } from '../../shared/voice'; // 2026-11-20: her short sounds in a call (the same scale as the companion's stage)
import { MORPH_ALIASES } from '../../shared/foundation/universal-skeleton';
import { FLAP_PEAK, NO_MOUTH_BASE, TalkEase, flapCalibration, talkThroughMouth, vowelOpenings } from '../../shared/behaviors/part-mix/mouth';
import { PART_MIX_KNOBS, type PartMixKnobs } from '../../shared/behaviors/part-mix/knobs';
import type { MouthGapProfile } from '../../shared/behaviors/part-mix/mouth-gap';
import { mouthGapForMesh } from './mouth-geometry';
import { VoiceMouthDrive, VOICE_MOUTH, type MouthSource } from './voice-mouth';
import { mixVoiceVowels } from './voice-mouth/vowel-mix';
import { ANY_ROUND_MOUTH, VOWELS, type MouthBase, type RoundMouth, type Vowel, type VowelWeights } from '../../shared/behaviors/part-mix/interface';

/** What the flap reads of her face and hands back (the figure, figure.ts): the base shape written this frame, and the talk weight for the next. */
export interface MouthFace { readonly mouthBase: MouthBase; setMouthTalk(talk: number, roundMouth?: RoundMouth): void }

/** The vowel morphs of a mesh by the universal aliases (exact, case-insensitive); -1 for a vowel it lacks. あ also by the companion's old names. */
export function vowelIndices(dictionary: Record<string, number> | undefined): Record<Vowel, number> {
  const keys = Object.keys(dictionary ?? {}), out = { a: -1, i: -1, u: -1, e: -1, o: -1 } as Record<Vowel, number>;
  for (const vowel of VOWELS) for (const alias of MORPH_ALIASES[vowel]) {
    const key = keys.find(k => k.toLowerCase() === alias.toLowerCase());
    if (key !== undefined) { out[vowel] = dictionary![key]; break; }
  }
  const legacy = legacyMorphIndices(dictionary).mouth;
  if (legacy >= 0) out.a = legacy; // the same あ the flap always opened
  return out;
}

/** One frame's opening as shown (lastReading). */
/** I-283: the levels' clock in the windows (seconds). */
const realClock = (): number => performance.now() / 1000;

export interface MouthReading { readonly aa: number; readonly floored: boolean; readonly capped: boolean; /** I-283: where the opening came from. */ readonly source?: MouthSource }

export const STUCK_S = 90;
/** A short sound of hers never lasts this long: a lost "ended" report ends by itself (a reply's STUCK_S would hold the mouth far too long). */
export const FILLER_STUCK_S = 6;

/**
 * The mouth's target for one frame (0..~0.68): nothing while she is not speaking, otherwise this frame's opening (voice-mouth/: the voice's
 * loudness, or the drifting beat; 0..FLAP_PEAK) scaled by the hold's flap and the call's scale.
 */
export function mouthTarget(held: { mouth: boolean; flap: number }, open: number, scale = 1): number {
  return held.mouth ? Math.min(FLAP_PEAK, Math.max(0, open)) * held.flap * scale : 0;
}

const SHORT_SOUND_HELD = Object.freeze({ mouth: true, flap: 1 });

export class UnboundMouth {
  private readonly hold = new SpeechHold();
  private raw = false;
  /** T-710 (Codex C-520): an explicit stop (a cue with no key) cut the voice: until she speaks again, the speech hold's remaining moment is no reason for a fresh beat. */
  private cutTail = false;
  private sinceTrue = 0;
  /** A short sound of hers (call fillers) is sounding, as its mouth scale; null: none. A second source, so a reply's end never clears it. */
  private filler: number | null = null;
  private fillerSince = 0;
  private readonly scale = new MouthScale();
  private value = 0;
  /** I-283: seconds on a real clock (the levels' time line). */
  private readonly clock: () => number;
  /** What the flap's frame overwrote (index, value), put back before her next frame. */
  private readonly saved: { index: number; value: number }[] = [];
  private held = false;
  /** I-175: the vowel morphs (index of あ is `index`), the eased talk weight, and the last frame's openings per vowel. */
  private readonly vowels: Record<Vowel, number>;
  private readonly talkEase = new TalkEase();
  private readonly shares: VowelWeights = { a: 0, i: 0, u: 0, e: 0, o: 0 };
  private scaleNow = 1;
  /** 2026-11-22: this model's lips (null: not measured, the flap uncalibrated), its calibration, and the last frame's reading. */
  readonly gap: MouthGapProfile | null;
  private readonly gain: number;
  private readonly gapCap: number;
  private readonly knobs: PartMixKnobs;
  /** What a pout may hold on this model's う while she speaks: its parting leaves the flap at least flapFloor of flapPeakGap (unmeasured lips: no limit). */
  readonly roundMouth: RoundMouth;
  private reading: MouthReading = { aa: 0, floored: false, capped: false };
  /** I-283: where this frame's opening comes from (the voice's levels, or the drifting beat). */
  private readonly drive: VoiceMouthDrive;

  constructor(private readonly influences: number[], private readonly index: number, vowels: Partial<Record<Vowel, number>> = {},
    options: { gap?: MouthGapProfile | null; knobs?: PartMixKnobs; seed?: number; clock?: () => number} = {}) {
    this.drive = new VoiceMouthDrive(options.seed);
    this.clock = options.clock ?? realClock;
    this.vowels = { a: index, i: vowels.i ?? -1, u: vowels.u ?? -1, e: vowels.e ?? -1, o: vowels.o ?? -1 };
    this.knobs = options.knobs ?? PART_MIX_KNOBS;
    this.gap = options.gap ?? null;
    const calibration = flapCalibration(this.gap?.fullGap, this.knobs);
    this.gain = calibration.gain; this.gapCap = calibration.gapCap;
    const roundGap = this.gap ? this.gap.fullGap * this.gap.openness.u : 0;
    // A pucker that parts the lips like う is a う (a VRoid's is made of it); Gene's own pucker parts nothing.
    const puckerIsU = (this.gap?.pucker ?? 0) >= 0.5 * (this.gap?.openness.u ?? 1), hasO = this.vowels.o >= 0;
    // Her lips as the still pout reads them (pout-fit.ts): what う, the pucker and the opener (お, else あ) part, each at full weight.
    const lips = this.gap && roundGap > 1e-6 ? { u: roundGap, pucker: this.gap.fullGap * (this.gap.pucker ?? 0), open: this.gap.fullGap * (hasO ? this.gap.openness.o : 1), openSlot: hasO ? 'o' as const : 'a' as const, puckerIsU } : undefined;
    this.roundMouth = roundGap > 1e-6 ? { limit: this.knobs.flapPeakGap * (1 - this.knobs.flapFloor) / roundGap, puckerIsU, lips } : ANY_ROUND_MOUTH;
  }

  /** The measured MMD slots include rejections. Only without a profile (including standard bodies) look up names. */
  static forMesh(mesh: Pick<Mesh, 'morphTargetDictionary' | 'morphTargetInfluences'>, profile?: StageModelProfile['profile']): UnboundMouth | null {
    const slots = profile?.morphs;
    // If お is the only opener, use it once as the base, never as two competing shares.
    const vowels = slots ? { a: slots.a.index >= 0 ? slots.a.index : slots.o.index,
      i: slots.i.index, u: slots.u.index, e: slots.e.index, o: slots.a.index >= 0 ? slots.o.index : -1 }
      : vowelIndices(mesh.morphTargetDictionary), index = vowels.a;
    if (!(index >= 0) || !mesh.morphTargetInfluences) return null;
    return new UnboundMouth(mesh.morphTargetInfluences, index, vowels, { gap: mouthGapForMesh(mesh as SkinnedMesh, vowels) }); // her own lips, measured once
  }

  /** The voice started or stopped. */
  speaking(on: boolean): void {
    this.raw = on === true;
    if (this.raw) { this.cutTail = false; this.hold.note(true); this.sinceTrue = 0; }
  }
  /** A short sound began (its scale 0..1) or ended (null). */
  fillerSound(shape: number | null): void {
    this.filler = shape === null ? null : (Number.isFinite(shape) && shape > 0 ? Math.min(1, shape) : 0.5);
    this.scale.setFiller(this.filler);
    if (this.filler !== null) { this.cutTail = false; this.hold.note(true); this.fillerSince = 0; }
  }
  /** I-283: a speech-face cue (shared/voice/speech-face-cue.ts) from the voice output, this window's or relayed: its levels move the lips. */
  voiceCue(cue: unknown): void {
    if (this.drive.cue(cue, this.clock()) === 'cut') this.cutTail = true;
  }
  get isSpeaking(): boolean { return this.raw || this.filler !== null; }
  /** The held "she is speaking" (a stream's short stalls are one utterance), as of her last frame: the window face's speaking accents start only while it holds. */
  get voiced(): boolean { return this.held; }
  /** Her mouth, 0..1, as last written. */
  get open(): number { return this.value; }

  /** Before her frame: the morphs as her motion left them. */
  restore(): void {
    for (let k = this.saved.length - 1; k >= 0; k--) this.influences[this.saved[k].index] = this.saved[k].value;
    this.saved.length = 0;
  }

  /**
   * After her frame: this frame's mouth on top of whatever the motion has. `compose` (I-154 batch 3, the companion window's feeding): the
   * speaking mouth → what shows (part-mix composeFeedMouth: lip-sync fades under the snack by the snack's eased owner weight; a snack opens
   * あ); null: the speaking mouth as it is. `face` (I-175): the figure, whose base shape scales the flap and picks its vowel, and which gets
   * the eased talk weight back; null: the flap as before (あ, full amplitude).
   */
  apply(delta: number, compose: ((speaking: number) => number) | null = null, face: MouthFace | null = null): void {
    const dt = Number.isFinite(delta) && delta > 0 ? Math.min(delta, 0.25) : 0;
    if (this.raw) { this.sinceTrue += dt; if (this.sinceTrue > STUCK_S) this.raw = false; }
    if (this.filler !== null) { this.fillerSince += dt; if (this.fillerSince > FILLER_STUCK_S) { this.filler = null; this.scale.setFiller(null); } }
    this.scale.setReply(this.raw);
    const flagged = this.hold.frame(dt, this.raw || this.filler !== null), now = this.clock();
    this.held = flagged.mouth;
    // I-288: a short sound of hers outside a reply (a feeding "啊", the waiting hum) moves only her lips, for as long as it is heard: `voiced` stays
    // what it was (no speaking accents, her thinking look stays), and a snack at her mouth still comes first (`compose`).
    const short = !this.raw && this.filler === null && this.drive.shortSound(now), held = short ? SHORT_SOUND_HELD : flagged;
    // An explicit cut discarded the levels. Keep ownership and the damped return, but do not turn the remaining speech hold into a fresh
    // system-voice beat. A filler has its own flag; a cut that arrives late, while a new reply is speaking (`raw`), changes nothing.
    const open = this.drive.frame(dt, now, held.mouth && !(this.cutTail && !this.raw && this.filler === null));
    this.value = damp(this.value, mouthTarget(held, open, short ? VOICE_MOUTH.shortSoundScale : held.mouth ? this.scale.frame(dt, this.value) : 1), this.drive.easeRate, dt);
    if (this.value < 0.002) this.value = 0;
    // I-175: lip-sync owns the opening while the held mouth is on (eased); the expression's open mouth gives way to it next frame.
    face?.setMouthTalk(this.talkEase.frame(dt, held.mouth), this.roundMouth);
    const base = face ? face.mouthBase : null, has = (vowel: Vowel) => this.vowels[vowel] >= 0, openness = this.gap?.openness ?? null;
    let talking = base ? talkThroughMouth(base, has, this.knobs, openness) : null;
    // I-286: the voice's own vowels (cloud voices) shape the lips, as far as they were read clearly; the expression still bends and discounts them.
    const trust = this.drive.vowelTrust;
    if (trust > 0.001) talking = mixVoiceVowels(talking ?? talkThroughMouth(NO_MOUTH_BASE, has, this.knobs, openness), this.drive.vowelShares, trust, VOICE_MOUTH.expressionPull, has, openness, this.knobs);
    this.scaleNow = talking ? talking.scale : 1;
    // Calibrated to her own lips; never parting them past the ceiling (relative: how far this vowel mix parts them against あ).
    const relative = talking ? talking.open / talking.scale : 1;
    let speaking = this.value * this.scaleNow * this.gain, capped = false;
    const round = base?.round ? this.roundGap(base.round.shown) : 0; // what a held pout already parts the lips (0: none, every number below as before)
    if (round > 0) speaking *= this.besideRound(round, relative);
    if (this.gap && Number.isFinite(this.gapCap)) {
      const cap = Math.max(0, this.gapCap - round) / (this.gap.fullGap * Math.max(relative, 1e-3));
      if (speaking > cap) { speaking = cap; capped = true; }
    }
    speaking = Math.min(1, speaking);
    this.reading = { aa: speaking * relative + (speaking > 0 && this.gap ? round / this.gap.fullGap : 0), floored: !!talking?.floored && this.value > 0.002, capped, source: this.drive.source };
    this.shown = compose ? compose(speaking) : speaking;
    if (this.shown < 0.002) { this.shown = 0; this.shares.a = this.shares.i = this.shares.u = this.shares.e = this.shares.o = 0; return; }
    // A snack at her mouth opens あ (the companion's feeding mouth); otherwise the shares the base leans to.
    if (talking && !compose) vowelOpenings(this.shown, talking, this.shares);
    else { this.shares.a = this.shown; this.shares.i = this.shares.u = this.shares.e = this.shares.o = 0; }
    for (const vowel of VOWELS) {
      const index = this.vowels[vowel], value = this.shares[vowel];
      if (index < 0 || !(value > 0)) continue;
      const before = this.influences[index] ?? 0;
      if (!this.saved.some(entry => entry.index === index)) this.saved.push({ index, value: before });
      this.influences[index] = Math.max(before, value);
    }
  }
  /** How far a pout that holds `weight` of う parts the lips (face units). */
  private roundGap(weight: number): number { return this.gap ? this.gap.fullGap * this.gap.openness.u * weight : 0; }
  /** How much of the flap fits beside a round mouth that already parts the lips by `gap`: its peak lands on flapPeakGap with it, never under the floor's share. */
  private besideRound(gap: number, relative: number): number {
    const peak = FLAP_PEAK * this.gain * this.scaleNow * relative * this.gap!.fullGap;
    return peak > 1e-6 ? Math.min(1, Math.max(this.knobs.flapFloor, (this.knobs.flapPeakGap - gap) / peak)) : 1;
  }
  /** What the mouth showed on her last frame (the speaking mouth, or composed with a snack), all vowels together. */
  get shownOpen(): number { return this.shown; }
  private shown = 0;
  /** I-175: the last frame's opening per vowel, and the amplitude scale the base gave it (1: no base). */
  get vowelShares(): Readonly<VowelWeights> { return this.shares; }
  get talkScale(): number { return this.scaleNow; }
  /**
   * 2026-11-22: what her lips did on the last frame: `aa` how far they parted as a share of this model's own あ at full (0..~1.2; the
   * journal's mouth-reading peaks), and whether the floor or the ceiling held it.
   */
  get lastReading(): Readonly<MouthReading> { return this.reading; }
  /** The calibration gain the flap runs at (1: not measured). */
  get flapGain(): number { return this.gain; }
  /** I-175: the eased "lip-sync owns the opening" (0..1). */
  get talk(): number { return this.talkEase.talk; }

  /** The window went away or another model came: nothing carries over. */
  reset(): void {
    this.restore(); this.hold.reset(); this.scale.reset(); this.talkEase.reset(); this.drive.reset(); this.cutTail = false; this.raw = false; this.filler = null; this.held = false; this.value = 0; this.shown = 0;
    this.shares.a = this.shares.i = this.shares.u = this.shares.e = this.shares.o = 0; this.scaleNow = 1;
    this.reading = { aa: 0, floored: false, capped: false };
  }
}

/**
 * I-174 item 8 (docs/claude/2026-11-21-i174-parity-fixes.md; survey docs/claude/2026-11-21-i175-layering-survey.md): one "is she speaking"
 * for the motion gates of both Unbound stages, the held value.
 *
 * Streamed reading turns the raw "she is speaking" flag off for 50–150 ms several times a second (src/voice/speech-hold.ts). The old stage's
 * owners read the held value (MmdStage speechOwned = SpeechHold.owner); the window's motion gates read the raw flag, so a pout or a cheek
 * puff passed in a gap and was cancelled 'speech' a frame later, fading out in 0.25 s before anyone saw it. Full-screen read the mouth's shorter hold. Both now read this: the same SpeechHold's `owner` (a gap under 0.4 s is one utterance,
 * below the host's 500 ms quiet window for a waiting mouth shape), true on the same frame speech starts. Pure, allocation-free.
 */
export class SpeechOwner {
  private readonly hold = new SpeechHold();
  private held = false;

  /** The raw flag changed between frames (a flicker shorter than a frame still counts). */
  note(raw: boolean): void { this.hold.note(raw); }
  /** Once per drawn frame, with the raw flag now; returns the held value. */
  frame(delta: number, raw: boolean): boolean { this.held = this.hold.frame(delta, raw).owner; return this.held; }
  /** What the motion gates read: speaking now, or still inside one utterance. */
  speaking(raw: boolean): boolean { return raw || this.held; }
  /** Nothing on screen or another model: no hold carries over. */
  reset(): void { this.hold.reset(); this.held = false; }
}
