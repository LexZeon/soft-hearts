/**
 * 功能：全屏里也能调镜头（I-271）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * "多大"和站位用的是同一个说法：她整个人的高度占屏幕可用高度的比例（shared/unbound/screen-terms）。
 */
export interface CameraViewKnobs {
  readonly enabled: boolean;
  readonly halfSize: number;
  readonly fullSize: number;
  readonly lowSize: number;
  readonly lowPitchDeg: number;
  readonly easeRate: number;
  readonly handRate: number;
  readonly turnRate: number;
  readonly answerGapMinutes: number;
  readonly answerAfterS: number;
}

export const CAMERA_VIEW_KNOBS: CameraViewKnobs = Object.freeze<CameraViewKnobs>({
  // 用户可能怎么说：全屏里也想调镜头
  // 怎么调：总开关，默认关（登记在 shared/foundation/early-features.ts 的 camera-unbound）
  enabled: false,
  // 用户可能怎么说：「半身」太近／太远
  // 怎么调：点「半身」后她整个人有几个屏幕高（1.75 = 从头顶到大腿根）
  halfSize: 1.75,
  // 用户可能怎么说：「全身」没站满／顶到上面了
  // 怎么调：点「全身」后她占屏幕可用高度的几成
  fullSize: 0.92,
  // 用户可能怎么说：「仰一点」里她太小／太大、正好切在脚踝上不好看
  // 怎么调：点「仰一点」后她整个人有几个屏幕高（1.4 = 从头顶到膝盖上面；1.1 左右会切在脚踝）
  lowSize: 1.4,
  // 用户可能怎么说：「仰一点」仰得太多／看不出来
  // 怎么调：从下往上看的角度（度，负数是从下往上）
  lowPitchDeg: -18,
  // 用户可能怎么说：点了预设镜头走得太快／太慢
  // 怎么调：弹簧系数，3.8 ≈ 一秒半到位；越大越快
  easeRate: 3.8,
  // 用户可能怎么说：拖的时候镜头跟手慢半拍／太硬
  // 怎么调：手在拖的时候跟手的快慢，越大越紧
  handRate: 22,
  // 用户可能怎么说：她要走的时候转身太快／太慢
  // 怎么调：你把她转到侧面以后，她起步时转回走路方向、站定时转回去的快慢
  turnRate: 5,
  // 用户可能怎么说：一拉近她就走过来，太频繁
  // 怎么调：你拉近看她以后，她自己往前走一步这件事最少隔几分钟
  answerGapMinutes: 8,
  // 用户可能怎么说：我一点她就动，像是镜头带着她走／她反应太慢
  // 怎么调：你拉近看她以后，过几秒她才自己走这一步（镜头约一秒半停稳，要比它长，才看得出是她自己过来）
  answerAfterS: 1.9,
});
