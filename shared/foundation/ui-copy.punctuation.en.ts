/** English for the punctuation that joins two already translated words (src/: `uiText('{0}：{1}', name, value)`), so an English line
 *  has English marks (2026-12-23 trial: a line under 「Mood and reactions」 ended in a Chinese colon and full stop). */
export const ENGLISH_PUNCTUATION_UI_COPY: Readonly<Record<string, string>> = {
  '{0}：{1}。': '{0}: {1}.', '{0}：{1}？': '{0}: {1}?', '{0}：{1}{2}': '{0}: {1}{2}', '{0}：{1} ({2})？': '{0}: {1} ({2})?',
  '{0} · {1}：{2}': '{0} · {1}: {2}', '{0} · {1} · {2}。': '{0} · {1} · {2}.',
  '「{0}」：{1}': '“{0}”: {1}', '{0}「{1}」 → 「{2}」': '{0}“{1}” → “{2}”',
  ' · 这个模型没有：{0}（跳过）': ' · this model has no {0} (skipped)',
};
