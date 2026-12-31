// What the approval of a task's file change says around the changed lines. The host fills these in (electron/safety/claude-tasks/
// change-preview.ts); the task panel shows them in the interface language (src/foundation/host-line.ts). In a preview only the file's own
// text starts with "+ " or "- ", so nothing written in a file can pass for one of these notes.
export const TASK_PREVIEW_NOTES = {
  created: '新建文件，共 {0} 行。',
  overwritten: '覆盖已有文件（原 {0} 行 → 新 {1} 行）。',
  overwrittenLarge: '覆盖已有的大文件（{0} 字节）：原来的内容会全部换掉，太大了没有逐行比。新内容共 {1} 行。',
  overwrittenUnread: '这个文件已经在了，但原来的内容读不出来，没法比；允许后会全部换掉。新内容共 {0} 行。',
  same: '新内容和原来的一模一样。',
  sameLines: '每一行都和原来的一样，只有换行符或者结尾的空行不同。',
  replaceOne: '替换一处。',
  replaceAll: '替换所有出现的位置。',
  edits: '共 {0} 处修改。',
  edit: '第 {0} 处：',
  editAll: '第 {0} 处（所有出现的位置）：',
  editsLeft: '后面还有 {0} 处修改没有显示：一共删除 {1} 行，新增 {2} 行。',
  cell: '笔记本单元格 {0}，方式：{1}。原来这一格写了什么没有显示。',
  newCell: '（新单元格）',
  counts: '@@ 删除 {0} 行，新增 {1} 行 @@',
  countsAt: '@@ 第 {0} 行起：删除 {1} 行，新增 {2} 行 @@',
  countsMany: '@@ 有 {0} 处不同：删除 {1} 行，新增 {2} 行 @@',
  at: '@@ 第 {0} 行起 @@',
  gap: '@@ 中间 {0} 行没变 @@',
  addedLeft: '@@ 新内容：后面其余 {0} 行未显示 @@',
  removedLeft: '@@ 删掉的内容：后面其余 {0} 行未显示 @@',
  addedClipped: '@@ 新内容：有 {0} 行太长，每行只显示了开头，少显示 {1} 个字 @@',
  removedClipped: '@@ 删掉的内容：有 {0} 行太长，每行只显示了开头，少显示 {1} 个字 @@',
  samePart: '@@ 很长的行里，和原来一样的开头、结尾用 … 代替 @@',
  addedBlank: '@@ 新内容：这里是 {0} 行空行 @@',
  removedBlank: '@@ 删掉的内容：这里是 {0} 行空行 @@',
  blankPlaces: '@@ 另有 {0} 处只是空行不同，没有列出来 @@',
  // the whole text, page by page (change-full.ts)
  fullPath: '完整的路径：{0}',
  fullAdded: '@@ 会写进去的 @@',
  fullRemoved: '@@ 会删掉的 @@',
  otherPlace: '@@ 另一处 @@',
  // around the preview
  cutAdded: '没有看全：会写进去的内容里，有 {0} 行没列出来或者没显示完。',
  cutRemoved: '没有看全：会写进去的都在下面了；会删掉的内容里，有 {0} 行没列出来或者没显示完。',
  fullEnds: '内容太长，点开也看不全：最后还有 {0} 行看不到。拿不准就拒绝这次。',
  pathCut: '路径太长，中间有 {0} 个字没显示。',
  asksFile: '{0} 想修改文件夹里的文件。',
  asksCommandFor: '{0} 想运行命令：{1}',
  asksCommand: '{0} 想运行一条命令。',
  noSandbox: 'Windows 上 {0} 没有沙箱：这条命令会以你的身份直接运行，可能读写所选文件夹以外的文件，也可能联网。只在看懂命令时允许。',
  runsAsYou: '这条命令会以你的身份运行，可能访问所选文件夹以外的位置，也可能联网。只在看懂命令时允许。',
  readOnlyCommand: '（只读任务：命令也可能修改文件，请核对。）',
  onlyThisTime: '只允许这一次修改；下次修改还会再问你。',
  affectsTools: '这个文件会影响以后在这个文件夹里运行的工具（例如 Git、编辑器或 {0} 的设置），请仔细核对。',
  lookalike: '注意：有的词里混着长得像英文字母的别国字母，看起来一样，其实不是：{0}',
  changedOnDisk: '这个文件在你看的时候被别处改过了，这次没有放行。',
} as const;
export type TaskPreviewNote = keyof typeof TASK_PREVIEW_NOTES;

export function previewNote(note: TaskPreviewNote, ...values: readonly (string | number)[]): string {
  return TASK_PREVIEW_NOTES[note].replace(/\{(\d)\}/g, (marker, index: string) => Number(index) < values.length ? String(values[Number(index)]) : marker);
}
