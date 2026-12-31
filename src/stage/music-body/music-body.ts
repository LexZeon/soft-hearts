/**
 * 听歌时她的身体、表情、视线跟着歌走 (docs/claude/2026-12-23-music-body.md): puts the layers together, one frame at a time. The window
 * (src/unbound/window-mode/window-music.ts) feeds it the capture's samples, says who else holds her, and writes what it returns.
 * It only exists while the early feature `music-body` is on; "让她一直跟着跳" keeps the confirmed dance as it is.
 */
import type { MusicEnergySample } from '../music-dance';
import type { DanceShape } from '../music-react/director';
import { springTo } from '../deform/grab/grab-spring';
import { SeededRandom } from '../life-noise';
import { MusicFaces, type MusicFace } from './face';
import { GrooveClock } from './groove-clock';
import { MUSIC_BODY_KNOBS, type MusicBodyOwner } from './knobs';
import { BodyMoves, type BodyMove } from './moves';
import { SongShape } from './song-shape';
import { musicTemper } from './temper';

const EVEN: Readonly<DanceShape> = Object.freeze({ sway: 1, bounce: 1, nod: 1, slow: 0, headX: 0, headZ: 0 });
/** One eased value toward a goal (0..1). */
class Eased {
  x = 0; private v = 0; private goal = 0;
  step(dt: number, goal: number, hz: number, damping = 1): number { if (dt > 0) { [this.x, this.v] = springTo(this.x, this.v, this.goal, goal, { hz, damping }, dt); this.goal = goal; if (goal === 0 && Math.abs(this.x) < 1e-4 && Math.abs(this.v) < 1e-3) this.x = this.v = 0; } return this.x; }
  zero(): void { this.x = this.v = this.goal = 0; }
}

/** The least that stays with everyone who holds her now (knobs `keep`): nobody: all of it. */
export function musicBodyKeep(owners: readonly MusicBodyOwner[]): { body: number; head: number; face: number } {
  const out = { body: 1, head: 1, face: 1 };
  for (const owner of owners) for (const part of ['body', 'head', 'face'] as const) out[part] = Math.min(out[part], MUSIC_BODY_KNOBS.keep[owner]?.[part] ?? 0);
  return out;
}

export interface MusicBodyInput {
  /** This page's clock (s), the one `hear` was called on. */
  now: number;
  view: Parameters<typeof musicTemper>[0];
  /** She chooses for herself, and what she hears is music. */
  on: boolean;
  tier: 'none' | 'nod' | 'dance';
  owners: readonly MusicBodyOwner[];
  /** The user's 律动强度 (0..1; 0.7 as shipped). */
  strength: number;
  /** The music layer's beat period (s; 0: none). */
  period: number;
}

export class MusicBody {
  readonly clock = new GrooveClock();
  readonly song = new SongShape();
  readonly moves = new BodyMoves();
  readonly faces: MusicFaces;
  private readonly random: SeededRandom;
  private shape: Readonly<DanceShape> = EVEN;
  /** The page's clock minus the capture's, at its smallest lately: a sample that waited on its way does not move the beat. */
  private offset = Number.NaN;
  private heardAt = Number.NaN;
  private readonly parts = { body: new Eased(), head: new Eased(), face: new Eased(), lock: new Eased(), hit: new Eased(), rise: new Eased(), end: new Eased() };
  private readonly lean = [new Eased(), new Eased(), new Eased()];
  private leaning: [number, number, number] = [1, 1, 1];
  private phrase = Number.NaN;
  private hitS = Infinity; private hitSize = 0; private riseS = Infinity; private riseSize = 0; private endS = -1;
  private ending = false;

  constructor(seed = 0x227) { this.random = new SeededRandom(seed); this.faces = new MusicFaces(() => this.random.next()); }

  setShape(shape: Readonly<DanceShape> | null): void { this.shape = shape ?? EVEN; }

  hear(sample: MusicEnergySample, now: number): void {
    const offset = now - sample.time;
    if (!Number.isFinite(offset)) return;
    // The smallest delay lately; it may grow back slowly, and a new capture clock starts over.
    const waited = Number.isFinite(this.heardAt) ? Math.max(0, now - this.heardAt) : 0;
    this.offset = !Number.isFinite(this.offset) || Math.abs(offset - this.offset) > 0.5 ? offset : Math.min(offset, this.offset + 0.002 * waited);
    this.heardAt = now;
    this.clock.sample(sample); this.song.sample(sample, this.clock.beatS);
  }

  /** One frame. `ended`: the song she was in just ended (once). */
  frame(dt: number, i: MusicBodyInput): { ended: boolean } {
    if (!(dt > 0)) return { ended: false };
    const K = MUSIC_BODY_KNOBS, p = this.parts, temper = musicTemper(i.view), at = i.now - this.offset;
    if (i.on) this.clock.hear(i.period);
    this.clock.frame(dt, at, K.beat.leadS, p.body.x < 0.02 && p.head.x < 0.02);
    const moments = this.song.frame(dt), keep = musicBodyKeep(i.owners), strength = Math.min(1, Math.max(0, i.strength)), shown = Math.min(1, strength / 0.25);
    if (moments.ended && i.on && p.face.x > 0.2) { this.endS = 0; this.ending = true; }
    if (this.endS >= 0) { this.endS += dt; if (this.endS > 5 || this.song.silentS < K.song.endS) this.endS = -1; } // it came back: that was a break in the song, not its end
    if (moments.hit) { this.hitS = 0; this.hitSize = moments.hit; }
    if (moments.rose) { this.riseS = 0; this.riseSize = moments.rose; }
    this.hitS += dt; this.riseS += dt;
    const awake = i.on && temper.sleepy < 1, playing = awake && this.song.silentS < K.song.endS, moving = playing ? i.tier === 'dance' ? 1 : i.tier === 'nod' ? K.body.nodBody : 0 : 0;
    const share = K.spring.share.hz, listens = (awake || this.endS >= 0) && (playing || this.endS >= 0);
    const lock = p.lock.step(dt, playing ? this.clock.lock(at) : 0, 0.6);
    const size = strength / 0.7, big = temper.nature * temper.size;
    const body = p.body.step(dt, moving * keep.body, share), head = p.head.step(dt, (moving ? 1 : 0) * keep.head, share);
    const face = p.face.step(dt, listens ? shown * keep.face * (i.tier === 'none' ? 0.6 : 1) : 0, keep.face < 1 ? K.spring.away.hz : share);
    const hit = p.hit.step(dt, this.hitS < 0.14 ? this.hitSize : 0, 2.6), rise = p.rise.step(dt, this.riseS < 0.7 ? this.riseSize : 0, 1.3), end = p.end.step(dt, this.endS >= 0 && this.endS < K.song.endLookS ? 1 : 0, 0.7);
    this.pickLean();
    const lean = this.lean.map((part, n) => part.step(dt, this.leaning[n]!, 0.35)) as [number, number, number];
    // Without a beat to stand on (pads, a slow song) only the quiet sway is left of it.
    const drive = this.song.drive, quiet = Math.max(this.song.quiet, playing ? 1 - lock : 0);
    const now = this.moves.frame(dt, { beat: this.clock.shown, beatS: this.clock.paceS, drive, quiet, hit: hit * lock, end, body: body * size * Math.max(lock, 0.45), head: head * size * Math.max(lock, 0.45),
      size: big, slow: temper.slow, quick: temper.quick, lean, shape: this.shape });
    // The end: her body has stopped, her head hangs a moment and comes up again by the springs.
    this.out = now; this.endNod = 0.5 * K.body.headPitch * end * face;
    const beat = Math.cos(2 * Math.PI * this.clock.shown) * lock * body * Math.min(1.2, big) * (0.4 + 0.6 * drive) * (1 - this.song.quiet);
    // A ballad with one soft kick a bar gives no beat to stand on, but its chorus is still a chorus: a little of it on her face.
    this.faces.frame(dt, { drive: drive * Math.max(0.78, lock), quiet: this.song.quiet, rise, hit, endS: this.endS, share: face, temper, pulse: beat + 0.8 * hit * body });
    const ended = this.ending && this.endS >= K.song.endLookS && this.faces.now.atYou > 0.05;
    if (ended || this.endS < 0) this.ending = false;
    return { ended };
  }
  private endNod = 0;
  private out: BodyMove = this.moves.now;

  /** Every two bars she leans on another way of moving (side to side, down, a twist): never the same bar for ever, and never a switch. */
  private pickLean(): void {
    const phrase = Math.floor(this.clock.shown / 8);
    if (phrase === this.phrase) return;
    this.phrase = phrase;
    const v = MUSIC_BODY_KNOBS.vary, most = Math.floor(this.random.next() * 3);
    this.leaning = [0, 1, 2].map(n => 1 + v * ((n === most ? 1 : -0.45) + 0.3 * (this.random.next() - 0.5))) as [number, number, number];
  }

  get move(): Readonly<BodyMove> { return this.out; }
  /** What the end of a song adds to her head (rad, chin down). */
  get bow(): number { return this.endNod; }
  get face(): Readonly<MusicFace> { return this.faces.now; }
  get still(): boolean { return this.moves.still && this.faces.still && this.endNod === 0; }
  /** 0..1: how much of it is on her (what she is told she does follows this). */
  get shownShare(): number { return Math.min(1, Math.max(this.parts.body.x, 0.8 * this.parts.head.x)) * Math.max(this.parts.lock.x, 0.45); }

  getState() {
    const r = (x: number) => Math.round(x * 100) / 100;
    return { beatS: r(this.clock.beatS), beat: r(this.clock.shown), lock: r(this.parts.lock.x), drive: r(this.song.drive), quiet: r(this.song.quiet), hit: r(this.parts.hit.x), rise: r(this.parts.rise.x),
      endS: r(this.endS), body: r(this.parts.body.x), head: r(this.parts.head.x), face: r(this.parts.face.x), lids: r(this.faces.now.lids), atYou: r(this.faces.now.atYou) };
  }

  /** Hard cut (hidden, another model): nothing is on screen. */
  reset(): void {
    this.clock.reset(); this.song.reset(); this.moves.reset(); this.faces.reset(); this.shape = EVEN; this.offset = this.heardAt = this.phrase = Number.NaN;
    for (const part of [...Object.values(this.parts), ...this.lean]) part.zero();
    this.leaning = [1, 1, 1]; this.hitS = this.riseS = Infinity; this.endS = -1; this.ending = false; this.endNod = 0;
  }
}
