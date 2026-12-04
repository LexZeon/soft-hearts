/** The standalone emoji, 2026-12-01: why one did not show, in the settings page's preview (src/stage/SingleEmojiControls.ts) and in the 体验记录 row (shared/stage/emoji-journal.ts). Authored copy only. */
export const ENGLISH_EMOJI_UI_COPY: Readonly<Record<string, string>> = {
  // the preview's answer
  '没有显示：屏幕上没有放得下的地方。': 'Not shown: there is no room for it on the screen.',
  '没有显示：表情的小窗没有建起来，再点一次会重新建。': 'Not shown: its small window could not be made. Press again and it is made anew.',
  '没有显示：表情的小窗没有及时打开，再点一次试试。': 'Not shown: its small window was not ready in time. Press again.',
  '没有显示：表情没有及时画出来，再点一次试试。': 'Not shown: it was not drawn in time. Press again.',
  '没有显示：这时又来了另一个表情，换成了那一个。': 'Not shown: another emoji came meanwhile and took its place.',
  '没有显示：这时来了新的话或换了设置，就收回了。': 'Not shown: a new message or a changed setting came meanwhile, so it was taken back.',
  '没有显示：角色、模型或对话刚换了，再点一次试试。': 'Not shown: the character, model or conversation has just changed. Press again.',
  // the journal row
  '她发的表情显示了': 'An emoji she sent was shown', '她想发的表情没有显示': 'An emoji she wanted to send was not shown',
  '你预览的表情显示了': 'The emoji you previewed was shown', '你预览的表情没有显示': 'The emoji you previewed was not shown',
  '独立表情没开，或者没勾选这一个': 'standalone emoji are off, or this one is not ticked', '她不在屏幕上': 'she is not on screen', '离上一个太近': 'too soon after the last one',
  '角色、模型或对话刚换了': 'the character, model or conversation has just changed', '轮到它时这一句已经过去了': 'its line was already over',
  '还没显示就来了新的话或换了设置，收回了': 'taken back for a new message or a changed setting before it showed', '还没显示就来了另一个': 'another one came before it showed',
  '屏幕上没有放得下的地方': 'no room for it on the screen', '表情的小窗没有建起来': 'its small window could not be made',
  '表情的小窗没有及时打开': 'its small window was not ready in time', '表情没有及时画出来': 'it was not drawn in time', '原因不明': 'the reason is not known',
  '一次就好': 'at once', '先打开小窗才画出来': 'drawn only once its window was opened', '重建了小窗才画出来': 'drawn only once its window was made again',
  '全屏': 'full screen', '{0} 毫秒': '{0} ms',
};
