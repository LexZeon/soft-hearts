/**
 * Her face and her look in the song. A full stretch: her eyes smile, she looks at you. A quiet one: her lids come down and she listens with
 * her eyes shut for a few seconds, looks aside and down when they open. It rises: her brows go up. It ends: she stays in it for a moment,
 * then lifts her head and looks at you with a small smile. Each part is one damped value, so nothing starts or stops in a frame. Pure.
 */
import { springTo } from '../deform/grab/grab-spring';
import { MUSIC_BODY_KNOBS } from './knobs';
import type { MusicTemper } from './temper';

/** 0..1 each: `lids` how far shut, `atYou` / `down` how much of her look is at you or aside and down (`aside` -1..1), `pulse` the beat for the soft layer (-1..1, + pressed down). */
export interface MusicFace { smileEyes: number; smile: number; brow: number; wide: number; lids: number; atYou: number; down: number; aside: number; pulse: number }
const KEYS = ['smileEyes', 'smile', 'brow', 'wide', 'lids', 'atYou', 'down', 'aside'] as const;
type Key = typeof KEYS[number];
const SPRING: Readonly<Record<Key, { hz: number; damping: number }>> = { smileEyes: { hz: 1.5, damping: 1 }, smile: { hz: 0.7, damping: 1 }, brow: { hz: 1.8, damping: 1 }, wide: { hz: 1.8, damping: 1 },
  lids: { hz: 0.65, damping: 1 }, atYou: { hz: 0.8, damping: 1 }, down: { hz: 0.6, damping: 1 }, aside: { hz: 0.45, damping: 1 } };
/** Her eyes open quicker than they close: when you speak to her they are yours at once. */
const OPENING = { hz: 1.3, damping: 1 };
const NONE = (): Record<Key, number> => ({ smileEyes: 0, smile: 0, brow: 0, wide: 0, lids: 0, atYou: 0, down: 0, aside: 0 });

export interface FaceInput { drive: number; quiet: number; rise: number; hit: number; /** Since the song ended (s), -1: it has not. */ endS: number; share: number; temper: Readonly<MusicTemper>; pulse: number }

export class MusicFaces {
  readonly now: MusicFace = { ...NONE(), pulse: 0 };
  private readonly speed = NONE();
  private readonly goal = NONE();
  private shut = false;
  private left = 0;
  private side = 1;
  /** In a full stretch: seconds to the next smile with her eyes, and seconds left of this one. */
  private toBeam: number = MUSIC_BODY_KNOBS.face.beamFirstS;
  private beam = 0;
  /** How long this full stretch has gone on; whether her look is with you in it now, and for how long yet (s). */
  private fullS = 0;
  private looking = true;
  private lookLeft = 0;

  constructor(private readonly random: () => number) {}

  frame(dt: number, i: FaceInput): MusicFace {
    if (!(dt > 0)) return this.now;
    const k = MUSIC_BODY_KNOBS.face, t = i.temper, want = NONE(), full = Math.max(0, (i.drive - 0.55) / 0.45) * (1 - i.quiet);
    if (i.quiet > 0.5) {
      this.left -= dt;
      if (this.left <= 0) {
        this.shut = !this.shut;
        const [from, to] = this.shut ? k.shutS : k.openS;
        this.left = (from + (to - from) * this.random()) * (this.shut ? t.shut : 1);
        if (!this.shut) this.side = this.random() < 0.5 ? 1 : -1;
      }
    } else { this.shut = false; this.left = 0.6; }
    // A full stretch: now and then her eyes close in a smile for a moment (held half shut they would look sleepy).
    if (full > 0.4) {
      if (this.beam > 0) this.beam -= dt;
      else if (t.smile >= k.beamFrom && (this.toBeam -= dt) <= 0) { this.beam = k.beamS; this.toBeam = (k.beamEveryS[0] + (k.beamEveryS[1] - k.beamEveryS[0]) * this.random()) / Math.max(0.5, t.smile); }
    } else { this.beam = 0; this.toBeam = k.beamFirstS; }
    // A song that is full from end to end: she looks at you, goes back to the song for a while, looks again; her smile settles.
    if (full > 0.2) {
      this.fullS += dt; this.lookLeft -= dt;
      if (this.fullS === dt) { this.looking = true; this.lookLeft = k.lookS[1]; }
      else if (this.lookLeft <= 0) { this.looking = !this.looking; const [from, to] = this.looking ? k.lookS : k.restS; this.lookLeft = (from + (to - from) * this.random()) * (this.looking ? t.look : 1); }
    } else this.fullS = 0;
    const settled = k.smileLeft + (1 - k.smileLeft) * Math.exp(-this.fullS / k.smileFadeS), whole = i.share >= k.shutFrom;
    const ended = i.endS >= 0, looks = ended && i.endS >= MUSIC_BODY_KNOBS.song.endLookS - MUSIC_BODY_KNOBS.song.endS, last = ended ? Math.max(0, 1 - Math.max(0, i.endS - 3.4) / 1.2) : 0;
    want.smileEyes = k.smileEyes * t.smile * (full + (looks ? 0.5 * last : 0)) + 0.25 * k.smileEyes * i.quiet * t.shut;
    if (this.beam > 0) want.smileEyes = Math.min(1, 0.95 * Math.max(0.7, t.smile));
    want.smile = k.smile * t.smile * (full * settled + (looks ? 0.8 * last : 0) + 0.35 * i.quiet);
    want.brow = k.brow * (i.rise + 0.5 * i.hit); want.wide = 0.45 * k.brow * i.rise;
    want.lids = this.shut && whole ? k.lids : i.quiet * 0.3 + 0.35 * t.sleepy * (1 - i.quiet) * i.drive;
    if (ended && !looks && whole && i.endS > 0.35) want.lids = Math.max(want.lids, 0.75);
    want.atYou = Math.min(1, k.lookAtYou * t.look * ((this.looking ? full : 0.1 * full) + (looks ? last * 1.2 : 0)));
    want.down = k.lookDown * i.quiet; want.aside = this.side * i.quiet;
    for (const c of KEYS) {
      const goal = want[c] * i.share;
      [this.now[c], this.speed[c]] = springTo(this.now[c], this.speed[c], this.goal[c], goal, c === 'lids' && goal < this.now[c] ? OPENING : SPRING[c], dt);
      this.goal[c] = goal;
      if (goal === 0 && Math.abs(this.now[c]) < 1e-4 && Math.abs(this.speed[c]) < 1e-3) this.now[c] = this.speed[c] = 0;
    }
    this.now.pulse = i.pulse;
    return this.now;
  }
  get still(): boolean { return KEYS.every(c => this.now[c] === 0 && this.speed[c] === 0) && this.now.pulse === 0; }
  reset(): void { for (const c of KEYS) this.now[c] = this.speed[c] = this.goal[c] = 0; this.now.pulse = 0; this.shut = false; this.left = this.beam = this.fullS = this.lookLeft = 0; this.looking = true; this.toBeam = MUSIC_BODY_KNOBS.face.beamFirstS; }
}
