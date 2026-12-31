/**
 * 半个暗号（docs/claude/2026-12-23-half-gesture.md；早开登记 'half-gesture'，默认关）：分开时她伸出一半，再见面时合上。纯规则，没有时钟、
 * 没有存储、不调模型。
 *
 *  - 分开（parting）：她在回复里自己写一个看不见的记号（⟪half-five⟫ 击掌、⟪half-pinky⟫ 拉钩、⟪half-palm⟫ 碰手心）。伸不伸、伸哪一种由她
 *    写，程序从不按关键词猜。用户点一下她的手就合上；不点，她自己收回。
 *  - 再见（return）：离开够久再回来，她先把同一只手举起来，不说话；点就合上，不点就收回，之后什么都不提。
 *  - 你们的动作（OurSigns）：每次合上，那一种的分量加一点、别的淡一点；多了就成了「你们的那个」。形状是「起手、回应、什么时候」，
 *    以后和「暗号」合成一条时照这个形状加行。没接到从不记，界面上没有次数，也没有连续几天。
 *
 * 心情：M 高举得早、停得久；O 高合上后多握一下；A 高手抬得低、慢半拍；难过、生气时照她的性格来（halfManner）。
 */
import { backSentence } from '../../senses';
import { gain, liftOf, sleepyOf, type HerMood } from '../../mood';
import { NEUTRAL_HAND_STYLE, type HandStyle, type HandUse } from './knobs';

export const HALF_WHENS = ['parting', 'return'] as const;
export type HalfWhen = (typeof HALF_WHENS)[number];
/** 记号里的词 → 哪一种手势。 */
export const HALF_MARKS = Object.freeze({ 'half-five': 'high-five', 'half-pinky': 'pinky', 'half-palm': 'hold' } as const satisfies Readonly<Record<string, HandUse>>);
export type HalfMark = keyof typeof HALF_MARKS;

export const HALF_KNOBS = Object.freeze({
  /** 她回复完成以后多久伸手；用户回来、她抬头以后多久伸手（毫秒，心情平时的样子）。 */
  delayMs: Object.freeze({ parting: 700, return: 900 } as Readonly<Record<HalfWhen, number>>),
  /** 这会儿伸不了（在忙、手占着）时等多久还算数（毫秒）；过了这一次就不做了。 */
  tryMs: Object.freeze({ parting: 10_000, return: 45_000 } as Readonly<Record<HalfWhen, number>>),
  /** 举着等多久（毫秒，心情平时的样子），和上限。 */
  waitMs: Object.freeze({ parting: 12_000, return: 9_000 } as Readonly<Record<HalfWhen, number>>), waitMaxMs: 24_000,
  /** 合上以后手停多久（毫秒）：平时、O 最高时再加、M 最高时再加。 */
  closeMs: 850, closeO: 1_300, closeM: 350,
  /** 离开至少这么多分钟再回来，她那一次询问里才多一个「举手」（现有「离开多久算离开」的事实判断，不是骰子）。 */
  awayMinutes: 30,
  /** 回来以后这么久之内的询问算「回来那一下」（毫秒）。 */
  offerMs: 3 * 60_000,
  /** 分开时伸过手以后又接着聊：过了这么久还在聊，就不算走（毫秒）。 */
  stayedMs: 10 * 60_000,
  /** 合上以后多久之内还算「刚才」（毫秒）；分开那次过了这么久，说成「上次分开时」，回来那次就不再提。 */
  justNowMs: 10 * 60_000,
  /** 你们的动作：合上一次加 1，别的乘 fade；到 settled、并且是第二名的 lead 倍，就是「你们的那个」。 */
  fade: 0.92, settled: 4, lead: 2, weightMax: 40,
});

// ---- 她写的记号 --------------------------------------------------------------------------------------------------------------------

/** 一条说完的回复里的 ⟪…⟫ 记号：第一个认得的（一条回复一个）；没有就是 null。 */
export function halfMarkOf(bodies: readonly string[] | null | undefined): HandUse | null {
  for (const body of bodies ?? []) {
    const word = typeof body === 'string' ? body.trim().toLowerCase() : '';
    if (Object.hasOwn(HALF_MARKS, word)) return HALF_MARKS[word as HalfMark];
  }
  return null;
}

const SIGN_ZH: Readonly<Record<HandUse, string>> = { 'high-five': '击掌', pinky: '拉钩', hold: '碰手心' };
const SIGN_EN: Readonly<Record<HandUse, string>> = { 'high-five': 'a high five', pinky: 'a pinky promise', hold: 'touching palms' };

/**
 * 她这一轮读到的一行：分开时的小动作是什么、记号各是什么、之后会怎样，都是事实；什么时候伸、伸不伸由她定。`ours`：已经有「你们的那个」时说出是哪一种；
 * `reached` / `lastMinutes`：这次应用开着以来她今天伸过几次、上一次是几分钟前（I-309，2026-12-24：原来那几句「难得有一回」「看你是什么性子」拆了，
 * 只给次数和时间）。真 Claude 试过（2026-12-23）：只写「用户要出门、要走开、要去睡」时一天伸七次，加了那几句和次数以后两次上下；拆掉以后会不会又勤，没考过。
 */
export function halfMarksLine(ours: HandUse | null, language?: string | null, reached = 0, lastMinutes?: number): string {
  if (language === 'en') return 'A small gesture for when the two of you part: you hold out half of it and the user closes it. '
    + 'Hidden markers for it (at most one in a reply; never shown or read aloud): ⟪half-five⟫ you hold your palm up for the user to meet; '
    + '⟪half-pinky⟫ you hold out your little finger; ⟪half-palm⟫ you hold up your open hand for a touch of palms. The user closes it by touching your hand, '
    + 'and if they do not, you take your hand back yourself.'
    + (reached > 0 ? ` Since the app has been open you have held your hand out ${reached === 1 ? 'once' : `${reached} times`} today${lastMinutes === undefined ? '' : `, the last time ${lastMinutes} minutes ago`}.` : '')
    + (ours ? ` The one the two of you usually do is ${SIGN_EN[ours]}.` : '');
  return '你们分开时的小动作：你伸出半个，用户来合上。它的隐藏记号（一条回复最多一个，不显示、不朗读）：'
    + '⟪half-five⟫ 把手心举在那儿，等用户来击掌；⟪half-pinky⟫ 伸出小指，等用户来勾；⟪half-palm⟫ 摊开手，等用户来碰一下手心。'
    + '用户碰一下你的手就合上了，不碰，你自己会把手收回。'
    + (reached > 0 ? `这次应用开着以来，你今天伸过 ${reached} 次手了${lastMinutes === undefined ? '' : `，上一次是 ${lastMinutes} 分钟前`}。` : '')
    + (ours ? `你们两个常做的是${SIGN_ZH[ours]}。` : '');
}

const awayZh = (m: number): string => m < 60 ? `${m} 分钟` : m % 60 ? `${Math.floor(m / 60)} 小时 ${m % 60} 分` : `${Math.floor(m / 60)} 小时`;
/** 用户刚回来、她这一次询问里多一个「举手」时给的事实（I-309 B2）。`open`：走的时候她伸过手；`closed`：知道那次合上了。 */
export function halfReachLine(back: { readonly use: HandUse; readonly awayMinutes: number; readonly open: boolean; readonly closed: boolean; readonly restarted?: boolean; readonly still?: true; readonly talked?: true }, language?: string | null): string {
  const minutes = Math.max(1, Math.round(back.awayMinutes));
  // Use the same fact as the ordinary ask, including when a word rather than the keys ended the silence.
  const quiet = back.still ? backSentence({ presence: 'back', awayMinutes: minutes, still: true, talked: back.talked }) : null;
  if (language === 'en') return (back.restarted ? 'The app was just opened. ' : quiet !== null ? quiet + ' ' : `The user was away about ${minutes < 60 ? `${minutes} minutes` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`} and is just back. `)
    + (back.open ? `Earlier you held your hand out (${SIGN_EN[back.use]})${back.closed ? ', and they closed it' : ''}. ` : `The one the two of you usually do is ${SIGN_EN[back.use]}. `)
    + 'reach: you raise that hand again and wait for theirs, without a word.';
  // `restarted`: how long the app was closed says nothing about the user. The hand may have gone out long before the user left.
  return (back.restarted ? '应用刚打开。' : quiet ?? `用户离开了大约 ${awayZh(minutes)}，刚回来。`)
    + (back.open ? `之前你伸过手（${SIGN_ZH[back.use]}）${back.closed ? '，你们合上了' : ''}。` : `你们常做的是${SIGN_ZH[back.use]}。`)
    + '选 reach 是你把那只手举起来等用户碰，不说话。';
}

/** 合上过，她下一轮知道的事实（没合上从不提）。`agoMs`：过了多久；早就过去的不说成「刚才」。 */
export function halfClosedLine(closed: { readonly use: HandUse; readonly when: HalfWhen }, language?: string | null, agoMs = 0, knobs = HALF_KNOBS): string {
  const past = agoMs > knobs.justNowMs;
  if (closed.when === 'return') return past ? '' : language === 'en'
    ? `When the user came back just now, you raised your hand and the two of you closed it: ${SIGN_EN[closed.use]}.`
    : `刚才用户回来时，你把手举了起来，用户碰上了，你们${SIGN_ZH[closed.use]}。`;
  if (language === 'en') return `${past ? 'When you last parted' : 'Just now'} you held out your hand and the user closed it: ${SIGN_EN[closed.use]}.`;
  return `${past ? '上次分开时' : '刚才'}你把手伸在那儿，用户碰上了，你们${SIGN_ZH[closed.use]}。`;
}

// ---- 你们的动作 --------------------------------------------------------------------------------------------------------------------

/** 一行：起手（她伸哪一种）、回应（用户怎么接）、什么时候、分量。 */
export interface OurSign { readonly reach: HandUse; readonly answer: 'touch'; readonly when: 'parting'; readonly weight: number }
export interface OurSigns {
  readonly signs: readonly OurSign[];
  /** 伸出去还没合上的那一半（分开时伸的）：回来时接着做的就是它。 */
  readonly open: { readonly use: HandUse; readonly at: number } | null;
  /** 「我们的小东西」里那一条的编号（成了「你们的那个」时放进去）；用户在那页删掉它，这里就都忘掉。 */
  readonly kept: string | null;
}
export const NO_SIGNS: OurSigns = Object.freeze({ signs: Object.freeze([]), open: null, kept: null });

const USES: readonly HandUse[] = ['hold', 'pinky', 'high-five'];
const THING = /^[A-Za-z0-9_-]{1,64}$/u;
/** 严格读回存的；有一处不对就是 null（当作还没有）。 */
export function readOurSigns(value: unknown): OurSigns | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.signs) || v.signs.length > USES.length) return null;
  const signs: OurSign[] = [];
  for (const row of v.signs as unknown[]) {
    const r = row as Record<string, unknown> | null;
    if (!r || typeof r !== 'object' || !USES.includes(r.reach as HandUse) || r.answer !== 'touch' || r.when !== 'parting' || signs.some(s => s.reach === r.reach)
      || typeof r.weight !== 'number' || !Number.isFinite(r.weight) || r.weight < 0 || r.weight > HALF_KNOBS.weightMax) return null;
    signs.push({ reach: r.reach as HandUse, answer: 'touch', when: 'parting', weight: r.weight });
  }
  const open = v.open as Record<string, unknown> | null;
  if (open !== null && (typeof open !== 'object' || !USES.includes(open.use as HandUse) || typeof open.at !== 'number' || !Number.isSafeInteger(open.at) || open.at < 0)) return null;
  if (v.kept !== null && (typeof v.kept !== 'string' || !THING.test(v.kept))) return null;
  return { signs, open: open ? { use: open.use as HandUse, at: open.at as number } : null, kept: v.kept as string | null };
}

const weightOf = (ours: OurSigns, use: HandUse): number => ours.signs.find(sign => sign.reach === use)?.weight ?? 0;

/** 合上了一次：那一种加一点，别的淡一点；伸着的那一半也就没有了。 */
export function closedOnce(ours: OurSigns, use: HandUse, knobs = HALF_KNOBS): OurSigns {
  const signs = USES.map(reach => ({ reach, answer: 'touch' as const, when: 'parting' as const,
    weight: Math.round(Math.min(knobs.weightMax, reach === use ? weightOf(ours, reach) + 1 : weightOf(ours, reach) * knobs.fade) * 1000) / 1000 })).filter(sign => sign.weight >= 0.05);
  return { ...ours, signs, open: null };
}

/** 「你们的那个」：够多、也明显多过第二名；还没有就是 null。 */
export function settledSign(ours: OurSigns, knobs = HALF_KNOBS): HandUse | null {
  const [top, second] = [...ours.signs].sort((a, b) => b.weight - a.weight);
  return top && top.weight >= knobs.settled && top.weight >= knobs.lead * (second?.weight ?? 0) ? top.reach : null;
}

/** 伸出了一半、用户又一直在聊：过了一会儿就不算走了。 */
export const openStill = (ours: OurSigns, now: number, knobs = HALF_KNOBS): boolean => !!ours.open && now - ours.open.at <= knobs.stayedMs;

// ---- 她的心情和性格 ------------------------------------------------------------------------------------------------------------------

export type HalfPersonality = Readonly<Partial<Record<'playful' | 'close' | 'comfortable' | 'cautious', number>>>;
export interface HalfHer {
  readonly mood: Readonly<HerMood> | null;
  /** 正在难过或生气（心情标签 sad、upset，或委屈露在脸上）。 */
  readonly low: boolean;
  readonly personality: HalfPersonality | null;
}
export interface HalfManner {
  readonly use: HandUse;
  readonly delayMs: number;
  readonly waitMs: number;
  readonly closeMs: number;
  /** 走的时候合上了，她怎么挥手：举着的那只手顺势挥几下（wave）、把手收回去再挥（after）、不挥（难过、生气的时候）。 */
  readonly bye: 'wave' | 'after' | null;
  /** 手抬得低多少，0..1。 */
  readonly low: number;
  readonly style: HandStyle;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const lean = (p: HalfPersonality | null, key: keyof HalfPersonality): number => { const v = p?.[key]; return typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 4) : 1; };
/** 难过、生气时哪一种脾气：撒娇的还是把手伸过来，只是低；爱闹的嘴硬，只伸一根小指；谨慎的多半先不伸，伸也只是小指。 */
export function halfTemper(p: HalfPersonality | null): 'close' | 'proud' | 'wary' {
  const close = Math.max(lean(p, 'close'), lean(p, 'comfortable')), playful = lean(p, 'playful'), cautious = lean(p, 'cautious');
  if (cautious > close && cautious >= playful) return 'wary';
  return playful > close ? 'proud' : 'close';
}

/** 这一次怎么伸：用途、多早、等多久、合上后停多久、抬多高。心情在基线上（没有读数也一样）时就是 HALF_KNOBS 里平时的样子。 */
export function halfManner(when: HalfWhen, use: HandUse, her: HalfHer, knobs = HALF_KNOBS): HalfManner {
  const mood = her.mood, missing = mood ? clamp((mood.M - 30) / 50, 0, 1) : 0, near = Math.max(0, liftOf(mood, 'O')), sleepy = sleepyOf(mood), glad = Math.max(0, liftOf(mood, 'D'));
  const quick = 1 - 0.6 * missing + 0.9 * sleepy + (her.low ? 0.8 : 0);
  let shown = use, low = clamp(0.75 * sleepy, 0, 1);
  if (her.low) {
    const temper = halfTemper(her.personality);
    if (temper !== 'close') shown = 'pinky';
    low = Math.max(low, temper === 'close' ? 0.6 : 0.8);
  }
  return { use: shown, bye: when === 'return' || her.low ? null : shown === 'high-five' ? 'wave' : 'after', delayMs: Math.round(knobs.delayMs[when] * quick),
    waitMs: Math.round(Math.min(knobs.waitMaxMs, knobs.waitMs[when] * (1 + 0.6 * missing + 0.25 * near) * (her.low ? 0.8 : 1))),
    closeMs: Math.round(knobs.closeMs + knobs.closeO * near + knobs.closeM * missing), low: Math.round(low * 100) / 100,
    style: { ...NEUTRAL_HAND_STYLE, hesitant: her.low, sleepy: sleepy >= 0.5, lively: her.low || sleepy >= 0.5 ? 0 : Math.round(clamp(glad, 0, 1) * 100) / 100 } };
}
