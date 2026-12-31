// Her file block that came to nothing (她的文件夹): kept in memory per character until her next turn carries it, as a fact. File names
// only, never content.
import type { HerFolderRefusal } from '../../../shared/initiative/her-folder';
import type { CardLanguage } from '../../../shared/foundation/character-card';
import type { HerFileOp, HerFileProposal } from './proposal';

interface Missed { why: HerFolderRefusal; op: HerFileOp | null; name: string }

// The reasons that have their own words; anything else is an error whose outcome is not certain (the record of a write can fail after it).
const WHY: Partial<Record<HerFolderRefusal, readonly [string, string]>> = {
  partial: ['它全文太长，你看到的不是全文，应用没有整篇换掉它，原文件没动', 'it is too long for you to have seen all of it, so the app did not replace it; the file is unchanged'],
  encoding: ['它不是 UTF-8 文字，应用读不出内容，没有改它', 'it is not UTF-8 text, so the app could not read it and left it unchanged'],
  missing: ['文件夹这会儿打不开，或者要动的东西不在了', 'the folder could not be opened, or what it was about is not there'],
  moved: ['文件夹已经不在原来的位置', 'the folder is no longer where it was'],
  stale: ['写之前文件夹已经关掉或换过', 'the folder had been turned off or changed before that'],
  size: ['超过单个文件 200 KB 的上限', 'it is over the 200 KB limit for one file'],
  total: ['超过文件夹 20 MB 的总量上限', 'it is over the 20 MB limit for the folder'],
  name: ['这个文件名不能用', 'that file name cannot be used'],
  extension: ['只能是 .md 或 .txt', 'only .md and .txt are possible'],
  link: ['这个名字是链接，应用不跟过去', 'that name is a link, which the app does not follow'],
  outside: ['这个名字指到了文件夹外面', 'that name leads outside the folder'],
  'not-file': ['这个名字不是一个普通文件', 'that name is not a plain file'],
};

function line(missed: Missed, language: CardLanguage): string {
  const en = language === 'en', why = WHY[missed.why]?.[en ? 1 : 0];
  if (missed.why === 'malformed') return en ? '[Her folder] Last time the file block was not in the right form, so nothing was written.' : '【她的文件夹】上一次那段放文件的内容格式不对，什么也没写进去。';
  const remove = missed.op === 'delete', what = missed.name ? (en ? `"${missed.name}"` : `「${missed.name}」`) : (en ? 'the file block' : '那段放文件的内容');
  if (!why) return en ? `[Her folder] Last time something went wrong with ${what}; it may not have been ${remove ? 'moved to the recycle bin' : 'written'}.`
    : `【她的文件夹】上一次${remove ? '把' : '放'}${what}${remove ? '挪进回收站' : ''}时出了错，没能确认${remove ? '挪成' : '写成'}。`;
  if (en) return `[Her folder] Last time ${what} was not ${remove ? 'moved to the recycle bin' : 'written'}: ${why}.`;
  return `【她的文件夹】上一次${what}没有${remove ? '挪进回收站' : '写进去'}：${why}。`;
}

export class HerFolderMissedFacts {
  private readonly pending = new Map<string, Missed>();
  /** Keeps the newest one for this character; returns the name as it is shown. */
  note(who: string | null, why: HerFolderRefusal, proposal: HerFileProposal | null): string {
    const name = (proposal?.name ?? '').replace(/[\p{C}\p{Zl}\p{Zp}<>]/gu, '').slice(0, 80);
    this.pending.set(who ?? '', { why, op: proposal?.op ?? null, name });
    return name;
  }
  /** The line for this character's turn, once. */
  take(who: string | null, language: CardLanguage): string | null {
    const missed = this.pending.get(who ?? '');
    this.pending.delete(who ?? '');
    return missed ? line(missed, language) : null;
  }
}
