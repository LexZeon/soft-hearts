/**
 * 功能：打电话时你一开口她就停下来听（I-250 通话大修第 1～3 步；默认关，实验功能「打电话时更会听」）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 起因：打电话时难打断；说完整一句她才停。2026-11-27 按推荐定下：你一开口她先停下来听，没事再接着说；喊"停""等等"马上停；"嗯嗯"附和她顿一下接着说。
 *
 * 读法：
 *  - 她在说、你开口：她的声音淡出、停在原地，这条回复还在（src/voice/voice-call/call-yield.ts）。
 *  - 你还在说的时候，本机每隔 probe.everyMs 把到目前为止的声音认一遍，只用来判断停不停（electron/voice/voice-call/over-her.ts）：
 *    认出叫停词，或者够字数（shared/behaviors/interrupt/ 的 minChars）就真的停；认出的字不发给她、不存、不显示。
 *  - 只是"嗯""啊"、半个词、她自己的回声、什么都没认出来：顿 takeUp 那么久，从停下的地方接着说。
 *  - 她停下来听的时候头往一边轻轻一歪，接着说时回来（./ear.ts；只在桌宠窗口）。
 *  - 接着说得快还是慢，看她此刻的心情和她平时是什么样的人（./take-up.ts）。
 */
export interface CallListenKnobs {
  readonly probe: { readonly firstMs: number; readonly everyMs: number };
  readonly hold: { readonly endMs: number; readonly shortMs: number; readonly idleMs: number; readonly quietMs: number; readonly verdictMs: number };
  readonly jumpy: { readonly wasted: number; readonly of: number };
  readonly ear: { readonly headRad: number; readonly neck: number; readonly inS: number; readonly outS: number; readonly quickS: number; readonly capS: number; readonly close: number; readonly tense: number; readonly sleepy: number; readonly nature: number; readonly hurt: number };
  readonly takeUp: { readonly beatMs: number; readonly minMs: number; readonly maxMs: number; readonly eager: number; readonly unsure: number; readonly sleepy: number; readonly nature: number };
}

export const CALL_LISTEN_KNOBS: CallListenKnobs = Object.freeze<CallListenKnobs>({
  probe: Object.freeze({
    // 用户可能怎么说：我喊"停"，她还要等一下才停
    // 怎么调：她停下来听以后，过多少毫秒第一次认你说了什么；太小了只听到半个字
    firstMs: 250,
    // 用户可能怎么说：（一般不用改）打电话插话时电脑有点卡
    // 怎么调：你还在说的时候，每隔多少毫秒再认一遍（上一遍没认完就跳过）
    everyMs: 300,
  }),
  hold: Object.freeze({
    // 用户可能怎么说：我就"嗯"了一声，她停了好久才接着说
    // 怎么调：她停着听你的时候，你安静多少毫秒就算这一小段说完、拿去认（她真的停了以后照平时的规矩等你说完）
    endMs: 340,
    // 用户可能怎么说：我话说到一半想一下，她就当我说完了
    // 怎么调：有人声的部分不超过多少毫秒才算"一小段"（用上面那个短的）；更长的照平时等
    shortMs: 800,
    // 用户可能怎么说：旁边一点声音，她就愣住好一会儿
    // 怎么调：停下来以后一直没有人声，过多少毫秒就接着说
    idleMs: 700,
    // 用户可能怎么说：我说到一半停一下，她就又说起来了
    // 怎么调：听到过人声以后，安静多少毫秒还没有结果就接着说（保险，不让她一直不出声）
    quietMs: 6000,
    // 用户可能怎么说：我"嗯"了一声，她过了好久才接着说
    // 怎么调：你这段话交给识别以后，最多等多少毫秒的结果
    verdictMs: 3000,
  }),
  jumpy: Object.freeze({
    // 用户可能怎么说：外放打电话，她老是自己一顿一顿的
    // 怎么调：一通电话里最近 of 次停下有 wasted 次是白停（回声、杂音、没人说话），这一通就不再停，改回放低声音
    wasted: 3,
    of: 4,
  }),
  ear: Object.freeze({
    // 用户可能怎么说：我插话时她头歪得太大了，像在卖萌 / 她停下来了，可看不出在听我说
    // 怎么调：停下来听你时头往一边歪多少（弧度，0.115 ≈ 6.5 度）；脖子再跟着歪它的几成
    headRad: 0.115,
    neck: 0.45,
    // 用户可能怎么说：她歪头歪得太突然 / 慢吞吞的
    // 怎么调：歪过去、回来各用多少秒；quickS 是被拉走、睡着这类时候
    inS: 0.24,
    outS: 0.6,
    quickS: 0.3,
    // 用户可能怎么说：我说了好长一段，她一直歪着头
    // 怎么调：最多歪多少秒
    capS: 20,
    // 用户可能怎么说：她跟我亲近的时候和平时听我说话一个样
    // 怎么调：亲近（O）比她平时高 / 低时，歪得多 / 少几成
    close: 0.4,
    // 用户可能怎么说：她紧张的时候还歪着头，不像紧张
    // 怎么调：压力（C）比她平时高时，最多少歪几成
    tense: 0.6,
    // 用户可能怎么说：她困的时候歪头还那么利索
    // 怎么调：困（A）的时候，歪过去最多慢几成
    sleepy: 0.6,
    // 用户可能怎么说：亲人的和冷淡的角色听我说话一个样
    // 怎么调：角色卡上的亲近（O 的平时值）每离 50 多远，就多歪或少歪几成
    nature: 0.5,
    // 用户可能怎么说：她在跟我闹别扭，怎么还歪着头听
    // 怎么调：闹别扭的时候只歪平时的几成
    hurt: 0.25,
  }),
  takeUp: Object.freeze({
    // 用户可能怎么说：我"嗯"完她接得太急，像没在听 / 太慢，像卡住了
    // 怎么调：听出你只是在应声以后，平时停多少毫秒再接着说
    beatMs: 320,
    // 用户可能怎么说：（一般不用改）
    // 怎么调：再急也至少停这么久、再慢也不超过这么久
    minMs: 160,
    maxMs: 700,
    // 用户可能怎么说：她兴奋的时候接话还是慢吞吞的
    // 怎么调：精神（N）和愉快（D）比她平时高时，最多快几成
    eager: 0.45,
    // 用户可能怎么说：她紧张的时候接得很利索，不像紧张
    // 怎么调：压力（C）比她平时高时，最多慢几成（怕打断了你）
    unsure: 0.6,
    // 用户可能怎么说：她困的时候接得很快，不像困
    // 怎么调：困（A）的时候，最多慢几成
    sleepy: 0.5,
    // 用户可能怎么说：活泼的和安静的角色接话一个样
    // 怎么调：角色卡上的精神（N 的平时值）每离 50 多远就快或慢几成：0.4 = 最活泼的快四成、最安静的慢四成
    nature: 0.4,
  }),
});
