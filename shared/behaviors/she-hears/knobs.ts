/**
 * 功能：她自己听懂你想改哪项设置（I-316，用户的版本里开，发给别人的默认关）
 *
 * 旋钮文件：能调的值都在这里。每个旋钮上面一行"用户可能怎么说"，下面可选一行"怎么调"；
 * handbook/knobs.md 那张"想改什么 → 改哪里"的表由 `node scripts/list-knobs.mjs` 从这些行生成，别手改那张表。
 *
 * 读法：她听出你想改点什么时，在回复最后留一个你看不见的记号；应用这才拿你的原话问一次小模型是哪一项（electron/brain/she-hears/）。
 * 没留记号的话不多问。到了每天的上限就当没听见：她照常回话，不出卡，也不提示。
 */
export interface SheHearsKnobs {
  readonly callsPerDay: number;
  readonly pastedLineMaxChars: number;
}

export const SHE_HEARS_KNOBS: SheHearsKnobs = Object.freeze<SheHearsKnobs>({
  // 用户可能怎么说：今天让她改了好多次设置，后来她只答应、不出卡片了
  // 怎么调：一天最多为"想改哪一项"问几次小模型（重开应用会重新数）；调大更费一点用量
  callsPerDay: 60,
  // 用户可能怎么说：我用的语音输入软件是把字贴进框里的，她听不懂我想改设置了；我贴了一小段别人的话，她却当成是我说的
  // 怎么调：整条消息就是一次粘贴、只有一行、不超过这么多字，才当成用户自己说的（不少语音输入工具靠粘贴把话放进框里）；调小更严，0 是贴进来的一律不算。
  //         打开麦克风、电话、摄像头、屏幕、键盘、窗口这几类不看这个数：贴进来的一律不给卡
  pastedLineMaxChars: 60,
});
