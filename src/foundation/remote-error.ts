// A call to the host that fails reaches the page with Electron's own English words in front ("Error invoking remote method 'desk:…': Error: ").
// The user is shown what the host said, never that prefix (2026-12-21: it stood in front of a Chinese sentence on 显示桌宠).
import { currentUiLanguage, registerUiMessages } from '../../shared/foundation/ui-language';
import { uiHostLine } from './host-line';
import { uiText } from './ui-language';
const REMOTE_PREFIX = /^(?:Error: )?Error invoking remote method '[^']+': (?:[A-Za-z]*Error: )?/;

/** The sentence without the prefix; anything else as it is. */
export const withoutRemotePrefix = (text: string): string => text.replace(REMOTE_PREFIX, '');

/** What the host said, without the prefix and in the interface's language; a sentence that is not ours as it came. */
export const hostSentence = (problem: unknown): string => uiHostLine(withoutRemotePrefix(problem instanceof Error ? problem.message : String(problem)));

registerUiMessages({
  en: {
    '这个窗口做不了这一步，请到控制窗口里操作。': 'This window cannot do that; please do it in the control window.',
    '称呼需要是 1 到 8 个字的普通文字。': 'A name needs to be 1 to 8 characters of ordinary text.',
    '用户画像已变化，请重新读取后再操作。': 'The user profile has changed; open it again and retry.',
    '「允许记录」开着，什么都没删。先关掉它，再点一次。': 'Profile recording is on, so nothing was deleted. Turn it off first, then try again.',
  }, // 「操作没有完成，请查看详情后重试。」 is registered with the page's own words
  'zh-CN': {},
});

/**
 * What the page itself says when the host refuses a button (the companion window shows no failure notices, so a refusal that is only sent
 * to notify() is silence there). The host's own short Chinese sentence (on an English page only when it has its English); a refused sender
 * in plain words; anything else (an English error, a path, a stack) is the one general sentence.
 */
export function refusalSentence(problem: unknown): string {
  const raw = withoutRemotePrefix(problem instanceof Error ? problem.message : String(problem)).replace(/^Error: /, '').trim();
  // ui-zh-ok: the host guard's own sentence, matched, never shown
  if (raw === '请求来源未授权。') return uiText('这个窗口做不了这一步，请到控制窗口里操作。');
  if (/[\u4e00-\u9fff]/u.test(raw) && raw.length <= 80 && !/[\\/\n]/u.test(raw)) {
    const said = uiHostLine(raw);
    if (said !== raw || currentUiLanguage() === 'zh-CN') return said;
  }
  return uiText('操作没有完成，请查看详情后重试。');
}
