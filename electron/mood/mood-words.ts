// How her mood comes out in the way she talks (docs/claude/2026-12-23-moods-in-words.md; I-306's one sentence before it, taken out). The
// state line names a mood; read blind, her replies did not show it for being close, light, worried, sleepy or bored. This says what the mood
// is from the inside and, when it is strong, how THIS character talks in it, read off her card once (mood-word-notes.ts). I-309: the general lines give the mood only, not how loud, how long or how much to say.
// OFF by default (SOFT_HEARTS_MOOD_WORDS=1): it changes how she talks, so the user sees example replies first.
//
// Reads D O E N C (against the card's baseline), A and B through shared/mood/reading.ts, and whether she is worried for the user (the last
// appraisal: recent-care.ts). Writes nothing: only how she says it changes, no new thing happened to her. Nothing is added at her baseline
// (the prompt is byte for byte what it was), while she misses the user or has just seen the user again (that line is the user's own,
// 2026-11-25), and while she is hurt, let down or strung up: those words are elsewhere, and hurt and longing already show.
import { earlyOn } from '../../shared/foundation/early-features';
import { herMoodNow, liftOf, sleepyOf, type HerMood, type HerMoodSource } from '../../shared/mood/reading';
import type { MoodContext, MoodLabel } from '../../shared/foundation/mood';
import { carryCare, type RecentCare } from './recent-care';
import { worryWords } from './worry-words';

export const MOOD_WAYS = ['close', 'light', 'worried', 'sleepy', 'bored'] as const;
export type MoodWay = typeof MOOD_WAYS[number];
/** How this very character's talk changes in each mood. */
export type MoodWayNotes = Readonly<Record<MoodWay, string>>;

export interface MoodWayView extends HerMoodSource {
  snapshot: HerMoodSource['snapshot'] & { primary?: MoodLabel; context?: MoodContext; reunion?: object | null; lastInteractionAt?: number | null };
  parameters: HerMoodSource['parameters'] & { longing?: { longingAt: number }; boredom?: { lookAt: number; graceMs: number } };
  fatigue?: { A: number; sleeping: boolean; phase?: string } | null;
}

export const MOOD_WORDS_KNOBS = Object.freeze({
  /** From this lift (-1..1 against her usual) on it is felt: 10 levels, the label rules' own step. */
  felt: 0.2,
  /** From here on it is all of it, and her card's own note is added. A real chat day is above it about a quarter of the time (O). */
  full: 0.4,
  /** High spirits are the mood when her D is this much of her O: right after something good. O outlasts D by half an hour and would hide it. */
  lightOverClose: 0.6,
  /** Boredom (0..100) from which she has been idle long enough to pounce on a word. */
  boredFull: 60,
});

/** Moods whose words are elsewhere (the state line, the welcome-back line, the hurt words). */
const ELSEWHERE: ReadonlySet<MoodLabel> = new Set<MoodLabel>(['disappointed', 'upset', 'longing', 'sad', 'relieved', 'tense-expectation', 'afraid']);
/** High stress, or wide awake while her pleasure or ease is low: strung up, so a high D is no high spirits and a high O no ease. */
const strungUp = (mood: Readonly<HerMood>): boolean => liftOf(mood, 'C') >= MOOD_WORDS_KNOBS.felt
  || (liftOf(mood, 'N') >= MOOD_WORDS_KNOBS.felt && Math.min(liftOf(mood, 'D'), liftOf(mood, 'E')) <= -MOOD_WORDS_KNOBS.felt);

export interface MoodWayNow { way: MoodWay; /** All of it, not a touch. */ strong: boolean }

/** What is on her as the user's message arrives (`view` from before it is counted): at most one feeling, and sleepiness on top of a quiet one. */
export function moodWaysNow(view: MoodWayView | null | undefined, now = Date.now()): MoodWayNow[] {
  const mood = herMoodNow(view), k = MOOD_WORDS_KNOBS;
  if (!view || !mood || view.snapshot.hurt || view.snapshot.reunion || ELSEWHERE.has(view.snapshot.primary ?? 'calm')
    || mood.M >= (view.parameters.longing?.longingAt ?? 30)) return [];
  const out: MoodWayNow[] = [], tense = strungUp(mood);
  const O = liftOf(mood, 'O'), D = liftOf(mood, 'D'), E = liftOf(mood, 'E');
  const cheered = view.snapshot.primary === 'happy' || view.snapshot.primary === 'excited';
  if (view.snapshot.context === 'concern') out.push({ way: 'worried', strong: true });
  else if (mood.B >= (view.parameters.boredom?.lookAt ?? 30)) {
    // Boredom drains over a few messages; only the first of them breaks a silence.
    const last = view.snapshot.lastInteractionAt, alone = last === null || last === undefined || now - last >= (view.parameters.boredom?.graceMs ?? 300_000);
    out.push({ way: 'bored', strong: alone && mood.B >= k.boredFull });
  } else if (!tense && D >= k.felt && (cheered || D >= k.lightOverClose * O)) out.push({ way: 'light', strong: Math.max(D, E) >= k.full });
  else if (!tense && O >= k.felt) out.push({ way: 'close', strong: O >= k.full });
  const phase = view.fatigue?.phase ?? 'awake', sleepy = sleepyOf(mood);
  if (sleepy > 0 || phase !== 'awake') {
    // Quick and slow are never said at once (boredom grows while she dozes, so a user who comes back often meets both): really sleepy wins, a touch gives way.
    const strong = (phase !== 'awake' && phase !== 'light-drowsy') || sleepy >= 0.8, lively = out[0]?.way === 'light' || out[0]?.way === 'bored';
    if (lively && strong) out.length = 0;
    if (!lively || strong) out.push({ way: 'sleepy', strong });
  }
  return out;
}

/** [a touch of it, all of it]. */
const INSIDE: Readonly<Record<MoodWay, readonly [string, string]>> = Object.freeze({
  close: ['心往用户那边靠着一点。', '心往用户那边靠着。'],
  light: ['身上有点轻。', '身上很轻，念头来得快。'],
  worried: ['心里还搁着用户前面说的那件事。', '心里还搁着用户前面说的那件事。'],
  sleepy: ['有点困。', '困了。'],
  bored: ['还带着前面闲出来的那股劲。', '攒着一身没处使的劲：一个人闲了好一阵。'],
});

/** The lines for what is on her; `notes` only for a mood that is strong. '' for none. */
export function moodWordsText(ways: readonly MoodWayNow[], notes: MoodWayNotes | null): string {
  if (!ways.length) return '';
  const inside = `你这会儿${ways.map(({ way, strong }) => INSIDE[way][strong ? 1 : 0]).join('你也')}`;
  const own = notes ? ways.filter(item => item.strong).map(({ way }) => notes[way]).join('') : '';
  return own ? `${inside}这时候你说话是这样的：${own}` : inside;
}

export const moodWordsOn = (env: Record<string, string | undefined> = process.env): boolean => env.SOFT_HEARTS_MOOD_WORDS === '1' || (env.SOFT_HEARTS_MOOD_WORDS !== '0' && earlyOn('mood-words'));

/** Where a card's own notes come from (electron/wiring/mood-words-wiring.ts); null: the general lines only. */
let notesOf: ((persona: string) => MoodWayNotes | null) | null = null;
export const provideMoodNotes = (source: typeof notesOf): void => { notesOf = source; };

/** The mood host as read here: her mood now, and the worry of the last appraisal. */
export interface MoodWordsHost { liveOf(characterId: string): MoodWayView | null; care?: RecentCare }

export interface MoodWordsTurn {
  id: string; characterId: string; persona: string;
  /** The conversation she is in: a worry is only spoken of in its own ("用户前面说的那件事" of a deleted or another talk is nothing she can see). */
  talk: string;
  /** Someone else is talking: the lines are about the user (whom she is drawn to, what of the user's she still worries about), not for other ears. */
  visitor: boolean;
  /** I-139's English state line: these are Chinese. */
  english: boolean;
}

/**
 * Her state line with the lines for this turn after it; the line as it is with the switch off (then nothing is read), and without one (自动表现
 * off, or the card's text intensity 0) nothing is asked for either. Call it before the user's message is counted: that eases her
 * boredom and clears the context. Her card's notes are asked for only when a mood is strong.
 */
export function withMoodWords(host: MoodWordsHost, line: string, turn: MoodWordsTurn): string {
  if (!turn.visitor) host.care?.heard(turn.id, turn.talk);
  const worry = line && !turn.visitor ? worryWords(host.liveOf(turn.characterId) as Parameters<typeof worryWords>[0], turn.english) : '';
  if (worry) return `${line}\n${worry}`; // I-313: whatever else is on her waits; nothing light or bored is said beside it
  if (!moodWordsOn() || turn.visitor || turn.english || !line) return line;
  const view = host.liveOf(turn.characterId);
  if (!view) return line;
  const carried = carryCare(host, turn.characterId, { context: view.snapshot.context ?? 'neutral', primary: view.snapshot.primary }).context;
  const snapshot = { ...view.snapshot, context: carried === 'concern' && !host.care?.worriedIn(turn.characterId, turn.talk) ? 'neutral' as const : carried };
  const ways = moodWaysNow({ ...view, snapshot }), says = moodWordsText(ways, ways.some(item => item.strong) ? notesOf?.(turn.persona) ?? null : null);
  return says ? `${line}\n${says}` : line;
}
