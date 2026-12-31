// 「她的一天」 (I-287 step 1, docs/claude/2026-12-11-i287-step1-her-day-page.md): the page on 她的一天, in the capability list (shared/settings/capabilities.ts spreads these in).
// Only her own switch is open to the channel (set_setting her_day). Everything else on the page changes or removes what she wrote about herself: it stays with the user's own tap.
import { never, setting } from './capability-parts';
import type { CapabilityEntry } from './capabilities';

export const HER_DAY_CAPABILITIES: readonly CapabilityEntry[] = Object.freeze([
  setting('her_day', 'memory', ['#her-day-enabled'], { levelNote: '直接改（要「允许记录」开着）。这个版本还没放出这个功能时读到的是未知，改不了' }),
  never('her_day_page', '她的一天：改或删她写的一条、重新开始读不了的文件、改或删她的世界页、重新生成世界页、改她不说的话', 'memory', ['@her-day'],
    '这些都是用户对「她写下的自己」的处置，删掉的先进回收站，可以找回，但要用户自己在页面上点；不经内部通道。开关本身（her_day）可以。'),
]);
