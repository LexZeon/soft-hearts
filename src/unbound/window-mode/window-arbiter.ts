/**
 * I-174 item 1 (docs/claude/2026-11-21-i174-parity-fixes.md): her own small things in the companion window go through full-screen's own
 * scheduler and arbiter (shared/unbound/life/host.ts LifeHost, shared/unbound/life/arbiter.ts), played by full-screen's own player
 * (../life/player.ts). Standing design: "窗口是unbound的删减版".
 *
 * So in both: idle pauses and small moves (a weight shift, a glance at you) come on the same schedule from her mood, one at a time, with the
 * same gap between two you notice; you interacting with her (typing, waiting for her reply, her reply or reading, a click or a pat, a game, a
 * pull) makes whatever runs ease out first (the player's S5 from where every channel is) and nothing new starts until a while after you.
 * What the window never satisfies: walking somewhere (`here` is null: the place action says "还不知道她站在哪") and the peek (never claimed).
 * What the window does not read: the host's sense readings (idle seconds, pose, the program in front): signals stay 'unknown' (the page has
 * none of them; nothing new is sensed or asked for). Her mood comes from the mood view she already has.
 *
 * The player's goals are laid over the window's own (window-body.ts): the hips over one foot and the torso's lean back added, the head tilt
 * added, the smile at least this, the idle's clock rate (the pause), and how much a glance looks at you (the window's look-at-you weight).
 * Every channel moves on S5 between keys and eases back on S5 when cut: never a jump ("禁止只是不开始新的动作，不是定住").
 */
import { LifeHost, type LifePorts, type LifeLink } from '../../../shared/unbound/life/host';
import { LIFE_ACTION_IDS } from '../../../shared/unbound/life/registry';
import { BodyHoldLedger } from '../../../shared/actions';
import type { MoodReading } from '../../../shared/unbound/director';
import { herOwnThingsNow, type MoodView } from '../../../shared/mood';
import { LifePlayer } from '../life/player';
import { REST_TARGETS, type BodySense, type PoseTargets } from '../motion/generator';

/** What the window knows each second about you and her (the arbiter's interaction inputs; the rest are never true here). */
export interface WindowArbiterSituation {
  shown: boolean;
  typing: boolean;
  /** Your message is out and her reply has not started yet (her thinking look). */
  waiting: boolean;
  /** Her voice is sounding (a reply, a line of hers). */
  speaking: boolean;
  /** A game, an offer or her reach for your hand (I-279: read into her body's ledger here as one that holds her arms: the table's game row). */
  playing: boolean;
  view: MoodView | null;
}

/** The goals laid over the window's own this frame. */
export interface WindowLifeOverlay {
  lateral: number; torsoRoll: number; neckRoll: number; headRoll: number; smile: number;
  /** How much she looks at you (a glance): the window's look-at-you weight, 0..1. */
  look: number;
  /** Her idle's clock rate (1 = as it plays; the pause brings it to 0 and back). */
  rate: number;
  /** T-790 prototype (window-listening.ts): she leans in to listen (rad: the upper body forward, the head back by 0.7 of it); absent: 0. */
  lean?: number;
  /**
   * The listening is in its answering phase (she speaks to the user; window-listening.ts listenOver): what it holds is her hands (rate 0), her
   * small things and the lean, nothing else. The performance layer reads this to yield only those channels (window-liveliness.ts).
   */
  answering?: boolean;
  /** The listening is over and its lean is only on its way back: nobody is talking to her now (her stance reads this, window-liveliness.ts). */
  lettingGo?: boolean;
  /** Your first key to her, or your voice just now (graded listening's glance: no lean yet): she is no longer by herself (window-caught-looking.ts). */
  heard?: boolean;
}
export const NO_LIFE_OVERLAY: Readonly<WindowLifeOverlay> = Object.freeze({ lateral: 0, torsoRoll: 0, neckRoll: 0, headRoll: 0, smile: 0, look: 0, rate: 1 });

/**
 * Her mood numbers from the mood view (shared/mood/manner.ts): D O E N C as they stand, so a card's high or low baseline goes on showing in her
 * small things, and her sleep pressure, boredom and longing from where the view keeps them (null without a view).
 */
export const moodReadingOf = (view: MoodView | null): MoodReading | null => herOwnThingsNow(view);

export interface WindowArbiterOptions {
  clock?: () => number;
  random?: () => number;
  /** A repeating timer (the stage's one-second beat); tests pass their own. */
  every?: (ms: number, run: () => void) => () => void;
  /** A quick move of her idle is under way (the pause waits for it). */
  quickBusy?: () => boolean;
}

/** I-279: her body's ledger in the small window (her walks hold it; asleep and what you play with her are read in). */
function windowBody(asleep: () => boolean, playing: () => boolean): BodyHoldLedger {
  const body = new BodyHoldLedger();
  body.probe('sleep', asleep); body.probe('game', playing);
  return body;
}

/** This many beats in a row without a drawn frame of her: nobody sees her (hidden, minimized, covered, no size, no model). */
const UNSEEN_BEATS = 2;

export class WindowArbiter {
  readonly host: LifeHost;
  readonly player: LifePlayer;
  private situationNow: WindowArbiterSituation = { shown: false, typing: false, waiting: false, speaking: false, playing: false, view: null };
  private captured: PoseTargets | null = null;
  private stop: (() => void) | null = null;
  private wasReplying = false;
  /** A frame of her was drawn since the last beat, and how many beats in a row had none. */
  private drawn = false;
  private unseen = 0;

  constructor(options: WindowArbiterOptions = {}) {
    const clock = options.clock ?? Date.now, random = options.random ?? Math.random;
    const every = options.every ?? ((ms: number, run: () => void) => { const timer = setInterval(run, ms); return () => clearInterval(timer); });
    const s = () => this.situationNow;
    const ports: LifePorts = {
      clock, random, readings: () => ({}), asleep: () => s().view?.fatigue?.sleeping === true, inCall: () => false,
      waiting: () => s().waiting, typing: () => s().typing, readingAloud: () => s().speaking, body: windowBody(() => s().view?.fatigue?.sleeping === true, () => s().playing),
      mood: () => moodReadingOf(s().view), lastInteractionAt: () => s().view?.snapshot?.lastInteractionAt ?? null, answered: () => false, every,
    };
    const link: LifeLink = {
      shown: () => s().shown, fullscreen: () => false, out: () => false, send: command => this.player.command(command),
      here: () => null, toWorld: () => null, arrived: () => {}, peekActive: () => false, interruptPeek: () => {}, changed: () => {},
    };
    this.host = new LifeHost(ports, link);
    this.player = new LifePlayer(LIFE_ACTION_IDS, report => this.host.report(report), options.quickBusy ?? (() => false));
    this.everyPort = every;
  }
  private readonly everyPort: (ms: number, run: () => void) => () => void;

  /** Start the one-second beat (the stage made a model and is drawing); idempotent. */
  start(): void { this.stop ??= this.everyPort(1_000, () => this.beat()); }
  /**
   * The page's own frames stop while she is hidden, so nothing tells the scheduler; it asks for a frame itself. A beat without one starts
   * nothing. After a few the beat stops (the next drawn frame starts it again) and what was under way eases out from where it is on the
   * first frames she is seen again: no small move that was due while she was away is played late.
   */
  private beat(): void {
    if (this.drawn) { this.drawn = false; this.unseen = 0; this.host.tick(); return; }
    if (++this.unseen < UNSEEN_BEATS) return;
    this.unseen = 0; this.halt(); this.player.yieldNow();
  }
  /** Stop the beat and forget what ran (the stage went away or its model did); what plays eases out by the player's own rule. */
  halt(): void { this.stop?.(); this.stop = null; this.host.stop(); }

  /** What the window knows now (every frame is fine: the host reads it once a second). */
  situation(next: WindowArbiterSituation): void {
    this.situationNow = next;
    // Her reply's tail counts as you two still talking (the host's replyTailMs), from when her voice stops.
    if (next.speaking !== this.wasReplying) { this.host.chat(next.speaking ? 'delta' : 'done'); this.wasReplying = next.speaking; }
  }
  /** You clicked or patted her. */
  touched(): void { this.host.touched(); }
  /** A pull began or ended (she never walks along here). */
  pulled(phase: 'start' | 'end'): void { this.host.pulled(phase); }
  /** A game, an offer or her reach started: what she does eases out now. */
  yieldNow(): void { this.player.yieldNow(); }

  /**
   * One frame: the player's goals, read as the window's overlay. `suppressed`: something with priority has her whole body (her sleep, a pull,
   * the camera being adjusted): nothing is written, her own action eases out unseen.
   */
  frame(dt: number, body: { sense: BodySense | null; heightM: number }, suppressed: boolean): WindowLifeOverlay {
    this.captured = null; this.drawn = true;
    const capture = { sense: null as BodySense | null, setPoseTargets: (targets: PoseTargets) => { this.captured = targets; } };
    this.player.frame(dt, { lens: { camera: { x: 0, y: 0, z: 0 }, axis: { x: 0, y: 0, z: -1 } } }, capture,
      { walking: false, moving: false, heightM: body.heightM, placement: { xM: 0, depthM: 0 } }, suppressed);
    const t = this.captured as PoseTargets | null;
    const look = this.player.lookNow;
    if (!t || t === REST_TARGETS) return { ...NO_LIFE_OVERLAY, rate: this.player.idleRate, look };
    return { lateral: t.pelvis.lateral, torsoRoll: t.torso.roll, neckRoll: t.neck.roll, headRoll: t.head.roll, smile: t.face.smile, look, rate: this.player.idleRate };
  }

  get active(): boolean { return this.player.active; }
}

/** The overlay laid over the window's own goals (window-body.ts): added offsets, the smile at least this. Pure. */
export function withLifeOverlay(targets: PoseTargets, life: WindowLifeOverlay | null | undefined): PoseTargets {
  const lean = life?.lean ?? 0;
  if (!life || (life.lateral === 0 && life.torsoRoll === 0 && life.neckRoll === 0 && life.headRoll === 0 && life.smile === 0 && lean === 0)) return targets;
  return { ...targets, pelvis: { ...targets.pelvis, lateral: targets.pelvis.lateral + life.lateral },
    torso: { ...targets.torso, ...(lean ? { pitch: targets.torso.pitch + lean } : {}), roll: targets.torso.roll + life.torsoRoll }, neck: { ...targets.neck, roll: targets.neck.roll + life.neckRoll },
    head: { ...targets.head, ...(lean ? { pitch: targets.head.pitch - 0.7 * lean } : {}), roll: targets.head.roll + life.headRoll }, face: { ...targets.face, smile: Math.max(targets.face.smile, life.smile) } };
}
