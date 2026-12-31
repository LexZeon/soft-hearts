/** Runs of the app's own wiring for what came to main beside I-306 (being hurt, a call's pace, a plan brought up): used by tests/mood-links.test.ts.
 * Reads as text: 'electron/wiring/voice-wiring.ts', 'electron/wiring/memory-profile-wiring.ts'. */
import ts from 'typescript';
import { UpcomingAsk } from '../../electron/memory/upcoming/ask';
import type { MoodHost } from '../../electron/mood/mood';
import { callPace } from '../../shared/behaviors/voice-call/pace';
import type { MoodView } from '../../shared/mood';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { setMoodShowOn } from '../../src/unbound/window-mode/window-mood-show';
import { WindowHeldLooks } from '../../src/unbound/window-mode/window-held-looks';
import { syntheticRig } from './window-face-fixture';
import { wiringOption } from './wiring-source';

const evaluated = <T>(expression: string, env: Record<string, unknown>): T => new Function(...Object.keys(env),
  ts.transpileModule(`return (${expression});`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText)(...Object.values(env)) as T;

/** Her pace in a call, from this mood host through the call's own `mood` port. */
export const paceIn = (mood: MoodHost) => callPace(evaluated<() => never>(wiringOption('voiceCall', 'mood'), { needs: { companion: { mood } } })());

/** Does she bring a plan of yours up now, with the memory wiring's own floor (the hour is set to the afternoon)? */
export function bringsUpPlan(view: MoodView): boolean {
  const ask = evaluated<{ hurt(): boolean }>(wiringOption('upcoming', 'ask'), { companion: { mood: { get: () => view }, userState: { current: () => null } }, needs: { innerLoopHost: { loop: { quietNow: () => ({ asleep: false }) } } } });
  const plan = { id: 'p1', what: '面试', said: '明天下午', due: 1, state: 'waiting', from: 'chat' };
  return new UpcomingAsk({ ...ask as object, hour: () => 15, asleep: () => false, userState: () => null, recording: () => true, random: () => 0,
    book: { due: () => [plan], mark: async () => 1 } } as never).askTurn('在吗') !== null;
}

/** How far her head, neck and chest are turned and lowered by her own look after four seconds (degrees). */
/** 心情看得出来 (window-mood-show.ts), switched on: the lowest and the most turned her head goes in ten seconds (degrees), and how far her shoulders come up or down. */
export function showsMood(view: MoodView): { yaw: number; pitch: number; shoulders: number } {
  setMoodShowOn(true);
  try {
    const face = new WindowFace(); face.attach(syntheticRig()); face.setMood(view); let yaw = 0, pitch = 0, shoulders = 0;
    for (let i = 0; i < 300; i++) {
      face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false }); const now = face.moodShow.state?.now; if (!now) continue;
      yaw = Math.max(yaw, Math.abs(now.yaw)); pitch = Math.max(pitch, now.pitch + now.neckPitch); shoulders = Math.max(shoulders, Math.abs(now.shoulderUp));
    }
    return { yaw: Math.round(yaw), pitch: Math.round(pitch), shoulders: Math.round(shoulders) };
  } finally { setMoodShowOn(false); }
}

export function sulks(view: MoodView): { yaw: number; pitch: number } {
  const face = new WindowFace(); face.attach(syntheticRig()); face.setMood(view);
  let turned = 0, lowered = 0;
  for (let i = 0; i < 120; i++) {
    const f = face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false });
    turned = Math.max(turned, Math.abs(f.head.yaw + (f.neck?.yaw ?? 0) + f.torso.yaw)); lowered = Math.max(lowered, f.head.pitch + (f.neck?.pitch ?? 0) + f.torso.pitch);
  }
  return { yaw: Math.round(turned * 180 / Math.PI), pitch: Math.round(lowered * 180 / Math.PI) };
}

/** I-313: you said it is done: three seconds on, how far she leans and how high her shoulders are (tenths of a degree, tenths of a thousandth of her height). */
export function worries(view: MoodView, stage: 'worried' | 'urgent' = 'urgent'): { lean: number; shoulders: number; most: number } {
  const face = new WindowFace(); face.attach(syntheticRig()); face.setMood({ ...view, worry: { id: `worry-1-${stage}`, stage, ageMs: 0, strength: 1 } } as MoodView);
  let most = 0, f = face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false });
  for (let i = 0; i < 90; i++) { f = face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false }); most = Math.max(most, f.torso.pitch); }
  return { lean: Math.round(f.torso.pitch * 1800 / Math.PI), shoulders: Math.round((f.shoulders?.up ?? 0) * 1e4), most: Math.round(most * 1800 / Math.PI) };
}

/** I-233, I-309: beside you at her own thing for ten minutes: how far aside she sits (degrees) and how many times she looks at you. */
export function keepsQuiet(view: MoodView, seconds = 600): { aside: number; looks: number } {
  const face = new WindowFace(); face.attach(syntheticRig()); face.setMood({ ...view, beside: { since: 1 }, herLife: { activity: 'daydream', since: 1, until: 9e15, source: 'rule', lookUp: null } } as MoodView);
  Object.assign(face, { held: new WindowHeldLooks(() => 0.5) }); // the same chances every run
  let aside = 0, looks = 0, was = false;
  for (let i = 0; i < seconds * 30; i++) {
    const f = face.frame(1 / 30, { shown: true, adjusting: false, voiced: false, speaking: false }), looking = face.held.quiet.state?.looking === true;
    if (i === 300) aside = Math.abs(f.head.yaw + (f.neck?.yaw ?? 0) + f.torso.yaw);
    if (looking && !was) looks++; was = looking;
  }
  return { aside: Math.round(aside * 180 / Math.PI), looks };
}
