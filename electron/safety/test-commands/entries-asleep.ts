/**
 * I-078 step 4 (docs/claude/2026-12-23-falling-asleep.md): watch her fall asleep now, and call her softly, without waiting for her to be
 * tired. Looks only (electron/mood/sleep-look.ts); with 「慢慢睡过去」 off they say so and do nothing.
 */
import { fallingAsleepOn } from '../../../shared/mood';
import { t } from '../../../shared/foundation/ui-language';
import type { TestFatiguePhase } from '../../../shared/foundation/mood-presets';
import type { TestEntry } from './entries';

export interface AsleepDeps { mood: { fatigue(phase: TestFatiguePhase | null): boolean } }
const OFF = '（测试：“慢慢睡过去”还没打开，先到设置里“实验功能”打开它，再重开一次。）', NOBODY = '（测试：现在没有正在陪你的角色，或者不在开发者模式。）';

export function asleepEntries(deps: AsleepDeps): TestEntry[] {
  const look = (phase: TestFatiguePhase, done: string) => () => t(!fallingAsleepOn() ? OFF : deps.mood.fatigue(phase) ? done : NOBODY);
  return [
    { id: 'MOOD.fallingAsleep', name: '慢慢睡着', summary: '让她从现在起慢慢睡过去：坐下点头、躺好挪一挪、看你一眼、合眼、呼吸变长（只是样子；叫她一声会迷糊一下，“醒醒”叫醒；15 分钟后自己恢复）',
      aliases: ['慢慢睡着', '慢慢睡过去', '看她睡着', '她慢慢睡着'],
      run: look('falling-asleep', '（测试：她开始犯困了，大约半分钟睡着。跟她说句话她会迷糊一下，“醒醒”叫醒，或打“测试：恢复心情”。）') },
    { id: 'MOOD.stirred', name: '叫她一声', summary: '她睡着时轻轻叫她一声的样子：迷糊一下，认出你，看你一会儿，又睡回去（只是样子；15 分钟后自己恢复）',
      aliases: ['叫她一声', '轻声叫她', '迷糊一下', '半梦半醒'],
      run: look('stirred', '（测试：她被你叫得迷糊了一下，十来秒后又睡回去，或打“测试：恢复心情”。）') },
  ];
}
