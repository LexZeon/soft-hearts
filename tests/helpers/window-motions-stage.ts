// A small window's WindowMotions on the shipped Gene, with a host whose clip requests never come back (only whether they were asked and
// what was answered counts). Round 3D (Codex T-1961, T-1962): the order of her replies per character and conversation.
import { HER_ACTION_CUE_MS, type HerActionOutcome } from '../../shared/actions/her-actions';
import type { MoodView } from '../../shared/mood';
import { StageModelProfile } from '../../src/stage/model-profile';
import { NO_MOTION_BLOCKS } from '../../src/unbound/window-mode/window-face-rig';
import { WindowMotions, type WindowMotionEnv } from '../../src/unbound/window-mode/window-motions';
import { windowGene } from './unbound-window';
import { faceView } from './window-face-fixture';

/** Her mood view in character `characterId`, mood token `token`, conversation `conversation` (none: as an older host sends it). */
export const moodView = (characterId: string, token: string, conversation?: string): MoodView =>
  ({ ...faceView({ primary: 'calm', companion: null, characterId, token }), ...(conversation ? { conversation } : {}) });

export interface MotionsStage {
  motions: WindowMotions;
  /** What the window answered, in order. */
  reports: HerActionOutcome[];
  /** The cue ids whose clip the window asked the host for. */
  asked: string[];
  /** What the window is like now (typing, shown …): a test writes it. */
  env: WindowMotionEnv;
  /** Drawn frames, at 60 a second. */
  frames(count: number): void;
  /** A new mood view reaches the window. */
  mood(next: MoodView): void;
  /** A hello-wave cue of reply `turn` reaches the window (a microtask or two later its request is made, or it is answered). */
  wave(id: string, turn: string): Promise<void>;
  close(): void;
}

export async function motionsStage(first: MoodView = moodView('a', 't1', 'ka')): Promise<MotionsStage> {
  const g = await windowGene();
  const reports: HerActionOutcome[] = [], asked: string[] = [];
  const clock = 10_000;
  const env: WindowMotionEnv = { shown: true, typing: false, behaviorBlocked: false, inputBlocked: false, adjusting: false, pat: false, feeding: false,
    hover: false, pinch: false, pulled: false, asleep: false, rps: false, give: false, hands: false, speaking: false, preparing: false,
    thinking: false, view: first, blocks: NO_MOTION_BLOCKS, showing: false, reacting: false, lidsHeld: 0, blink: 0, mouthOff: false, eyesOff: false };
  const host = {
    isBehaviorModelSupported: async () => true,
    resolveHerAction: (cueId: string) => { asked.push(cueId); return new Promise(() => {}); }, // never comes back
    reportHerAction: async (outcome: HerActionOutcome) => { reports.push(outcome); },
    getBehaviorBodyPlan: async () => ({ mode: 'closed', reason: 'normal-pool-closed', cue: null } as const),
    resolveBehaviorBody: async () => { throw new Error('unused'); }, resolveBehaviorMotion: async () => { throw new Error('unused'); },
    resolveHerLifeMotion: async () => { throw new Error('unused'); }, resolveChatGesture: async () => { throw new Error('unused'); },
  };
  const motions = new WindowMotions(host as never, () => env, () => clock);
  motions.attach({ mesh: g.fixture.mesh, figure: g.figure, profile: new StageModelProfile(g.fixture.mesh, { reviewed: false }), reviewed: false,
    standard: false, retarget: null, transform: undefined });
  motions.setMood(first);
  return {
    motions, reports, asked, env,
    frames: count => { for (let i = 0; i < count; i++) { motions.frame(); g.frame(1 / 60); motions.afterBody(1 / 60); } },
    mood: next => { env.view = next; motions.setMood(next); },
    wave: async (id, turn) => {
      void motions.playHerAction({ id, action: 'hello-wave', at: clock, expiresAt: clock + HER_ACTION_CUE_MS, turn });
      for (let i = 0; i < 4; i++) await Promise.resolve();
    },
    close: () => { motions.dispose(); g.close(); },
  };
}
