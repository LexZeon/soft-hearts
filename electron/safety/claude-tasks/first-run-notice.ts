// What turning Claude tasks on shows first (R20), in the interface language. No Electron import, so a test can read it.
import type { MessageBoxOptions } from 'electron';
import { SLOT_AGENTS } from '../../../shared/foundation/edition.mjs';
import { t } from '../../../shared/foundation/ui-language';

export function firstRunNotice(platform: NodeJS.Platform = process.platform): Pick<MessageBoxOptions, 'title' | 'message' | 'detail'> {
  const { program, name } = SLOT_AGENTS.tasks;
  return {
    title: t('soft hearts · 允许桌宠通过 {program} 帮你做事', { program }),
    message: t('开启前请先看一下：'),
    detail: [
      t('· 桌宠会把你交代的事交给你本机的 {program}，只在你选定的一个文件夹里做。', { program }),
      t('· 读取这个文件夹里的文件会自动放行；修改文件和运行命令，每一次都会先在控制窗口里问你，120 秒不回应就算拒绝。'),
      t('· 不能联网查资料，也不能碰文件夹以外的文件。但你批准的命令会以你的身份运行。'),
      platform === 'win32'
        ? t('· 注意：Windows 上的 {program} 没有沙箱。批准一条命令，就等于你自己在终端里运行它。', { program })
        : t('· 注意：任务没有启用沙箱。批准一条命令，就等于你自己在终端里运行它。'),
      t('· 用的是你自己的 {name} 额度。随时可以在「{name} 任务」里关掉。', { name }),
    ].join('\n'),
  };
}
