// Data map rows of an edition's own block (I-246 fifth shared batch): what a block keeps under the profile that the shared code does not
// (deep: the DeepSeek Harness folder of the session in progress). The Claude edition keeps nothing of its own, so this table is empty
// here; an edition fills it on its branch (scripts/dev/edition-thin.json allows this file) instead of changing the shared rows. Every rule
// of tests/data-map.test.ts holds for these rows too (a row for every file the code writes, the recycle column, the backup); the shared
// rows' own pins (which rows skip the bin, and so on) are about the shared rows only.
import type { DataStoreRow } from './data-map-types';

export const EDITION_ROWS = [
  { id: 'deepseek-harness', label: '借 DeepSeek Harness 聊天时的临时会话', holds: '只有借你的 DeepSeek Harness 聊天的版本有：这一段正在进行的聊天在 Harness 那边的会话存档、缓存和她这一轮的设定；不在你自己的 Harness 历史里', paths: ['deepseek-harness/sessions/**', 'deepseek-harness/storages/**', 'deepseek-harness/storages/session_projcache/**', 'deepseek-harness/attachments/**', 'deepseek-harness/personas/*.txt', 'deepseek-harness/chat-only.yml', 'deepseek-harness/soft-hearts-chat.mjs'], scope: 'global', holdsUserData: true,
    recycle: 'skip', recycleWhy: '只是正在进行的这一段的临时副本：每段聊天结束就删，软件每次启动清空；她的记忆在聊天记录里', characterForget: 'follows', follows: 'chat-memory', recordingOff: 'unaffected', agentDelete: 'untouched', cardExport: 'never', carry: 'app', backup: true, diagnostics: 'never', owner: 'electron/brain/chat-slot/deepseek-harness/',
    note: '每段聊天结束时连同 Harness 的会话存档（sessions）和会话缓存（storages/session_projcache/sessions/<会话>.json，里面是整段窗口）一起删，关掉会话后再扫一次；软件每次启动先清空存档、会话缓存和设定，所以删她的记忆时这里已经没有过去的聊天。chat-only.yml 和 soft-hearts-chat.mjs 是应用自带的、每次启动复制进来的；补丁关掉了 Harness 把会话日志附进请求的上传。' },
] as const satisfies readonly DataStoreRow[];
