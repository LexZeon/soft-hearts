/**
 * Row 30, 聊天手势: one gesture for a reply the host granted (MoodView.gesture), both windows. With 「她说话时的手」 on (shared/behaviors/talk-moves/)
 * it is one of her own talk moves, picked here; off, the captured clip the host resolves, exactly as before. The gates are the same for both and
 * stay with window-motions.ts (`open`): a moment that is not hers drops the gesture, never queues it. Moved out of window-motions.ts (size limit).
 */
import type { AnimationClip } from 'three';
import { isChatGestureTrack } from '../../stage';
import { smoothCapturedClip } from '../../senses';
import { CHAT_GESTURE_BASE, type ChatGestureCue } from '../../../shared/actions';
import { chooseTalkMove, talkManner, talkMovesOn, TALK_CALM, type TalkMood } from '../../../shared/behaviors/talk-moves';
import { herMoodNow, liftOf, sleepyOf, type MoodView } from '../../../shared/mood';
import { loadLibraryClip } from './window-motion-load';
import type { WindowClips } from './window-clips';
import type { WindowStageHost } from './host-ports';
import type { WindowMotionEnv } from './window-motion-env';
import type { WindowMotionModel } from './window-motions';

export interface ChatGesturePorts {
  now(): number; env(): WindowMotionEnv; model(): WindowMotionModel | null; clips(): WindowClips | null; epoch(): number;
  resolve: WindowStageHost['resolveChatGesture'];
  /** Nobody else holds her now (window-motions.ts chatBlocked, a pinch, her action, the stage gone). */
  open(env: WindowMotionEnv): boolean;
  unfit(sha256: string): boolean;
}
/** How she is, as her moves read it; no view: her usual. */
export function talkMoodOf(view: MoodView | null): TalkMood {
  const now = herMoodNow(view);
  return now ? { D: liftOf(now, 'D'), O: liftOf(now, 'O'), E: liftOf(now, 'E'), N: liftOf(now, 'N'), C: liftOf(now, 'C'), sleepy: sleepyOf(now) } : TALK_CALM;
}
/** A gesture later than this after its reply is not for it any more (ms). */
const LATE_MS = 1_500;

export class WindowChatGesture {
  /** Her own way of moving (I-302), without what the cue's strength already carries; null: neutral. Set with her mood view. */
  style: { size: number; speed: number } | null = null;
  /** Which move she did last: the next one is another. */
  private last: string | null = null;
  private readonly ids = new Set<string>();
  private generation = 0;
  private readonly loaded = new Map<string, Promise<AnimationClip>>();
  constructor(private readonly ports: ChatGesturePorts, private readonly random: () => number = Math.random) {}

  /** What was on its way is not hers any more (a new context, the cue withdrawn). */
  drop(): void { this.generation++; }
  /** Another model: its clips are read again. */
  clear(): void { this.loaded.clear(); this.generation++; }

  async play(cue: ChatGestureCue, token: string): Promise<void> {
    if (this.ids.has(cue.id)) return;
    this.ids.add(cue.id);
    if (this.ids.size > 256) this.ids.delete(this.ids.values().next().value!);
    const p = this.ports, model = p.model(), clips = p.clips(), generation = ++this.generation, epoch = p.epoch();
    clips?.body?.cancel();
    const allowed = () => {
      const env = p.env(), view = env.view;
      return p.model() === model && p.clips() === clips && this.generation === generation && p.epoch() === epoch && env.shown && view?.token === token
        && view.gesture?.id === cue.id && p.now() < cue.expiresAt && p.open(env); // her action showing: dropped, not queued
    };
    if (!model || !clips || !allowed() || p.now() - cue.at > LATE_MS) return;
    if (talkMovesOn()) { this.talk(clips, cue, p.env().view); return; }
    try {
      const resource = await p.resolve(cue.id, token);
      if (!allowed()) return;
      let pending = this.loaded.get(resource.sha256);
      if (!pending) {
        pending = loadLibraryClip(resource.url, model.mesh, model.transform).then(clip => {
          // Pretrial 2026-11-03: the captured gestures' frame-to-frame jitter is low-passed once, in memory (capture-smoothing.ts).
          clip.duration = resource.durationMs / 1000; smoothCapturedClip(clip, isChatGestureTrack); return clip;
        });
        this.loaded.set(resource.sha256, pending);
        const held = pending;
        void held.catch(() => { if (this.loaded.get(resource.sha256) === held) this.loaded.delete(resource.sha256); });
      }
      const clip = await pending;
      if (!allowed() || p.now() - cue.at > LATE_MS || p.unfit(resource.sha256)) return;
      clips.chat.play({ id: cue.id, clip, strength: cue.strength });
    } catch { /* not granted or not loaded: her motion stays as it was */ }
  }

  /** Her own move for this reply: which, on which hand, how big and how quick (shared/behaviors/talk-moves/choose.ts). */
  private talk(clips: WindowClips, cue: ChatGestureCue, view: MoodView | null): void {
    const mood = talkMoodOf(view);
    const picked = chooseTalkMove(cue.intent, mood, this.last, this.random, clips.chat.moves.can);
    if (!picked) return;
    if (clips.playTalk({ id: cue.id, ...picked, manner: talkManner(mood, this.style ?? { size: 1, speed: 1 }, cue.strength / CHAT_GESTURE_BASE[cue.intent]) })) this.last = picked.move.id;
  }
}
