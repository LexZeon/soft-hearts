/**
 * Unbound's idle under everything else (the StayStill model, bundled-idle.ts).
 *
 * Before this, while nothing drove her the Unbound window showed the companion's stand motion and breath only (the director and her acts
 * hand the figure REST targets when they finish). Now the learned idle is laid under whatever drives her, by priority and never
 * cut:
 *   - The director (peek, the opening beat before she speaks) and her own acts keep writing their targets as before, through
 *     `wrap(figure)`; this layer remembers the last ones and adds the idle on top with a weight.
 *   - The weight is a critically damped spring toward 1 while she just stands (`idleWanted`) and toward 0 while anything else
 *     drives her, walks, turns, settles her feet or stands on one foot: it starts and ends with zero speed, a reversal half way is
 *     smooth, and the intent layer's springs filter the sum again. Nothing is ever switched in one frame.
 *   - The idle's own clock keeps running at weight 0, so it fades back in from a moving state, not from a restart.
 * Without an idle yet (the files still loading) the owner's targets pass through exactly as before. The desktop companion does not use this.
 */
import { REST_TARGETS, type BodySense, type PoseTargets } from './generator';
import { idleWeights, layerIdle, type LearnedIdle } from './learned-idle';
import { underIdle } from '../eyes-against';
import { TalkCalm } from '../../../shared/stage';
import { IdleCharacter, type IdleStyle } from './idle-character';
import { idleHeadScale } from '../../../shared/behaviors/part-mix/lids-head';

/** What the director and her acts drive (UnboundFigure): the members they already use. */
export interface IdleBody { readonly sense: BodySense | null; setPoseTargets(targets: PoseTargets): void; readonly intentIdle: boolean }

/** How fast the idle comes in after something else let go, and goes when something takes over (s, roughly 10–90 %). */
export const UNBOUND_IDLE_FADE = Object.freeze({ inS: 2.5, outS: 0.6 });
/**
 * The seed her idle restarts from while it is held (UnboundIdleLayer.hold): the developer test command 「测试：待机定格」 for the real-shots
 * tool (scripts/model-shots/, docs/claude/2026-12-08-vrm-real-shots.md), so every model stands in the same idle pose.
 */
export const IDLE_HOLD_SEED = 1;

/** What IdleHold drives: the shown model's idle layer. */
export type IdleHoldLayer = Pick<UnboundIdleLayer, 'hold' | 'holding' | 'weight' | 'source'>;

/**
 * 「测试：待机定格」 holds her whole stance, not only the idle (docs/claude/2026-12-08-vrm-real-shots.md 「待机定格：整个站定」): while it is in
 * effect these layers of hers stand still too, so her head and upper body stop at the same place on every model. Each name is one place
 * the stand-still weight (IdleHold.frame) is laid on; the window's frame (window-mode/window-liveliness.ts, window-stand-still.ts) does it.
 * What she is asked to do (the test commands' actions, speech, a touch, a pinch, her mood's face, blinks) is not held.
 */
export const STAND_STILL_LAYERS = Object.freeze(['idle', 'stand', 'weight-shift', 'breath', 'procedural-life', 'head-rhythm', 'own-life', 'mood-look'] as const);
/** How fast the rest of her stance comes to a stop when 待机定格 takes effect, and back when it lets go (s, roughly 10–90 %). */
export const STAND_STILL_EASE_S = 0.8;

/**
 * 「测试：待机定格」 for one stage (C-489: all of it here, so it is tested; the stage only forwards, window-stage-inputs.ts and
 * window-stage.ts): on only with developer mode; let go when her mood view no longer says developer mode; carried to each newly loaded
 * model's idle layer; and readable (`readout`, the developer canvas readout `idleHold` the real-shots tool polls, since the test
 * command's note cannot know what the windows did). Her mood scope is lost when another model, character or context comes in (the
 * real-shots run of 2026-12-08 found the hold did not carry because of it): developer mode is then unknown until the next view, so the
 * hold waits (her own idle runs) and comes back with a view in developer mode, or ends with one without.
 * While it is in effect (`still`), her whole stance stands still too: `frame` eases the stand-still weight the window's frame lays on the
 * layers of STAND_STILL_LAYERS, and `readoutStill` is what the canvas shows (the tool waits for stillWeight 1).
 */
export class IdleHold {
  private on = false;
  /** Asked, but her mood scope was lost: developer mode is unknown until the next view; her own idle runs meanwhile. */
  private waiting = false;
  private layer: IdleHoldLayer | null = null;
  /**
   * Asked on or off; on only with developer mode. `developerKnown` false: her mood scope is lost, so developer mode is unknown until the
   * next view: asking for a hold then keeps waiting for that view instead of cancelling the wait (C-491: a second 待机定格 in that gap
   * used to end it, and the view that came later could not bring it back). True: it is as asked (held now, or waiting for the view).
   */
  set(on: boolean, developer: boolean, developerKnown = true): boolean {
    if (on && !developerKnown) { if (!this.waiting) { this.on = true; this.waiting = true; this.layer?.hold(null); } return true; }
    this.on = on && developer; this.waiting = false; this.layer?.hold(this.seed); return this.on === on;
  }
  /** Her mood view changed: without developer mode a hold lets go; with it, a hold that waited on a lost scope comes back. */
  view(developer: boolean): void {
    if (!this.on) return;
    if (!developer) { this.on = false; this.waiting = false; this.layer?.hold(null); return; }
    if (this.waiting) { this.waiting = false; this.layer?.hold(this.seed); }
  }
  /** Her mood scope is lost (another model, character or context): a hold waits for the next view (`view`). */
  lost(): void { if (!this.on || this.waiting) return; this.waiting = true; this.layer?.hold(null); }
  /** A newly loaded model's idle layer (the previous one is dropped): held as the stage is. */
  attach(layer: IdleHoldLayer | null): void { this.layer = layer; layer?.hold(this.seed); }
  /** The seed a body's idle is held on (UnboundIdleLayer.hold), null: her own idle. */
  get seed(): number | null { return this.on && !this.waiting ? IDLE_HOLD_SEED : null; }
  /** Asked; the shown model's layer holding; its weight (3 decimals) and source. Numbers and closed words only. */
  readout(): { asked: boolean; holding: boolean; weight: number; source: string | null } {
    const layer = this.layer;
    return { asked: this.on, holding: layer?.holding === true, weight: layer ? Math.round(layer.weight * 1000) / 1000 : 0, source: layer?.source ?? null };
  }

  // ---- the whole stance (STAND_STILL_LAYERS) ------------------------------------------------------------------------------------
  private stillW = 0;
  private stillV = 0;
  /** In effect (held now, not waiting on a lost scope): the rest of her stance stands still too. Developer mode only, as the hold. */
  get still(): boolean { return this.seed !== null; }
  /** The stand-still weight now (0..1): exactly 0 while it is not in effect and has eased out, exactly 1 once it has eased in. */
  get stillWeight(): number { return this.stillW; }
  /**
   * Once a frame (the stage, before her frame): the stand-still weight eased toward `still` by a critically damped spring stepped exactly
   * (any frame rate gives the same curve; it starts and ends with zero speed, so nothing she shows is cut), snapped to 0 or 1 at the end.
   */
  frame(dt: number): number {
    const goal = this.still ? 1 : 0, step = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
    if (this.stillW === goal && this.stillV === 0) return this.stillW;
    if (step > 0) {
      const omega = OMEGA_PER_RISE / STAND_STILL_EASE_S, x0 = this.stillW - goal, j = this.stillV + omega * x0, e = Math.exp(-omega * step);
      this.stillW = goal + (x0 + j * step) * e;
      this.stillV = (this.stillV - omega * j * step) * e;
      if (Math.abs(this.stillW - goal) < 1e-4 && Math.abs(this.stillV) < 1e-3) { this.stillW = goal; this.stillV = 0; }
      this.stillW = Math.min(1, Math.max(0, this.stillW));
    }
    return this.stillW;
  }
  /**
   * readout() and the stand-still, what the canvas shows: in effect; its weight (3 decimals; 1 = all of it); the layers held (only while
   * it is in effect, C-493); `releasing`: let go, the weight still easing out; `settled` (C-493, what the real-shots tool can wait for):
   * in effect, the stand-still weight exactly 1 and the idle layer's own weight at 1 too (on a newly loaded model it fades in from 0;
   * IDLE_SETTLED: it reads 1.000 in the readout).
   */
  readoutStill(): ReturnType<IdleHold['readout']> & { still: boolean; stillWeight: number; stilled: string[]; releasing: boolean; settled: boolean } {
    const layer = this.layer;
    return { ...this.readout(), still: this.still, stillWeight: Math.round(this.stillW * 1000) / 1000, stilled: this.still ? [...STAND_STILL_LAYERS] : [],
      releasing: !this.still && this.stillW > 0, settled: this.still && this.stillW === 1 && !!layer && layer.weight >= IDLE_SETTLED };
  }
}
/** The idle layer's weight that counts as all of it for IdleHold's `settled` (its spring nears 1 without snapping; this reads 1.000). */
const IDLE_SETTLED = 0.9995;
/** A critically damped spring rises 10–90 % in about 3.36 / ω. */
const OMEGA_PER_RISE = 3.36;

/** Whether the idle should play now: she stands on both feet and nothing else drives her body. */
export function idleWanted(state: { performing: boolean; walking: boolean; moving: boolean; stance: string }): boolean {
  return !state.performing && !state.walking && !state.moving && (state.stance === 'both' || state.stance === 'holding');
}

export class UnboundIdleLayer {
  private idle: LearnedIdle | null = null;
  private body: IdleBody | null = null;
  private proxy: IdleBody | null = null;
  private owner: PoseTargets = { ...REST_TARGETS };
  private dirty = false;
  private layered = false;
  private w = 0;
  private v = 0;
  private generation = 0;
  /** The last sample (held while the idle's clock stands still). */
  private held: PoseTargets | null = null;
  /** The idle's own liveliness while an owner sets another (I-292); null: nobody does. */
  private livelyWas: number | null = null;
  /** Held (developer test command): the idle restarted from this seed and its clock stands at its first sample; null: her own idle. */
  private holdSeed: number | null = null;
  /** I-170: while you talk, the idle's own head and neck calm (the owners' targets say `talking`); eased, any frame rate. */
  private readonly calm = new TalkCalm();
  /** I-302: her character's size and pace of the idle (null: the idle as the model makes it). Eased; idle-character.ts. */
  readonly character = new IdleCharacter();
  setCharacter(style: IdleStyle | null): void { this.character.set(style); }
  /** How much of the idle's head motion is laid on now (I-170; 1 when nobody talks). */
  get headCalm(): number { return this.calm.value; }
  /** The source shown ('model+events', 'procedural'; null until the files are read). */
  get source(): string | null { return this.idle?.id ?? null; }
  get learned(): boolean { return this.idle?.learned ?? false; }
  /** How much of the idle is laid on now (0..1). */
  get weight(): number { return Math.min(1, Math.max(0, this.w)); }
  /** The idle's channels on the last frame (for measurements; null without an idle). */
  get channels(): Float32Array | null { return this.idle?.generator.last ?? null; }

  /** `make` builds the idle for a body of a given height (once the data it needs is there; null: none). */
  constructor(private readonly make: (heightM: number) => Promise<LearnedIdle | null>) {}

  /** A new figure: the idle starts at weight 0 and is rebuilt for her height (her previous one is dropped). */
  attach(body: IdleBody, heightM: number): void {
    const generation = ++this.generation;
    this.body = body; this.proxy = null; this.idle = null;
    this.owner = { ...REST_TARGETS }; this.dirty = false; this.layered = false; this.w = 0; this.v = 0; this.held = null; this.livelyWas = null; this.calm.reset();
    void this.make(heightM).then(idle => { if (generation === this.generation) { this.idle = idle; if (this.holdSeed !== null) this.hold(this.holdSeed); } },
      () => { /* no idle: she stands as before */ });
  }

  /**
   * `seed`: her idle restarts from it and its clock stands still on its first sample (the same pose on every model, whenever it was
   * asked; it still fades out while something else drives her and back in to that pose). null: her own idle again, on from there.
   * "First sample" is the idle's first `frame(0)` after the reset: the 30 Hz resampler's own first output (idle-channels.ts
   * Resampled30, C-489 F8), so a change there moves the held pose too (the test compares models with each other, not with a fixed pose).
   */
  hold(seed: number | null): void {
    this.holdSeed = seed !== null && Number.isFinite(seed) ? seed : null;
    if (this.holdSeed !== null && this.idle) { this.idle.reset(this.holdSeed); this.held = null; }
  }
  get holding(): boolean { return this.holdSeed !== null; }

  /** What the director and her acts write to instead of the figure (the figure itself when it is not the attached one). */
  wrap<T extends IdleBody>(body: T): IdleBody {
    if (body !== this.body) return body;
    return this.proxy ??= {
      get sense() { return body.sense; },
      get intentIdle() { return body.intentIdle; },
      setPoseTargets: (targets: PoseTargets) => { this.owner = targets; this.dirty = true; },
    };
  }

  /** A quick move of the idle is under way (step 4: a pause waits for it to end; T-248 B1). */
  get quickBusy(): boolean { return this.holdSeed === null && (this.idle?.quickBusy?.() ?? false); } // held: its clock stands, nothing is under way (C-489 F6)

  /**
   * Once a frame, after the director and her acts, before her own frame: hands the figure this frame's targets. `rate` (step 4,
   * T-248 B1, 0..1): the idle's own clock runs at this rate (her pause slows it to 0 on a curve, holds, and speeds it up again): its
   * phase pauses, not its size; at a rate of (almost) 0 the last sample is held, the idle is not stepped at all.
   */
  frame(dt: number, wanted: boolean, rate = 1): void {
    const body = this.body;
    if (!body) return;
    const step = Math.max(0, Math.min(0.25, Number.isFinite(dt) ? dt : 0));
    if (!this.idle) { if (this.dirty) { body.setPoseTargets(this.owner); this.dirty = false; } return; }
    if (this.owner.idleActivity !== undefined) this.livelyWas ??= this.idle.activation;
    const r = this.holdSeed !== null ? 0 : Math.max(0, Math.min(1, Number.isFinite(rate) ? rate : 1));
    const lively = this.owner.idleActivity, own = r < 1e-3 && this.held ? this.held : (this.held = this.idle.frame(step * r * this.character.pace, lively));
    if (lively === undefined && this.livelyWas !== null) { this.idle.activation = this.livelyWas; this.livelyWas = null; } // I-292: nobody asks any more: its own again
    // I-292: her stance owns her weight: the idle's own hip shift stays only by this share (the owner eases it).
    this.character.frame(step, this.holdSeed !== null);
    const sway = this.owner.idleSway ?? 1, styled = this.character.sized(own);
    const sample = sway === 1 ? styled : { ...styled, pelvis: { ...styled.pelvis, lateral: styled.pelvis.lateral * sway, forward: styled.pelvis.forward * sway } };
    this.spring(wanted ? 1 : 0, step);
    const calm = this.calm.frame(step, this.owner.talking === true);
    if (this.w > 0) {
      const headScale = idleHeadScale(calm, this.owner.headHeld ?? 0) * (this.owner.idleHead ?? 1); // I-269 trims it; I-175: a nod or a tilt holds the head: her own sway yields
      const layered = layerIdle(this.owner, sample, this.weight, headScale), { w, wh } = idleWeights(this.weight, headScale);
      // Codex T-1371: the idle turns her head under whatever look the owner holds: say what it laid, and her eyes hold the look through it
      // (eyes-against.ts). Said with or without a look (DeepSeek c601 #1), so what follows it is what her bones carry when a look begins or ends.
      body.setPoseTargets({ ...layered, eyesUnder: underIdle(this.owner.eyesUnder, sample, w, wh) });
      this.layered = true; this.dirty = false;
    } else if (this.dirty || this.layered) {
      body.setPoseTargets(this.owner);
      this.layered = false; this.dirty = false;
    }
  }

  /** The weight's critically damped spring, stepped exactly (any frame rate gives the same curve). */
  private spring(goal: number, dt: number): void {
    if (dt <= 0) return;
    const omega = OMEGA_PER_RISE / (goal > this.w ? UNBOUND_IDLE_FADE.inS : UNBOUND_IDLE_FADE.outS);
    const x0 = this.w - goal, j = this.v + omega * x0, e = Math.exp(-omega * dt);
    this.w = goal + (x0 + j * dt) * e;
    this.v = (this.v - omega * j * dt) * e;
    if (goal === 0 && Math.abs(this.w) < 1e-4 && Math.abs(this.v) < 1e-3) { this.w = 0; this.v = 0; }
  }
}
