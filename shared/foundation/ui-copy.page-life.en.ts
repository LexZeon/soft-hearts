/** 2026-12-21 (docs/claude/2026-12-21-page-comes-back.md): a window that comes back by itself, 一键恢复桌宠's sentence, and their journal rows. Authored copy only. */
export const ENGLISH_PAGE_LIFE_UI_COPY: Readonly<Record<string, string>> = {
  // shared/stage/recovery.ts
  '她回来了：{0}。': 'She is back: {0}.', '她本来就好好的，大小和镜头恢复了默认。': 'She was fine; her size and camera are back to default.',
  '重新打开了她的画面': 'her picture was opened again', '从全屏接回了小窗': 'she came home from the full screen', '让她重新显示出来': 'she is shown again', '去掉了透明': 'she is no longer see-through',
  '挪到了你在看的这块屏幕中央': 'moved to the middle of the screen you are looking at', '大小恢复了默认': 'her size is back to default', '放到了最前面': 'brought to the front',
  // electron/wiring/page-life-wiring.ts
  '她的画面连着出了几次问题，先不自动打开了。': 'Her window failed a few times in a row, so it is no longer opened by itself.',
  '控制窗口连着出了几次问题，先不自动打开了。': 'The control window failed a few times in a row, so it is no longer opened by itself.',
  '让她回来': 'Bring her back', '重新打开': 'Open it again', '先不用': 'Not now',
  // the journal rows
  '窗口的画面自己回来了': 'A window came back by itself', '窗口的画面断了，正在自动打开': 'A window stopped working and is being opened again', '窗口的画面连着断了几次，等你点了再打开': 'A window stopped working several times and waits for you to open it',
  '全屏的画面断了，她回到小窗': 'The full screen stopped working and she went home to the small window', '全屏里的她': 'her on the full screen',
  '她的小窗': 'her small window', '控制窗口': 'Control window', '{0}（{1}，用了 {2} 秒）': '{0} ({1}, took {2} s)', '{0}（{1}，最近 5 分钟第 {2} 次）': '{0} ({1}, number {2} in the last 5 minutes)',
};
