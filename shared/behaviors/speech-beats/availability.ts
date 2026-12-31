/**
 * I-185 第 3 条：每一轮只说此刻用不了的动作标记。
 *
 * 固定的那句（choose.ts speechBeatSentence）照旧列全部的词和意思，每轮一字不变；这里只在它后面加一小句"这一轮用不了：……"
 * （或"这一轮只能用：……"，哪个字少用哪个；都能用时一个字都不加）。筛的只有两样：
 *  - 此刻能不能做：她睡着、没在屏幕上（全屏让给了别的全屏程序、桌宠藏起来）→ 都用不了；手被猜拳、递东西、牵手占着 → 用到手臂的词
 *    （hand-cheek、v、hug）；通话里 → 默认都能用（SPEECH_BEAT_CALL_WORDS 是空的；原来 kiss、hug 在通话里不走过来，后来改了）。小窗和全屏都能做每一个词（小窗里亲、抱是原地做）。
 *  - 这个模型做不做得出来（模型体检那张表）：没有手臂骨（"能做手势"没有或关了）→ 用到手臂的词。kiss 不按模型筛：没有嘟嘴形态的用
 *    "う"等替身（showcase-motion.ts 的映射），闭眼、前倾哪个模型都有。
 *  - 2026-12-15（Codex T-1086）：她的手臂层在这个模型上报的"哪只手、哪个手势做不了"（shared/unbound/arm-ability.ts，armsCannot）：骨头都在、
 *    却找不到脸的模型（标准骨架上的 VRM）挥手照常，手放脸边、比 V 做不了。没有报告就是不知道，什么都不筛（照旧）。
 * 从不按她的性格、角色卡筛：她做不做、怎么做由她自己定。心情视图里带着卡的心情模板，这里只读它的"睡着"。
 * 纯的：不碰时钟、文件、模型。
 */
import { SPEECH_BEAT_BODY_WORDS, SPEECH_BEAT_GO_WORDS, SPEECH_BEAT_WORDS, type SpeechBeatWord } from './interface';

/** Which stage she is on: the companion window (its Unbound engine or the old stage), or full-screen Unbound. */
export type SpeechBeatSurface = 'window' | 'full';
export interface SpeechBeatSituation {
  surface: SpeechBeatSurface;
  /** Her stage can be seen now (out in full-screen: always, I-199; the companion window not hidden). */
  shown: boolean;
  asleep: boolean;
  /** A game, an offer or her reach for your hand holds her arms. */
  armsHeld: boolean;
  inCall: boolean;
  /** What the current model can do (its capability table); null: not known yet (nothing is left out for it). */
  model: { arms: boolean } | null;
  /** 2026-12-15: the arm words her arm layer reported it cannot play on the model shown (shared/unbound/arm-ability.ts); absent or empty: none known. */
  armsCannot?: readonly SpeechBeatWord[];
  /**
   * 2026-11-23 (handbook「提示不是锁」4: "她这一轮做不了的事，提前告诉她"): full-screen only, why her kiss and hug cannot
   * walk up right now, when that is already known as the turn starts: you are pulling her, a kiss / hug / look is still playing, you are typing.
   * Information only (the page still plays the lighter one). Absent or null: none. Never a cooldown: what she writes has none.
   */
  closeNow?: SpeechBeatCloseNow | null;
  /**
   * I-279 (2026-12-05): full-screen, her kiss and hug were asked of her body's one table (shared/behaviors/body-hold, column close.reply; its "no"
   * is in closeNow). Then "her arms are held" does not drop hug: her hand reach gives way to a hug she writes (it goes back first); a game or
   * something she holds out says no through closeNow ('arms').
   */
  closeByBody?: boolean;
  /**
   * I-279 (2026-12-05, the plan's 「怎么改」4): full-screen, why her "go where" words (SPEECH_BEAT_GO_WORDS) cannot walk this turn: her body's one
   * table said no to a walk her reply writes (column walk.reply), in its row's reason. Only a no: a walk that waits or makes another give way
   * (her own reach goes back, she is still walking) is not listed. Information only, like closeNow.
   */
  goNow?: SpeechBeatGoNow | null;
  /** I-128: full-screen with the experimental switch on: her body words (spin, point) are offered this turn. */
  bodyActs?: boolean;
}
/** I-279: the table's reasons a walk her reply writes does not start (shared/behaviors/body-hold BodyWhy, said for her). */
export const SPEECH_BEAT_GO_NOW = ['asleep', 'pulled', 'close', 'hands', 'game', 'give'] as const;
export type SpeechBeatGoNow = (typeof SPEECH_BEAT_GO_NOW)[number];
const GO_NOW_WORDS: Readonly<Record<SpeechBeatGoNow, string>> = Object.freeze({ asleep: '你在睡觉', pulled: '用户正拉着你', close: '你正凑近看或在亲亲抱抱',
  hands: '你正伸着手或牵着手', game: '你们在猜拳', give: '你手里正拿着要给用户的东西' });
export const SPEECH_BEAT_CLOSE_NOW = ['pulled', 'busy', 'typing', 'arms'] as const;
export type SpeechBeatCloseNow = (typeof SPEECH_BEAT_CLOSE_NOW)[number];
const CLOSE_NOW_WORDS: Readonly<Record<SpeechBeatCloseNow, string>> = Object.freeze({ pulled: '用户正拉着你', busy: '上一个凑近的动作还没做完', typing: '用户正在打字',
  arms: '你们在玩，或你手里正拿着东西' });
/** The words that move her arms. */
export const SPEECH_BEAT_ARM_WORDS: readonly SpeechBeatWord[] = Object.freeze(['hand-cheek', 'v', 'hug']);
/**
 * The close-moment words a call leaves out. Empty since 2026-11-22: kiss and
 * hug are usable in a call (asleep, a game's arms, a cooldown… still gate them). To undo: put ['kiss', 'hug'] back here AND in
 * CHAT_CLOSE_CALL_BLOCKS (shared/unbound/close-moments/chat.ts): the two lists are one decision (the line she is told, and the host's answer).
 */
export const SPEECH_BEAT_CALL_WORDS: readonly SpeechBeatWord[] = Object.freeze([]);

/** The words she cannot use now (in vocabulary order). No situation: none. */
export function unavailableBeatWords(s: SpeechBeatSituation | null | undefined): SpeechBeatWord[] {
  if (!s) return [];
  if (!s.shown || s.asleep) return [...SPEECH_BEAT_WORDS];
  const out = new Set<SpeechBeatWord>();
  if (s.armsHeld) for (const word of SPEECH_BEAT_ARM_WORDS) if (!(word === 'hug' && s.surface === 'full' && s.closeByBody)) out.add(word);
  if (s.model && !s.model.arms) for (const word of SPEECH_BEAT_ARM_WORDS) out.add(word);
  for (const word of s.armsCannot ?? []) if (SPEECH_BEAT_ARM_WORDS.includes(word)) out.add(word); // a hint, never a lock: the page still plays what comes
  if (s.inCall) for (const word of SPEECH_BEAT_CALL_WORDS) out.add(word);
  if (s.closeNow && CLOSE_NOW_WORDS[s.closeNow]) { out.add('kiss'); out.add('hug'); }
  return SPEECH_BEAT_WORDS.filter(word => out.has(word));
}

/**
 * I-279: the "go where" words she cannot use now (full-screen only: the window offers none). Not shown or asleep: all of them (as every word);
 * else all of them when her body's table said no to a walk her reply writes (goNow), none otherwise.
 */
export function unavailableGoWords(s: SpeechBeatSituation | null | undefined): SpeechBeatWord[] {
  if (!s || s.surface !== 'full') return [];
  if (!s.shown || s.asleep || (s.goNow && GO_NOW_WORDS[s.goNow])) return [...SPEECH_BEAT_GO_WORDS];
  return [];
}

/**
 * I-128: the body words she cannot use now (only offered in full-screen with the switch on): not shown or asleep or her arms held: both
 * (a turn would swing a held hand too); being pulled: both; a model with no arm bones: no point.
 */
export function unavailableBodyWords(s: SpeechBeatSituation | null | undefined): SpeechBeatWord[] {
  if (!s || s.surface !== 'full' || !s.bodyActs) return [];
  if (!s.shown || s.asleep || s.armsHeld || s.goNow === 'pulled' || s.closeNow === 'pulled') return [...SPEECH_BEAT_BODY_WORDS];
  return s.model && !s.model.arms ? ['point'] : [];
}

/** The one short line after the fixed sentence ('' when every word can be used now). */
export function speechBeatAvailabilityLine(s: SpeechBeatSituation | null | undefined, offered: readonly SpeechBeatWord[] = SPEECH_BEAT_WORDS): string {
  // `offered` (2026-11-24, the small window has no kiss / hug: window-close.ts): the line only names words the sentence offered her.
  // I-279: full-screen offers the "go where" words too (electron/brain/speech-beats/turn.ts), so they are named here when her body says no.
  const gone = new Set<SpeechBeatWord>([...unavailableBeatWords(s), ...unavailableGoWords(s), ...unavailableBodyWords(s)]);
  const out = offered.filter(word => gone.has(word));
  if (!out.length) return '';
  if (out.length === offered.length) return '这一轮动作标记都用不了。';
  const goWhy = s?.goNow && GO_NOW_WORDS[s.goNow] && out.some(word => (SPEECH_BEAT_GO_WORDS as readonly string[]).includes(word)) ? `（走动的词：${GO_NOW_WORDS[s.goNow]}）` : '';
  const why = (s?.closeNow && CLOSE_NOW_WORDS[s.closeNow] ? `（kiss、hug：${CLOSE_NOW_WORDS[s.closeNow]}）` : '') + goWhy;
  const missing = `这一轮用不了：${out.join('、')}${why}。`;
  const left = `这一轮只能用：${offered.filter(word => !out.includes(word)).join('、')}${why}。`;
  return left.length < missing.length ? left : missing;
}

/** The parts of her mood view this reads (asleep only). The card's mood template rides along on the view; it is never read here. */
export interface SituationView { fatigue?: { sleeping?: boolean } | null; parameters?: { weights?: Readonly<Record<string, unknown>> } | null }
/** The capability card as far as this reads it ("能做手势": the arm bones). */
export interface SituationCard { gesture?: { enabled?: boolean } | null }

/** The situation from what the host knows. `card` null: the model is not known yet. */
export function speechBeatSituationOf(input: { surface: SpeechBeatSurface; shown: boolean; view: SituationView | null | undefined; asleep?: boolean; armsHeld: boolean;
  inCall: boolean; card: SituationCard | null | undefined; closeNow?: unknown; closeByBody?: boolean; goNow?: unknown; armsCannot?: unknown; bodyActs?: unknown }): SpeechBeatSituation {
  const closeNow = input.surface === 'full' && (SPEECH_BEAT_CLOSE_NOW as readonly unknown[]).includes(input.closeNow) ? input.closeNow as SpeechBeatCloseNow : null;
  const goNow = input.surface === 'full' && (SPEECH_BEAT_GO_NOW as readonly unknown[]).includes(input.goNow) ? input.goNow as SpeechBeatGoNow : null;
  const armsCannot = Array.isArray(input.armsCannot) ? SPEECH_BEAT_ARM_WORDS.filter(word => (input.armsCannot as unknown[]).includes(word)) : [];
  return {
    ...(closeNow ? { closeNow } : {}),
    ...(goNow ? { goNow } : {}),
    ...(armsCannot.length ? { armsCannot } : {}),
    ...(input.surface === 'full' && input.closeByBody === true ? { closeByBody: true } : {}),
    ...(input.surface === 'full' && input.bodyActs === true ? { bodyActs: true } : {}),
    surface: input.surface === 'full' ? 'full' : 'window',
    shown: input.shown === true,
    asleep: input.asleep === true || input.view?.fatigue?.sleeping === true,
    armsHeld: input.armsHeld === true,
    inCall: input.inCall === true,
    model: input.card ? { arms: input.card.gesture?.enabled === true } : null,
  };
}
