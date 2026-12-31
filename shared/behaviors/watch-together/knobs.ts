/**
 * 功能：一起看，像坐在旁边（I-126、I-047，docs/claude/2026-12-23-watch-together.md）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 * 这些都只是试用值。
 */
import { earlyOn } from '../../foundation/early-features';

export interface WatchTogetherKnobs {
  readonly enabled: boolean;
  readonly scene: {
    readonly recentSeconds: number;
    readonly earlierSeconds: number;
    readonly nowSeconds: number;
    readonly stillShare: number;
    readonly gistChars: number;
    readonly seenChars: number;
    readonly wordsChars: number;
    readonly lastLineChars: number;
  };
  readonly feelFrom: number;
  readonly hazyFrom: number;
  readonly pace: { readonly enabled: boolean; readonly burst: number };
}

export const WATCH_TOGETHER_KNOBS: WatchTogetherKnobs = Object.freeze<WatchTogetherKnobs>({
  // 用户可能怎么说：陪看很出戏，像在念报告
  // 怎么调：开着时，陪看、陪听给她的是一小段她记得的事，不是一行行记录。默认关
  enabled: false,

  scene: {
    // 用户可能怎么说：她老念好一会儿以前的台词
    // 怎么调：最近多少秒的话算"刚才"
    recentSeconds: 90,
    // 用户可能怎么说：才过了两三分钟，前一幕她就忘了
    // 怎么调：前一幕的画面最多往回记多少秒（更早的由前情接上）；她很困时只记得上面那么久
    earlierSeconds: 300,
    // 用户可能怎么说：画面都换了她还当是现在
    // 怎么调：多少秒以内看到、而且没换过的画面，才说成"这会儿"；你只"嗯……"一声时，也只有这么久以内的那一句才带给她
    nowSeconds: 25,
    // 用户可能怎么说：镜头都切了她还当是同一幕／画面没动她却说是刚才的
    // 怎么调：缩略图里变了的点少于多大一部分（0～1），才算还是同一个画面；比「画面变了要不要再看」（0.3）严得多，拿不准就按过去的说
    stillShare: 0.08,
    // 用户可能怎么说：她不记得前面演了什么／前情太长
    // 怎么调：前情最多多少字
    gistChars: 120,
    // 用户可能怎么说：画面说得太细
    // 怎么调：一处画面最多多少字
    seenChars: 70,
    // 用户可能怎么说：她记不住台词／她老念台词
    // 怎么调：聊剧时、问细节时，最多带多少字的原话
    wordsChars: 300,
    // 用户可能怎么说：刚开始看，她什么都不知道
    // 怎么调：平时不带原话；你只叹一声、笑一声，或者前情和画面都还没有时，只留最后这么多字
    lastLineChars: 40,
  },

  // 用户可能怎么说：她怎么老说自己看得入神／看不出她看得投入
  // 怎么调：心情离她平时多远（0～1），才提一句她看得怎么样
  feelFrom: 0.24,
  // 用户可能怎么说：她困了还什么都记得／她稍微困一点就忘
  // 怎么调：困到什么程度（0～1），前面那段就变模糊
  hazyFrom: 0.6,

  // 用户可能怎么说：看久了她就不知道画面在演什么
  // 怎么调：enabled＝把每小时 30 次看画面摊开用（总数不变），不在头几分钟用完；burst＝一开始可以连着看几次。
  //        改的是看画面的时机，原来的做法是确认过的，所以单独关着，等用户点头
  pace: { enabled: false, burst: 8 },
});

let override: boolean | null = null;
/** Tests and the demo page. */
export function setWatchTogetherOn(on: boolean | null): void { override = on; }
export const watchTogetherOn = (): boolean => override ?? (WATCH_TOGETHER_KNOBS.enabled || earlyOn('watch-together'));
