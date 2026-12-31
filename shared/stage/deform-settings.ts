/**
 * The soft layer's settings (I-238 + I-256, src/stage/deform/README.md; 11-30: "变形器也要有设置页面"): one set for the app, stored by the host
 * (electron/stage/deform-settings-store.ts, deform-settings.json), validated here on every way in, broadcast to the windows that show her with
 * the physics switches. The settings page (to come) and the physics lab read and write this same one; the lab's expert knobs per model
 * (deform-tuning.ts) lie on top. Absent or unreadable: everything off, in every channel.
 */
import { BOX_AMOUNT, BOX_BREATH, BOX_FOLLOW, EYES_AMOUNT, DEFORM_BOUNDS, DEFORM_FEELS, DEFORM_TOOLS, FEELS, PRESS_AMOUNT, PRESS_SPREAD, PUFF_AMOUNT, SPOT_AMOUNT, SPOT_AMOUNTS, SPOT_CLOTH, SWAY_AMOUNT, SWAY_DRIFT, SWAY_FOLLOW, defaultDeformTuning, normalizeDeformKnobs, normalizeDeformTuning, type DeformFeel, type DeformKnobs, type DeformToolName, type DeformTuning } from './deform-tuning';

export interface GrabSettings {
  enabled: boolean;
  /** How it feels in the hand: the springs (and, when a feel is chosen without an amount, how far it goes). */
  feel: DeformFeel;
  /** The most her cheek may be pulled, a share of her head's width. */
  amount: number;
  /** 0 slow and heavy .. 1 quick: how fast it springs back. */
  rebound: number;
}
/** The piece of her that is pulled (the feel is the pinch's, one hand: its springs, and another feel brings this its own amount too). */
export interface SpotSettings {
  enabled: boolean;
  /** The most it goes with the hand before her bones take over, a share of her head's width. */
  amount: number;
  /** 0 slow and heavy .. 1 quick: how fast it springs back. */
  rebound: number;
}
export interface PuffSettings {
  /** Off until the user turns it on (the other tool, the pinch, is on by default once the layer is). */
  enabled: boolean;
  /** How far a full puff goes, a share of her head's width. */
  amount: number;
}
/** Her head and upper body have a little flesh: they follow a moment later, her breath shows, her mood has a little shape. Off until the user turns it on. */
export interface BoxSettings {
  enabled: boolean;
  /** 0..1: how much of it (1: the most it may do, under 3% of her head's width). */
  amount: number;
  /** 0..1: how much her breath shows. */
  breath: number;
}
/** When a full-screen kiss brings her face to the screen, she comes a little closer and her face presses flat on it. Off until the user turns it on. */
export interface PressSettings {
  enabled: boolean;
  /** How much closer she comes, and so how deep her face is pressed flat, a share of her head's width. */
  amount: number;
}
/** Up close her eyes are a little more alive: the highlight follows the eyeball later, trembles a little when she is sad, and the pupil draws in when she is surprised. Off until the user turns it on. */
export interface EyesSettings {
  enabled: boolean;
  /** 0..1: how much of it (0.5: the usual; 1: twice that, still very small). */
  amount: number;
}
/** Hair no physics bone carries trails her head a moment and swings back. Off until the user turns it on. */
export interface SwaySettings {
  enabled: boolean;
  /** 0..1: how much of the small limit it may use (1: all of it). */
  amount: number;
  /** 0 slow and loose .. 1 quick: how fast the tips come back. */
  rebound: number;
}
export interface DeformSettings {
  version: 1;
  /** The one switch. */
  enabled: boolean;
  /** 0 firm .. 1 soft: every tool's amount a little less or more (0.5: as set). */
  softness: number;
  tools: { grab: GrabSettings; puff: PuffSettings; spot: SpotSettings; box: BoxSettings; press: PressSettings; eyes: EyesSettings; sway: SwaySettings };
}

/** Why a tool cannot be used on a model: closed words, the page has the sentences. */
export const DEFORM_REASONS = ['no-head', 'no-cheeks', 'no-place', 'no-eyes', 'no-loose-hair'] as const; // the puff needs the same parts as the grab; the eyes need two eye bones and highlights; 'no-loose-hair': every hair point is carried by physics (or no hair was found)
export type DeformReason = typeof DEFORM_REASONS[number];
/** A tool at run time, for the settings page: usable on this model or why not, and what it costs a frame now (ms, CPU). */
export interface DeformToolStatus { readonly tool: DeformToolName; readonly usable: boolean; readonly reason: DeformReason | null; readonly ms: number }

export function defaultDeformSettings(): DeformSettings {
  return { version: 1, enabled: false, softness: 0.5, tools: { grab: { enabled: true, feel: 'real', amount: FEELS.real.amount, rebound: 0.5 }, puff: { enabled: false, amount: PUFF_AMOUNT }, spot: { enabled: false, amount: SPOT_AMOUNT, rebound: 0.5 }, box: { enabled: false, amount: BOX_AMOUNT, breath: BOX_BREATH }, press: { enabled: false, amount: PRESS_AMOUNT }, eyes: { enabled: false, amount: EYES_AMOUNT }, sway: { enabled: false, amount: SWAY_AMOUNT, rebound: 0.5 } } };
}

function own(value: unknown, key: string): unknown {
  return value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined;
}
const clamp = (value: unknown, min: number, max: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/** Validates and clamps a saved value or a partial update; what is missing keeps `previous`, then the defaults; another version is the defaults. */
export function normalizeDeformSettings(input: unknown, previous?: DeformSettings | null): DeformSettings {
  const base = previous ? normalizeDeformSettings(previous) : defaultDeformSettings(), version = own(input, 'version');
  if (version !== undefined && version !== 1) return base;
  const flag = (value: unknown, fallback: boolean) => typeof value === 'boolean' ? value : fallback;
  const grab = own(own(input, 'tools'), 'grab'), puff = own(own(input, 'tools'), 'puff'), b = DEFORM_BOUNDS.grab, spot = own(own(input, 'tools'), 'spot'), s = DEFORM_BOUNDS.spot, was = base.tools.spot;
  const box = own(own(input, 'tools'), 'box'), x = DEFORM_BOUNDS.box, had = base.tools.box;
  const sway = own(own(input, 'tools'), 'sway'), w = DEFORM_BOUNDS.sway, swayWas = base.tools.sway;
  const asked = own(grab, 'feel'), feel = DEFORM_FEELS.find(f => f === asked) ?? base.tools.grab.feel;
  const amount = feel !== base.tools.grab.feel ? FEELS[feel].amount : base.tools.grab.amount, piece = feel !== base.tools.grab.feel ? SPOT_AMOUNTS[feel] : was.amount; // another feel brings its own amount, unless one is given
  return { version: 1, enabled: flag(own(input, 'enabled'), base.enabled), softness: clamp(own(input, 'softness'), 0, 1, base.softness),
    tools: { grab: { enabled: flag(own(grab, 'enabled'), base.tools.grab.enabled), feel, amount: clamp(own(grab, 'amount'), b.amount[0], b.amount[1], amount),
      rebound: clamp(own(grab, 'rebound'), 0, 1, base.tools.grab.rebound) },
    puff: { enabled: flag(own(puff, 'enabled'), base.tools.puff.enabled), amount: clamp(own(puff, 'amount'), DEFORM_BOUNDS.puff.amount[0], DEFORM_BOUNDS.puff.amount[1], base.tools.puff.amount) },
    spot: { enabled: flag(own(spot, 'enabled'), was.enabled), amount: clamp(own(spot, 'amount'), s.amount[0], s.amount[1], piece), rebound: clamp(own(spot, 'rebound'), 0, 1, was.rebound) },
    box: { enabled: flag(own(box, 'enabled'), had.enabled), amount: clamp(own(box, 'amount'), x.amount[0], x.amount[1], had.amount), breath: clamp(own(box, 'breath'), x.breath[0], x.breath[1], had.breath) },
    press: pressSettings(own(own(input, 'tools'), 'press'), base.tools.press, flag),
    eyes: { enabled: flag(own(own(own(input, 'tools'), 'eyes'), 'enabled'), base.tools.eyes.enabled), amount: clamp(own(own(own(input, 'tools'), 'eyes'), 'amount'), DEFORM_BOUNDS.eyes.amount[0], DEFORM_BOUNDS.eyes.amount[1], base.tools.eyes.amount) },
    sway: { enabled: flag(own(sway, 'enabled'), swayWas.enabled), amount: clamp(own(sway, 'amount'), w.amount[0], w.amount[1], swayWas.amount), rebound: clamp(own(sway, 'rebound'), 0, 1, swayWas.rebound) } } };
}
function pressSettings(press: unknown, had: PressSettings, flag: (value: unknown, fallback: boolean) => boolean): PressSettings {
  const p = DEFORM_BOUNDS.press;
  return { enabled: flag(own(press, 'enabled'), had.enabled), amount: clamp(own(press, 'amount'), p.amount[0], p.amount[1], had.amount) };
}

/** Nothing of the soft layer is on. */
export function deformOff(settings: DeformSettings | null | undefined): boolean {
  return !settings || settings.enabled !== true || !DEFORM_TOOLS.some(tool => settings.tools[tool]?.enabled);
}

/** The app's settings with this model's expert knobs on top: what the layer takes (bounded once more). */
export function resolveDeform(settings: DeformSettings | null | undefined, tuning?: DeformTuning | null): DeformKnobs {
  const s = settings ? normalizeDeformSettings(settings) : defaultDeformSettings(), t = tuning ? normalizeDeformTuning(tuning) : defaultDeformTuning();
  const { grab, puff, spot, box, press, eyes, sway } = s.tools, feel = FEELS[grab.feel], soft = 2 ** (1.2 * (s.softness - 0.5)), back = (rebound: number) => feel.release.hz * 2 ** (1.4 * (rebound - 0.5));
  return normalizeDeformKnobs({ enabled: s.enabled, grab: { enabled: grab.enabled, amount: grab.amount * soft * t.grab.amountScale, reach: t.grab.reachScale,
    hold: { hz: feel.hold.hz * t.grab.hold.hzScale, damping: feel.hold.damping * t.grab.hold.dampingScale },
    release: { hz: back(grab.rebound) * t.grab.release.hzScale, damping: feel.release.damping * t.grab.release.dampingScale } },
    puff: { enabled: puff.enabled, amount: puff.amount * soft * t.puff.amountScale },
    spot: { enabled: spot.enabled, amount: spot.amount * soft * t.spot.amountScale, cloth: SPOT_CLOTH * t.spot.clothScale, reach: t.spot.reachScale, press: t.spot.pressScale,
    hold: { hz: feel.hold.hz * t.spot.hold.hzScale, damping: feel.hold.damping * t.spot.hold.dampingScale },
    release: { hz: back(spot.rebound) * t.spot.release.hzScale, damping: feel.release.damping * t.spot.release.dampingScale } },
    box: { enabled: box.enabled, amount: box.amount * soft * t.box.amountScale, breath: box.breath * t.box.breathScale, mood: t.box.moodScale,
      follow: { hz: BOX_FOLLOW.hz * t.box.follow.hzScale, damping: BOX_FOLLOW.damping * t.box.follow.dampingScale } },
    press: { enabled: press.enabled, amount: press.amount * soft * t.press.amountScale, spread: PRESS_SPREAD * t.press.spreadScale },
    eyes: { enabled: eyes.enabled, amount: eyes.amount * soft * t.eyes.amountScale, lag: t.eyes.lagScale, shiver: t.eyes.shiverScale, pupil: t.eyes.pupilScale },
    sway: { enabled: sway.enabled, amount: sway.amount * soft * t.sway.amountScale, drift: SWAY_DRIFT * t.sway.driftScale,
      follow: { hz: SWAY_FOLLOW.hz * 2 ** (1.2 * (sway.rebound - 0.5)) * t.sway.follow.hzScale, damping: SWAY_FOLLOW.damping * t.sway.follow.dampingScale } } });
}
