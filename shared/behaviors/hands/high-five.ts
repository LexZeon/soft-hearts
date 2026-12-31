/**
 * 她在回复里自己写的击掌（I-309，docs/claude/2026-12-25-more-finished.md）。纯规则。
 *
 * 以前：程序拿一张词表认「你说做完了」，认出来就替她抬手。词表越补越长，「晚点做完」「基本做完了」照样算做完。现在：你的原话照常给她，
 * 她在这一条回复里自己写不写 ⟪high-five⟫；程序不认你的字，也不告诉她什么时候该写。
 */
export const HIGH_FIVE_MARK = 'high-five';

/** 一条说完的回复里的 ⟪…⟫ 记号里有没有这一个。 */
export const highFiveWritten = (bodies: readonly string[] | null | undefined): boolean =>
  (bodies ?? []).some(body => typeof body === 'string' && body.trim().toLowerCase() === HIGH_FIVE_MARK);

/** 这个记号是什么、写了会怎样，和今天抬过几次手（含猜拳后的）。只有事实。 */
export function highFiveLine(language?: string | null, raised = 0, lastMinutes?: number): string {
  if (language === 'en') return 'Hidden marker ⟪high-five⟫ (at most once in a reply; never shown or read aloud): once your reply is finished you raise your open palm for a high five, '
    + 'and the user meets it by touching your hand; if they do not, you lower it yourself after a few seconds.'
    + (raised > 0 ? ` Today you have raised your hand for a high five ${raised === 1 ? 'once' : `${raised} times`}${lastMinutes === undefined ? '' : `, the last time ${lastMinutes} minutes ago`}.` : '');
  return '看不见的记号⟪high-five⟫（一条回复最多一个，不显示、不朗读）：这条回复说完，你把手心抬起来等用户击掌，用户碰一下你的手就击上了；不碰，过几秒你自己放下。'
    + (raised > 0 ? `今天你抬手等过 ${raised} 次击掌${lastMinutes === undefined ? '' : `，上一次是 ${lastMinutes} 分钟前`}。` : '');
}

/** 她写了以后怎样了，下一轮告诉她一次：击上了，或没做成（手占着、被打断、这个身体抬不起来）。用户没碰，从不提。 */
export type HighFiveNews = 'met' | 'not-done';
export function highFiveNewsLine(news: HighFiveNews, language?: string | null): string {
  if (language === 'en') return news === 'met' ? 'After an earlier reply of yours you raised your palm and the user met it: a high five.' : 'You wrote ⟪high-five⟫ in an earlier reply; that high five did not happen.';
  return news === 'met' ? '前面一次回复说完，你抬起手，用户碰上了，你们击了掌。' : '前面一次回复里你写了⟪high-five⟫，那次击掌没做成。';
}
