// 她自己的时间 (I-247 step 2): the words of the dialog that asks before the quota opens or grows (it spends the user's Claude usage).
// One text for both doors: a click on the control page (the host's own dialog) and the user's own Claude through the channel
// (set_setting her_own_time_quota, after the user's words). Pure; `tr` translates for the page's dialog, the channel passes its own.
import { OWN_TIME_KNOBS, type OwnTimeKnobs } from '../behaviors/own-time/knobs';
import { tierOf, type OwnTimeQuota } from './own-time';
import { ASSISTANT_NAME } from '../foundation/assistant-name';

type Tr = (source: string, ...values: readonly unknown[]) => string;
const plain: Tr = (source, ...values) => source.replace(/\{(\d+)\}/gu, (_m, i: string) => String(values[Number(i)] ?? ''));

/** The tier in words: 关 / 小 / 中 / 大. */
export function ownTimeQuotaWord(quota: OwnTimeQuota, tr: Tr = plain): string {
  return quota === 'off' ? tr('关') : quota === 'small' ? tr('小') : quota === 'medium' ? tr('中') : tr('大');
}

export function ownTimeRaiseConfirmation(from: OwnTimeQuota, to: OwnTimeQuota, tr: Tr = plain, knobs: OwnTimeKnobs = OWN_TIME_KNOBS): { title: string; detail: string } {
  const tier = tierOf(to, knobs);
  const title = from === 'off' ? tr('打开「她自己的时间」的额度？') : tr('把「她自己的时间」的额度调大？');
  const lines = [
    tr('从：{0}　改为：{1}', ownTimeQuotaWord(from, tr), ownTimeQuotaWord(to, tr)),
    tier ? tr('额度「{0}」：每周约 {1} 封信的用量，单件最多 {2} 封；用不完的最多带一周。', ownTimeQuotaWord(to, tr), tier.perWeek, tier.perPiece) : '',
    tr('打开后，在额度之内她会在你不在或闲着的时候自己写信，放进她的文件夹，用的是你的 {0} 用量，不再每次问你；超出额度的不做。', ASSISTANT_NAME),
    tr('一封信约等于 {0} 美元的等价用量（只量过一次，是估的）。你的订阅这一周用到约 {1}% 时，她自己起头的事先停。', knobs.letterUsd, Math.round(knobs.subscriptionStop * 100)),
    tr('你和她聊天、通话，以及内心循环、心情调整员这些已有的后台调用，都不算进这本账。'),
    tr('随时可以在控制窗口「她自己的时间」里调小、暂停或关掉，不用再确认。'),
  ];
  return { title, detail: lines.filter(Boolean).join('\n') };
}
