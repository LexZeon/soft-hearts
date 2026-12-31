/** The numbers of the floor she sleeps on (sleep-ground.ts), read by its shader and by what works the same out on this side (sleep-cloth-top.ts). */
/** Darkest the floor gets under her; how far the dark reaches (in a part's own radius, and by how high it is), and how fast height takes it away. */
export const GROUND = Object.freeze({ dark: 0.72, spread: 1, rise: 0.85, fade: 2.2,
  /** How far off her leg cloth may stand (share of the leg; on a leg thicker than its capsule, that much), and how much of what is more sinks away. */
  clear: 0.25, most: 1.1, sag: 0.82,
  /** Round a bent leg it lies in on it: how much of the way there. */
  hug: 0.95,
  /** And it is never nearer to one than this (of its radius): the whole leg's thickness, its thigh's, stood out before her knee as a point. */
  round: 1.15,
  /** It is lit there as it lies now: its own normals still stood as she did, and one flat side of it shone. */
  lit: 0.8,
  /** Skin and stockings under cloth of another material draw in this share of the way to the bone: a skirt bends with her thighs, but not as round as they do, and they came out through it. */
  tuck: 0.8,
  /** What is under it, and on a bent leg this far below its edge too (of her height: a knee comes out past the hem it stood above), is drawn this much further from you (same place on the screen): cloth a few points wide cuts across her knee, and she never shows through it. */
  knee: 0.2, behind: 0.3,
  /** Upright, in a skirt that stands wide of her (sleepy-arms.ts `standsWide`), this much of both of these: no step comes through one, and with them her legs went behind the far side of it and its lining behind its outside: where its front is short or swings up, that was drawn over her legs in patches. */
  upright: 0,
  /** Laid on her legs, a skirt that stands wide of her has its own far side right behind them, and that far back they went behind it in patches: this much there. And what is worn under it (a petticoat, a lining) is laid as it is, this share of that behind it. */
  near: 0.03, under: 0.4, /** What is worn under it goes down onto her legs as far as the cloth of the skirt within this of it (her height). */ beneath: 0.08,
  /** A material is cloth when this share of what it has round her legs stands off them. */
  cloth: 0.3,
  /** And it hangs from above her knees: this share of what stands off is round her thighs or higher. A loose sock or a shoe's collar is none, or her bare legs above it were drawn in as if covered. */
  hangs: 0.1,
  /** Cloth of her trunk that hangs over her upper arm (from this far along it to that, a share of it; below 0: over the shoulder) goes where that arm goes, and lies on her there: how much of the way down. */
  over: [-0.5, 0.25], falls: 0.5,
  /** How far it is lifted off the sleeve there (of the arm's radius). */
  lift: 0.18,
  /** So many points past the middle of the arm, or it is no cape there but a lapel or her jacket's side. */
  reaches: 10,
  /** Cloth this far off a leg (in the leg's thickness) goes on over her foot when it is joined to what hangs on it; a boot's top is not (sleep-hem-feet.ts). */
  wide: 3,
  /** This much of a piece of clothing inside another: it is worn under it. */
  inner: 0.8 });
