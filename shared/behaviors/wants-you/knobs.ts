/**
 * 功能：她也希望你多陪陪她：吃醋和好奇的样子（I-312，默认关，实验功能）
 * 多深、多久、怎么哄好在 shared/foundation/mood-wants.ts 的 WANTS_KNOBS；一拍一拍的先后在 beats.ts。The numbers. Angles in rad (pitch + = down, yaw + =
 * her left, roll + = toward her left shoulder, torso pitch + = leaning to you), hips and shoulders as shares of her height, her clasped hands in arm lengths
 * (joined-hands.ts), face amounts 0–1; all at size 1. `side` mirrors the sided ones (pose.ts).
 *
 * Told apart by what she DOES, whatever her temperament (three who had no part in it read the first round, 2026-12-26: a pose held for nine seconds, a hand
 * left in the air and a curious face with narrow eyes were what they could not read):
 *  - jealous: over there, a full cheek and a mouth drawn to one side, a look at whether you see it, off again, then she comes in and looks up: stay with me;
 *  - curious: a blink and open eyes, nearer with her hands up at her chest, a thought off to one side, and the head over to the other side. Never narrow
 *    eyes, never turned away: that was read as displeased.
 * Her weight goes on one leg (`curve`: hips out, shoulders back over them), she does not tip as one stick, and no further than she could stand. Curious, her two hands stay together and go as one; jealous, one holds her other arm.
 */
export const WANTS_CHANNELS = ['pout', 'aside', 'puff', 'knit', 'worry', 'narrow', 'browUp', 'wide', 'open', 'lids', 'smile', 'blush', 'pitch', 'yaw', 'roll', 'neckPitch', 'neckYaw',
  'torsoPitch', 'torsoYaw', 'trunk', 'curve', 'hipForward', 'shouldersUp', 'shouldersForward', 'pairSide', 'pairUp', 'pairOut', 'pairTip', 'hold', 'eyeYaw', 'eyePitch', 'atUser', 'recenter', 'hush', 'sway', 'fidget'] as const;
export type WantsChannel = typeof WANTS_CHANNELS[number];
export type WantsPose = Record<WantsChannel, number>;
export type WantsPart = Partial<WantsPose>;

/** 直说 / 嘴硬 / 安静: three ways, mixed by her dispositions (weights.ts); nobody is only one of them. */
export const WANTS_WAYS = ['direct', 'stubborn', 'quiet'] as const;
export type WantsWay = typeof WANTS_WAYS[number];

interface WayLook {
  readonly jealous: WantsPart; readonly curious: WantsPart;
  /** The two moments of it that are hers most: off again, and coming to you. Added to what beats.ts leaves of the look. */
  readonly hmph: WantsPart; readonly ask: WantsPart;
  /** Off again: which way her head and hips go then, of the look's own way (−: over to the other side), and her eyes shut for it. */
  readonly rock: number; readonly shut: number;
  /** Coaxed: the small pride of it, for a moment. */
  readonly eased: WantsPart;
  /** Settled: seconds until something of it comes again. */
  readonly every: number;
  readonly pace: number;
}
/** A turn with her eyes still on you: her head keeps about two fifths of the yaw asked for here (eye-head.ts gives the rest back to the look). */
export const WANTS_WAY: Readonly<Record<WantsWay, WayLook>> = Object.freeze({
  // Says it with all of her: hips out, head over the other way, cheeks full; rocks to the other side; then right up to you.
  // 用户可能怎么说：直说的那种吃醋看不出来／太夸张
  // 怎么调：roll 是歪头，curve 是胯往一边（重心在一条腿上），torsoPitch 是往你这边靠，pout 和 puff 是撅嘴鼓脸，pair 开头的是交握的两只手去哪
  direct: {
    jealous: { pout: 1, aside: 0.5, puff: 1, blush: 0.05, knit: 0.65, narrow: 0.75, pitch: 0.06, roll: -0.2, neckPitch: -0.05, torsoPitch: 0.14, yaw: 0.45, torsoYaw: 0.16, lids: 0.16, trunk: -0.21, curve: 1, hipForward: 0, shouldersUp: 0.01, hold: 1, eyePitch: -0.05, sway: 1, fidget: 0.4 },
    hmph: { pitch: -0.1, knit: 0.1 }, ask: { torsoPitch: 0.13, hipForward: -0.015, knit: -0.2, narrow: -0.15, pitch: 0.12, eyePitch: -0.16 }, rock: -0.6, shut: 0,
    curious: { browUp: 1, wide: 0.7, open: 0.95, roll: 0.24, neckPitch: -0.1, pitch: -0.02, torsoPitch: 0.2, curve: -0.4, hipForward: 0.006, pairUp: 0.46, pairTip: 1, pairOut: 0.04, sway: 0.75, fidget: 0.5 },
    eased: { smile: 1, blush: 0.3, pitch: -0.05, roll: 0.16, torsoPitch: 0.06, curve: -0.4, pairUp: 0.12, pairTip: 0.3, sway: 0.7 }, every: 3.6, pace: 1.15,
  },
  // Her face says "I am not": chin up, tipped away; her eyes are on you all the same. Off again with her eyes shut; then she gives in, a little.
  // 用户可能怎么说：嘴硬的那种吃醋像生气／看不出来
  // 怎么调：pitch 往下是抬下巴，yaw 是脸别开多少（看见的比写的小）；knit 是皱眉；shut 是「哼」那一下闭眼多久（秒）
  stubborn: {
    jealous: { pout: 1, aside: 1, puff: 1, blush: 0.06, knit: 0.85, narrow: 0.55, pitch: -0.32, yaw: 0.85, roll: -0.3, neckPitch: -0.08, neckYaw: 0.12, torsoPitch: 0.06, torsoYaw: 0.36, trunk: -0.24, curve: 1.15, hipForward: 0, hold: 1 },
    hmph: { pitch: -0.12, yaw: 0.2, shouldersUp: 0.012 }, ask: { torsoPitch: 0.13, hipForward: -0.015, knit: -0.4, narrow: -0.25, pitch: 0.12, yaw: 0.1, eyePitch: -0.08 }, rock: 1, shut: 0.75,
    curious: { browUp: 1, wide: 0.8, open: 0.75, roll: 0.25, neckPitch: -0.09, pitch: 0.02, torsoPitch: 0.17, curve: -0.3, hipForward: 0.005, pairUp: 0.22, pairTip: 0.6, pairOut: 0.03, sway: 0.45, fidget: 0.4 },
    eased: { smile: 1, blush: 0.3, pitch: -0.08, yaw: 0.3, roll: 0.07, lids: 0.12, curve: -0.3, pairUp: 0.05 }, every: 3.7, pace: 1.05,
  },
  // Says nothing: small, her shoulders drawn up, her face turned off and her eyes back on you from its corner, a frown and a full cheek. Her head hanging,
  // looking up at you from under sad brows, was read as hurt by both who saw it cold (2026-12-27): that one waits to be asked, this one lets you see it.
  // 用户可能怎么说：安静的那种吃醋像难过／看不出来
  // 怎么调：pitch 是低头，worry 是愁眉，eyePitch 往下是从下面看你；这几个大了就像委屈。yaw 是别开脸，knit 是皱眉，narrow 是眯眼；shoulders 开头的是缩肩
  quiet: {
    jealous: { pout: 1, aside: 0.45, puff: 1, blush: 0.03, knit: 0.95, narrow: 0.75, pitch: 0.1, roll: -0.19, yaw: 0.6, neckYaw: 0.08, torsoPitch: 0.06, torsoYaw: 0.34, trunk: -0.2, curve: 0.5, hipForward: 0, shouldersUp: 0.042, shouldersForward: 0.015, hold: 1, eyePitch: -0.06, fidget: 1 },
    hmph: { pitch: 0.02, yaw: 0.1, torsoYaw: 0.1, puff: 0.1 }, ask: { torsoPitch: 0.12, hipForward: -0.012, yaw: 0.12, narrow: -0.1, eyePitch: -0.05 }, rock: 1, shut: 0,
    curious: { browUp: 1, wide: 0.65, open: 0.8, pitch: 0.03, roll: 0.245, neckPitch: -0.06, torsoPitch: 0.15, curve: -0.35, hipForward: 0.005, pairUp: 0.32, pairTip: 0.95, pairOut: 0.03, eyePitch: -0.05, sway: 0.5, fidget: 0.6 },
    eased: { smile: 0.95, blush: 0.4, pitch: 0.05, roll: 0.15, lids: 0.08, curve: -0.3, pairUp: 0.16, pairTip: 0.5, eyePitch: -0.06 }, every: 3.4, pace: 0.85,
  },
});

/** One leg carries her (`curve` 1): her hips over it (a share of her height), that hip up, her waist and chest bent back over it (rad). The proportions of ../stance. */
export const WANTS_CURVE = Object.freeze({ lateral: 0.022, hipTilt: 0.13, waistBend: 0.05, chestBend: 0.17,
  /** Past `free` of it she sinks a little into that hip (a share of her height for each 1 more): with that hip up her leg was at its full length, and a straight leg snaps as it bends again (1.25° in one frame, 2026-12-27). */
  free: 0.3, sink: 0.018,
  // 用户可能怎么说：她歪着像要倒，看不出哪条腿在站
  /** The leg that does not carry her: its heel off the floor (rad), all of it from this much of the curve on. */
  heel: 0.42, whole: 0.35,
  // 用户可能怎么说：几个人一起站着时，她朝旁边歪着像要倒
  /** Somebody is beside her and she stands on both feet, near together (full screen: no leg of hers to lean over): so much of her trunk's lean is left. */
  beside: 0.5,
  /** Her trunk's share with no legs to hold (a model without leg IK). */
  alone: 0.45,
  // 用户可能怎么说：穿长外套的她歪着时，胯那里鼓出一个包／像一块板子斜着
  /** Under a gown or a long coat (src/stage/worn.ts): cloth is one stiff piece from her waist to its hem, so a hip that goes up under it stands out as a corner, and what her legs do is not seen. Of her hips' tilt (her stance's too) this much is taken out, of her trunk's lean this much. */
  gown: { tilt: 0.75, trunk: 0.45 },
  /** Her stance has that hip up already: of the tilt asked for here so much is left out, at a hip `stood` (rad) up. Both in full, a thigh came through a skirt. */
  stood: 0.166, spare: 0.75 });

/** `trunk` 1: how it is shared between her waist and her chest: over the hips that go out one way her upper body leans the other, a bow and not a stick; one shoulder is up by it. */
export const WANTS_TRUNK = Object.freeze({ waist: 0.4, chest: 0.6 });

export const WANTS_LOOK = Object.freeze({
  // 用户可能怎么说：不同角色吃醋像一个人／差太远
  // 怎么调：小 → 更偏向一种，大 → 三种更匀
  mix: 14,
  /** Depth → size: this deep is the table's; at the least that shows, `shallow`; the deepest, `deepest`. */
  // 用户可能怎么说：一点点小事她也闹一整套／小小吃个醋看不出来
  // 怎么调：shallow 是最浅的时候身子做几成；face 是脸跟着变小几成（脸在小窗里只有四十个像素，不能小太多）；few 是比这个浅就只撅嘴、看你一眼，不「哼」也不凑过来
  fullDepth: 50, shallow: 0.42, deepest: 1.25, face: 0.5, few: 26,
  card: { perPoint: 0.004, low: 0.82, high: 1.15 },
  /** Against her own baseline (−1 … 1): N bigger and quicker, O nearer to you and more often on you, C a tighter mouth and eyes, D and E more of the pride when made up with. */
  lively: { size: 0.22, speed: 0.4 }, close: { lean: 0.5, glance: 0.35 }, tense: 0.35, glad: 0.4,
  tired: { from: 0.5, full: 0.9, drowsy: 0.8, size: 0.35, speed: 0.4, lids: 0.22 },
  /** Where "over there" is when nobody is there: a little past you (rad); `most`: the furthest her eyes go to someone who is. */
  there: { yaw: 0.3, pitch: -0.02, most: 0.5, head: 0.3 },
  /** A small twist where she stands (rad, a share of her height, a second), for `on` seconds, then still until `every`. */
  sway: { turn: 0.1, hip: 0.3, pair: 0.07, hz: 0.5, on: 4, every: 9 },
  /** Her hands turn a little against each other's hold (arm lengths, rad), and her head is never quite still while it is on her (rad): two slow waves each, so neither repeats to the eye. */
  fidget: { side: 0.012, up: 0.008, tip: 0.1, hz: [0.9, 1.43] }, drift: { roll: 0.016, pitch: 0.012, hz: [0.23, 0.37] },
  /** Coaxed by steps: how much of her turn and of the looks away go first, how much of the cheek stays. */
  coaxed: { turn: 0.8, away: 0.85, cheek: 0.45 },
  // Coaxed all the way (s from then): her eyes, the pride, a slow blink, and standing a little nearer.
  // 用户可能怎么说：哄好了看不出来／得意太久
  eased: { pride: [0.9, 1.9, 4.2, 5.6], stubbornLook: [0.45, 1.05], blinkAt: 2.3, blink: 0.75, nod: 0.11, nearFrom: 1.2, nearFade: 8, near: { torsoPitch: 0.05, hipForward: 0.004, neckPitch: -0.03 } },
  omega: { /** Over to her other side, with her weight (window-stance.ts moves it in about two seconds). */ side: 2.5, /** From one arm to the other. */ grip: 1.75, body: 4.2, head: 5, /** 用户可能怎么说：她正吃醋、脸偏着，我说了险话，她过一会儿才转过来看我。怎么调：你有危险时她多快把脸转回来。 */ toYou: 11, face: 5, eyes: 12, cheek: 3.2, touchedFace: 14 },
  furthest: 0.8, least: 0.35, settle: 1.2,
  /** Her side is still open for this long (s), her body has only begun: a leg changed now (she often does, just as her mood turns) is gone with at once, or she stood upright for the first two seconds of it (2026-12-27). */
  sideSettles: 1.6,
  /** The arm she holds stays the one for this long (s); before her hand is on it, it may still be the other. */
  gripStays: 7, gripSettles: 0.35,
  /** From how much of it on she takes hold, and below how much she lets go. */
  grips: { on: 0.5, off: 0.3 },
  /** What is left of her body's part, her face's and her looks away while something else has her. A hand on her: it goes along, it does not hold against it. */
  yields: { none: { body: 1, face: 1, away: 1 }, touched: { body: 0.25, face: 0.3, away: 0 }, speaking: { body: 0.85, face: 1, away: 0.55 }, shown: { body: 0.55, face: 0.25, away: 0.4 } },
  usualRecenter: 0.9,
  // 用户可能怎么说：小窗里看不见她撅嘴／嘴张着像在说话
  /**
   * Curious: her small round mouth is a moment, not a face (held through three beats she looked vacant, 2026-12-27): `open` says in which beat, from when and for how long
   * (s, of all of it); between them it is shut but for `shut`. Her eyes go about over you meanwhile (rad), a new place every `every` seconds, and her head and chest give a little with a thought.
   */
  wonders: { shut: 0.08, open: { lean: [0.1, 1.15, 1], wonder: [0.2, 0.75, 0.5], other: [1.05, 1.0, 0.85] } as Partial<Record<string, readonly [number, number, number]>>,
    look: { yaw: 0.085, pitch: 0.045, every: 0.95, places: [[0, 0], [1, -0.4], [0.2, 0.6], [-0.9, 0], [0, -0.8], [0, 0], [-0.7, 0.7], [0.8, 0.3]] }, bob: { head: 0.055, chest: 0.04, roll: 0.05 } },
  // 用户可能怎么说：她抬手时两只袖子围成一圈，看不见手
  /** A sleeve this wide (of her forearm's length; src/stage/worn.ts) counts as wide, from this much on wholly: her two hands go up this much less. */
  wideSleeve: { from: 0.33, full: 0.39, less: 0.6, /** From this much of it on she does not take hold of her arm: both hang at her sides. */ hangs: 0.5 },
  /** Half-shut eyes give this much way to lids that are low already (a sleepy hour): both in full, her eyes were slits under a frown, and it looked angry (2026-12-27, seven in the morning). */
  sleepy: 1.6,
  /** How open the pout is, of the model's 'o' or its 'u' (pose.ts says which). */
  arch: { o: 0.26, u: 0.42 },
  // 用户可能怎么说：她吃醋像委屈（眉毛是八字）／凶巴巴的
  /** VRoid brows (pose.ts FROWN), of her knit brow: how much more of the angry ones, and how much they are lifted back. */
  frown: { more: 0.85, lift: 0.75 },
  /** Of a pout, how much one cheek has more than the other. */
  oneCheek: 0.62,
});
