// What just happened on the screen, the way someone on the sofa beside you has it in mind: what came before in a sentence, what the picture was
// and is, and the last words only when the two of you are talking about it. No rows, no labels, no "seen:" / "heard:". Times are in plain words,
// and an old picture says that it is old. Pure: the caller passes the time.
import { FOLLOWING_AS_USUAL, type Beside, type Following, type SceneEntry } from './interface';
import { WATCH_TOGETHER_KNOBS, type WatchTogetherKnobs } from './knobs';

export interface SceneInput {
  readonly now: number;
  readonly entries: readonly SceneEntry[];
  /** The two of you are talking about it (I-047): the last words come along. Otherwise only what she would remember anyway. */
  readonly talking: boolean;
  /** The message is only a sound (reaction.ts): it is about the line just said, so that one comes along while it is fresh. */
  readonly reacting?: boolean;
  /** What came before when the timeline has no summary yet: haiku's (I-047) or the gist of her own note. */
  readonly gist?: string | null;
  /** The last words when there is no timeline (listening only). */
  readonly heard?: string | null;
  /** Only the pictures and what came before (the caller has the words). */
  readonly wordsElsewhere?: boolean;
  readonly following?: Following;
  /** Nothing is on: the user is at something of their own (words.ts). */
  readonly beside?: Beside;
}

/** Text from the screen or the sound, as part of a sentence: it cannot close a data tag, open a heading or end the quote. */
export const plain = (value: string): string => value.replace(/[\u0000-\u001f\u007f]+/gu, ' ').replaceAll('<', '‹').replaceAll('>', '›').replace(/[「」『』【】]/gu, '').replace(/\s+/gu, ' ').trim();
const END = /[。！？!?….,，;；、\s]+$/u;
export const sentence = (value: string, max: number): string => {
  const chars = Array.from(plain(value).replace(END, ''));
  return chars.length > max ? chars.slice(0, Math.max(1, max - 1)).join('') + '…' : chars.join('') + (chars.length ? '。' : '');
};
/** The last `max` characters, from the start of a sentence when one begins early in them. */
export function lastWords(value: string, max: number): string {
  const chars = Array.from(plain(value));
  if (chars.length <= max) return chars.join('');
  const cut = chars.slice(-Math.max(1, max - 1)).join(''), next = /[。！？!?，,\s]/u.exec(cut);
  return '…' + (next && next.index < cut.length / 3 ? cut.slice(next.index + 1).trimStart() : cut);
}

/**
 * A description without the words that make it a report ("画面里，……" / "屏幕上显示……"): beside you she saw the thing, not a picture of it. Only at the
 * front, never a word that means something else (画面上方, 画面中央), and never down to nothing.
 */
const REPORT = /^(?:(?:当前|此刻|这一刻|这一帧)的?)?(?:(?:电脑|整个|视频)的?)?(?:画面|屏幕|视频|截图|镜头|图)(?:(?:上(?![方面角部半])|[中里内](?![央间心部侧])|里面)(?:正在)?(?:显示|播放|呈现|展示|出现|放映)?|(?:正在)?(?:显示(?!器)|播放(?![器页列界量])|呈现|展示))(?:的是|的|着|了|是|为)?[，,：:\s]*/u;
export const seenThere = (value: string): string => { const text = plain(value), bare = text.replace(REPORT, ''); return bare || text; };

export function whenWords(ms: number): string {
  const seconds = Math.max(0, ms) / 1000;
  if (seconds < 20) return '刚刚';
  if (seconds < 75) return '刚才';
  if (seconds < 150) return '一两分钟前';
  return `${Math.round(seconds / 60)} 分钟前`;
}
const SAID = '里面在说：「';
/** Lines of the sound (one a row), as one quote; the recognizer's slips are said once, in passing. */
export const saidThere = (when: string, words: string, max: number): string => `${when}${SAID}${lastWords(words.split('\n').map(plain).filter(Boolean).join(' / '), max)}」（听得不一定字字都准）`;
export const carriesWords = (block: string): boolean => block.includes(SAID);

/** She was too sleepy to follow what came before (and there was something before). */
export const hazyIn = (input: Pick<SceneInput, 'entries' | 'gist' | 'following'>, knobs: WatchTogetherKnobs = WATCH_TOGETHER_KNOBS): boolean =>
  (input.following?.sleepy ?? 0) >= knobs.hazyFrom && !!beforeOf(input);
const beforeOf = (input: Pick<SceneInput, 'entries' | 'gist'>): string => input.entries.filter(entry => entry.kind === 'summary' && !entry.pending && entry.text.trim()).at(-1)?.text ?? input.gist ?? '';

export function sceneText(input: SceneInput, knobs: WatchTogetherKnobs = WATCH_TOGETHER_KNOBS): string {
  const { now, entries } = input, size = knobs.scene, following = input.following ?? FOLLOWING_AS_USUAL, sleepy = following.sleepy;
  const recentMs = size.recentSeconds * 1000 * (1 - 0.4 * sleepy);
  const told = entries.filter(entry => !entry.pending && entry.text.trim() && entry.at <= now);
  const out: string[] = [];

  const before = beforeOf(input), near = input.beside === 'near';
  if (before && !hazyIn(input, knobs)) out.push(`${near ? '前面' : '前面演的'}是：${sentence(before, size.gistChars)}`);

  const seen = told.filter(entry => entry.kind === 'seen'), latest = seen.at(-1), earlier = seen.at(-2), ended = earlier ? Math.max(earlier.at, earlier.heldAt ?? earlier.at) : 0;
  let said = '';
  // What was on the screen before the film came on (the user's own work, a chat) is no part of the film.
  const apart = !near && earlier?.work === true && latest?.work !== true;
  if (earlier && latest && !apart && now - ended <= (sleepy >= knobs.hazyFrom ? recentMs : size.earlierSeconds * 1000) && plain(earlier.text) !== plain(latest.text)) out.push(`${said = whenWords(now - ended)}，${sentence(seenThere(earlier.text), size.seenChars)}`);
  if (latest) {
    // The picture has changed since (its description is still being written, or was never asked for): the last one told is not "now" any more.
    const moved = latest.moved === true || entries.some(entry => entry.kind === 'seen' && entry.pending && entry.at > latest.at && entry.at <= now), age = now - Math.max(latest.at, latest.heldAt ?? latest.at);
    const when = !moved && age <= size.nowSeconds * 1000 ? '这会儿' : whenWords(age);
    out.push(`${when === said ? '接着' : when}，${sentence(seenThere(latest.text), size.seenChars)}`);
  }

  if (!input.wordsElsewhere) {
    const lines = told.filter(entry => entry.kind === 'heard' && now - entry.at <= recentMs);
    const last = lines.at(-1), fresh = !input.talking && input.reacting === true && last && now - last.at <= size.nowSeconds * 1000 ? last : null;
    const all = fresh ? fresh.text : lines.length ? lines.map(entry => entry.text).join('\n') : input.heard ?? '';
    const max = input.talking ? Math.round(size.wordsChars * (1 - 0.5 * sleepy)) : fresh || !out.length ? size.lastLineChars : 0;
    if (max > 0 && all.trim()) out.push(saidThere(lines.length ? whenWords(now - lines.at(-1)!.at) : '刚才', all, max));
  }
  return out.join('\n');
}
