import type { MoodParameters, MoodPhase, MoodSnapshot } from '../foundation/mood';
import type { ChatGestureCue } from '../actions';
import type { BehaviorMotionPlan } from '../actions';
import type { BodyMotionPlan } from '../actions';
import type { FatigueView } from './fatigue-runtime';
import type { UserStateView } from '../senses';
import type { RelationshipView } from '../memory';
import type { HerLifeView } from '../stage';
import type { HerNeedView } from './her-needs';
import type { PoseReactionView } from './pose-reactions';
import type { ReplyRhythmView } from '../brain';
import type { IdleGestureView, IdleGestureWhy } from '../stage';
import type { BoredomTimingWhy } from '../initiative';
import type { ReplyLingerWhy } from '../brain';
import type { WorryHush, WorryView } from '../behaviors/worried-look/worry';
import type { TouchFeedWhy } from '../behaviors/touch-feed-effect/interface';
import type { BlushWhy } from '../behaviors/blush/interface';
import type { FeedCueView, FeedCueWhy } from '../initiative';
import type { ModuleRouterWhy } from '../brain';
import type { MoodJudgeView } from '../behaviors/mood-judge/interface';
import type { PauseTalkView } from '../brain';
import type { InteractionBudgetView } from '../initiative';

export interface MoodParameterIdentity { characterId: string; token: string }
/** A retired direct contact only; it never invalidates the character/chat context. */
export interface DirectContactCancellation extends MoodParameterIdentity { sessionId: string }

/** I-309: she sits beside you at her own thing, since when. */
export interface BesideView { readonly since: number }

export interface MoodView {
  characterId: string;
  revision: number;
  token: string;
  /**
   * Round 3D (Codex T-1961): the conversation she is in, as an opaque key (electron/brain/conversation-key.ts: a hash with a salt of this run,
   * never the archive's id). The same conversation keeps its key, a new one gets another; the stage keeps her replies' order per character and
   * conversation with it (src/unbound/window-mode/window-turn-order.ts turnScope). Added by the host's wiring to the view the windows get;
   * absent while a change of context is under way, and on the views of the others on the full-screen stage.
   */
  conversation?: string;
  developerMode: boolean;
  expressions: boolean;
  /** Transient native lifecycle notification, carried by the existing typed mood bridge. */
  directContactCancellation?: DirectContactCancellation;
  storageError?: string;
  /** Her saved mood could not be read at this start and began again (electron/mood/mood-file.ts). */
  startedOver?: true;
  parameters: MoodParameters;
  snapshot: MoodSnapshot;
  /** Separate host sidecar; never added to portable mood/card values. */
  fatigue?: FatigueView;
  /** Her current read of how the user is (electron/senses/user-state.ts). Developer mode only, memory only, no reason text. */
  userState?: UserStateView;
  /** How long she has known the user and which days counted (electron/memory/relationship/). Developer mode only; numbers, never the nickname. */
  relationship?: RelationshipView;
  /** 她自己的生活 (electron/stage/her-life/host.ts): what she is doing while the user is away. State names and times only. */
  herLife?: HerLifeView;
  /** By her own mark (electron/initiative/said-words/). Only while 自动表现 is on. */
  beside?: BesideView;
  /** I-313: you are in danger, or were tonight, and she is not calm herself (shared/behaviors/worried-look/worry.ts). Only while 自动表现 is on. */
  worry?: WorryView;
  /** The same, for whoever is in front of you, told or not: she begins nothing playful and nothing of her own. No look of hers comes of it. Only while 自动表现 is on. */
  worryHush?: WorryHush;
  /** 她也会需要你 (electron/mood/her-needs/host.ts): the small feeling she has now, or the warmth after she was soothed. A name, times and a strength. Only while 自动表现 is on. */
  herNeed?: HerNeedView;
  /**
   * P1 第二阶段 (electron/mood/pose-reactions/host.ts): where her eyes are drawn while local camera sensing sees the user, and the
   * latest reaction to play (a yawn, a stretch or a wave she caught, her own stretch, a glance when the user arrives). Numbers,
   * names and times only; absent while sensing is off and nothing is playing.
   */
  pose?: PoseReactionView;
  /** F7 说话节奏 (electron/brain/reply-rhythm-host.ts): the latest reply's pace and what set it, and the voice listening trial. Developer mode only; numbers and names, never text. */
  replyRhythm?: ReplyRhythmView;
  /**
   * M1: the user's latest "跳一个" in chat (host-issued marker; memory only, dropped after a minute). The stage reads it
   * as a request that adds to her own want to dance for a while (shared/senses/music-desire.ts); it grants nothing.
   */
  danceRequest?: { id: string; at: number };
  /**
   * #11 动一动、看你一眼 (shared/behaviors/idle-gesture/): how she does the look or small motion showing now, as the host
   * picked it from her mood and card. Names and numbers only; absent when no such cue shows (the stage keeps its old sway).
   */
  idleGesture?: IdleGestureView;
  /** Developer mode only: why the last few were picked (memory only; labels and numbers, never user data). */
  idleGestureWhy?: readonly IdleGestureWhy[];
  /**
   * #8 你不理她时多久看你、动一下、想开口 (shared/behaviors/boredom-timing/), developer mode only: this round's and the last few
   * rounds' tempo, minutes and why (memory only; labels and numbers, never user data, never in the journal or a save).
   */
  boredomTimingWhy?: readonly BoredomTimingWhy[];
  /**
   * #5 回复说完气泡留多久 (shared/behaviors/reply-linger/): developer mode only, why the last few replies stayed as long as they
   * did (memory only; labels and numbers, never the reply's words).
   */
  replyLingerWhy?: readonly ReplyLingerWhy[];
  /**
   * #21 摸头、捏脸、喂点心让她心情好多少 (shared/behaviors/touch-feed-effect/), developer mode only: the last few, how much each
   * landed and why (memory only; labels and numbers, never user data, never in the journal or a save).
   */
  touchFeedWhy?: readonly TouchFeedWhy[];
  /** #26 脸红 (shared/behaviors/blush/), developer mode only: the last few blushes, how they looked and why (memory only). */
  blushWhy?: readonly BlushWhy[];
  /**
   * #32 喂点心时的语气词和吃法 (shared/behaviors/feed-cue/): how she sounds and eats for the snack being fed now, as the host
   * picked it. Sound names and numbers only; absent while 自动表现 is off or no snack is being fed (stage and cues keep the old way).
   */
  feedCue?: FeedCueView;
  /** Developer mode only: the last few snacks, what she said and how she ate, and why (memory only; never in the journal or a save). */
  feedCueWhy?: readonly FeedCueWhy[];
  /**
   * I-136 (electron/mood/touch/brain.ts, shared/behaviors/touch-response/face.ts): the face she picked for a click, a pinch or a pull, from her
   * mood numbers and character. The companion's cheek pinch layer takes its smile and squint from it while the pinch lasts (src/stage/
   * cheek-pinch-feedback.ts); a click's face holds until `until`. Names, numbers and times only; absent while 自动表现 is off.
   */
  touchFace?: import('../behaviors/touch-response/interface').TouchFaceView;
  /**
   * I-023 haiku 调度台 (electron/brain/module-router/), developer mode only: the last few messages, what haiku judged, how long it took
   * and who decided (memory only; module names, verdicts and times, never the message).
   */
  moduleRouterWhy?: readonly ModuleRouterWhy[];
  /**
   * I-027 心情调整员 (electron/mood/mood-judge/), developer mode only: on or off, how many times haiku was asked today and the cap, and the
   * last few batches (event counts, outcome, which numbers moved and a fixed reason; memory only, never a word).
   */
  moodJudge?: MoodJudgeView;
  /**
   * F7 停停说说 (electron/brain/pause-talk/), developer mode only: whether it is on, the last few replies' plans from haiku (status, time,
   * pauses and where she waited) and their first visible characters (ms, switch, carried background). Numbers only, never a word.
   */
  pauseTalk?: PauseTalkView;
  /**
   * I-010 互动余额 (electron/initiative/interaction-budget/), developer mode only: the balance now (earned + floor), the card's cost multiplier,
   * whether it is her night, and the last few things that added to it or drew from it (kinds and numbers only; memory only).
   */
  interactionBudget?: InteractionBudgetView;
  /** Ephemeral host-selected performance; never persisted with the character. */
  gesture: ChatGestureCue | null;
  /** Optional, host-owned presentation. Never part of saved mood/card data. */
  behavior?: BehaviorMotionPlan;
  /** Fixed host presentation lease; normal candidate pool remains closed. */
  body?: BodyMotionPlan;
  /** false: the host takes no snack for her (someone on stage beside the desktop companion); a picture dragged over her is not hers. */
  snacks?: false;
  /** Same accepted host cue and content-qualified static FK properties; never a new reward. */
  bodyPose?: import('../stage').BodyPosePresentation | null;
}
/** An input names the context its window made it in (MoodView.token and .conversation; no conversation: the window knew none). */
export type MoodInput = { conversation?: string } & (
  | { token: string; sessionId: string; type: 'wake'; id: string }
  | { token: string; sessionId: string; type: 'phase'; phase: MoodPhase; /** 'cheek' only: the cheek was already held in another context, pressed as this session; her face for it goes on. */ press?: string; /** 'cheek' only: it is a lock of her hair that is held (absent: her cheek). */ part?: 'hair' }
  | { token: string; sessionId: string; type: 'rua'; id: string; activeMs: number }
  /** One normal-release report; the host shares rua freshness and bounds by its own clock. */
  | { token: string; sessionId: string; type: 'cheek'; id: string; activeMs: number; /** I-256: how far the held cheek was pulled, 0–1 (absent: no soft pinch); the host reads it as a closed number. */ strength?: number; /** As on its phase. */ part?: 'hair' }
  /** I-256: while held, the pull's strength crossed a step (1 or 2), once each; the host has her pick her face again with it. */
  | { token: string; sessionId: string; type: 'cheek-step'; id: string; step: 1 | 2 }
  | { token: string; sessionId: string; type: 'food'; id: string });

export const MOOD_LABELS: Record<MoodSnapshot['primary'], string> = {
  calm: '平静', close: '亲近', content: '满足', happy: '愉快', excited: '兴奋',
  concerned: '担心', disappointed: '失落', upset: '不满', longing: '想念',
  sad: '伤感', relieved: '释然', 'tense-expectation': '紧张期待', afraid: '害怕',
};
