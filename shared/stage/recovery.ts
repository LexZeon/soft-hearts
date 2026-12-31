// 一键恢复桌宠 says what it did (docs/claude/2026-12-21-page-comes-back.md): closed steps, and the one sentence made of them, shared by the control
// window's notice and the agent channel's answer. Fixed words only.
export const RECOVERY_STEPS = ['reopened', 'home', 'shown', 'opaque', 'moved', 'resized', 'raised'] as const;
export type RecoveryStep = (typeof RECOVERY_STEPS)[number];

const WORDS: Readonly<Record<RecoveryStep, string>> = Object.freeze({
  reopened: '重新打开了她的画面', home: '从全屏接回了小窗', shown: '让她重新显示出来', opaque: '去掉了透明', moved: '挪到了你在看的这块屏幕中央', resized: '大小恢复了默认', raised: '放到了最前面',
});
export type RecoveryTranslate = (source: string, ...values: readonly string[]) => string;
const plain: RecoveryTranslate = (source, ...values) => source.replace(/\{(\d)\}/g, (_match, index: string) => values[Number(index)] ?? '');

/** "她回来了：重新打开了她的画面，挪到了你在看的这块屏幕中央。" Nothing was wrong: she is centred with the default view all the same. */
export function recoverySentence(steps: readonly RecoveryStep[], translate: RecoveryTranslate = plain): string {
  const done = RECOVERY_STEPS.filter(step => steps.includes(step)).map(step => translate(WORDS[step]));
  return done.length ? translate('她回来了：{0}。', done.join(translate('，'))) : translate('她本来就好好的，大小和镜头恢复了默认。');
}
