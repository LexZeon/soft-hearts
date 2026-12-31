// I-188 #13, the chat turn: what the user's message does to the user's reminders, and the line that tells her (split out of host.ts for size).
// "明天八点提醒我…" is noted, "不用提醒了" cancels; the line goes into this turn's private context only (her reply confirms; a guessed time she asks
// about). '' when the message is not about a reminder.
//  - `visitor` (I-135): a new one is still noted (the camera may be wrong); nothing already kept is cancelled or named, and she is told that it was not.
//  - Words that take her alarms away are not read as the user's: of the rest, a cancel acts only on a reminder it names. Not said to be hers, with
//    a time, and none of hers by it: the one reminder of the user's at that time goes (alarm-word-cancel.ts).
//  - `owner` someone else on the full-screen stage: the reminders are the user's, filed with the desktop companion, and their words are not this
//    one's to read unless they were said to her. A cancel acts on one the message names, or on the only one said to her; anything else stays.
import { withoutNaming } from '../../../shared/behaviors/moments/call-me';
import { parseReminderRequest } from '../../../shared/behaviors/moments/reminder-parse';
import { saidWhen } from '../../../shared/behaviors/moments/said-when';
import { alarmNotSaidHers } from '../../../shared/behaviors/alarms/cancel-words';
import { besidesAlarmCancel, parseAlarmCancel } from '../../../shared/behaviors/alarms/prompt';
import type { MomentKnobs } from '../../../shared/behaviors/moments/knobs';
import { spokenLineMax } from '../../../shared/foundation/spoken-line';
import { VISITOR_CANCEL_LINE } from '../../../shared/senses';
import { meantByAlarmWord } from './alarm-word-cancel';
import { cancelHint, dueWords, pickCancelTarget, type CancelTarget, type RecentlySaid } from './cancel-target';
import type { ReminderStore, StoredReminder } from './reminder-store';

export interface ReminderChatPorts {
  reminders(): ReminderStore | undefined;
  /** The desktop companion: the reminders are filed with them. */
  characterId(): string | null;
  now(): number;
  readonly knobs: MomentKnobs;
  /** The reminder being said right now, or null. */
  beingSaid(characterId: string): string | null;
  /** The one said last (T-1545). */
  lastSaid(): (RecentlySaid & { characterId: string }) | null;
  saidAnswered(): void;
  /** One was just cancelled by the user's words. */
  cancelled(characterId: string, id: string): void;
  noted(characterId: string): void;
  /** The desktop companion's name: asked of someone else on stage, it is that one who says it. */
  deskName?(): string | null;
  /** One of her own alarms goes by these words this turn. */
  herTakes?(text: unknown, owner: string | null): boolean;
  /** Surely none of hers is what these words take away (read, and none at the time said). 'off' / absent: her alarms are not in play. */
  herNoneFits?(text: unknown, owner: string | null): boolean | 'off';
  /** One of the user's went for these words: her turn is not also told the user wanted one of hers gone. */
  readAsUsers?(text: unknown): void;
  /** The very same one, asked for a moment ago (said out loud twice, or sent again: reminder-spoken.ts). */
  twin?(characterId: string, request: { readonly dueAt: number; readonly what: string }, now: number): StoredReminder | null;
}

type NewOne = { readonly dueAt: number; readonly what: string; readonly guessed: boolean };

const UNREAD = '（应用提示：用户说不用提醒了，可是应用这次没读到提醒记录，所以一条都没有取消；现在记着哪些，应用说不上来。）';

const OF_REMINDER = /提醒|\breminders?\b/iu;
const TAKES_AWAY = /取消|删|撤|关掉|去掉|清掉|清空|\b(?:cancel|delete|remove|clear|turn off)\b/iu;
/** Moving one to another time is not something the app does from these words: she has to hear that, or she answers that it is moved. */
const MOVES = /[改换挪推延调](?:迟|后)?(?:成|到|为|在)|\b(?:move|reschedule|change|push|postpone)\b/iu;

export class ReminderChat {
  /** Which reminders were asked for in a turn of someone else on stage (memory only): those words are already theirs. */
  private readonly saidTo = new Map<string, string>();

  constructor(private readonly ports: ReminderChatPorts) {}

  turn(text: unknown, visitor: boolean, owner: string | null): string {
    const occurrences = this.ports.reminders()?.theUsers().filter(item => item.again).map(item => item.id) ?? [];
    const line = this.turnOnce(text, visitor, owner);
    return onceOnly(occurrences.some(id => this.ports.reminders()?.stateOf(id) === 'cancelled'), line);
  }

  private turnOnce(text: unknown, visitor: boolean, owner: string | null): string {
    // Those kept before this message: one it asks for is never the one it takes away.
    const characterId = !visitor && alarmNotSaidHers(text) ? this.ports.characterId() : null;
    const before = new Set(characterId ? this.ports.reminders()?.theUsers().map(item => item.id) : []);
    const line = this.read(text, visitor, owner);
    if (visitor) return line;
    const beside = this.besideAlarm(text, owner, before);
    return line + (beside || (line ? '' : this.notTaken(text, owner)));
  }

  /** Words that sound like taking a reminder away and were not read as anything: the fact, or she may well answer that it is done. */
  private notTaken(text: unknown, owner: string | null): string {
    const reminders = this.ports.reminders(), characterId = this.ports.characterId(), now = this.ports.now();
    if (!reminders || !characterId || typeof text !== 'string') return '';
    const asked = text.split(/[，,。.!！?？;；\n]+/u).filter(clause => OF_REMINDER.test(clause));
    const takes = asked.some(clause => TAKES_AWAY.test(clause));
    if (!takes && !asked.some(clause => MOVES.test(clause))) return '';
    const waiting = reminders.theUsers();
    if (!waiting.length) return '';
    // Someone else on stage is not given what the user noted elsewhere.
    const kept = owner && owner !== characterId ? '' : `，还记着：${waiting.map(item => `${dueWords(item.dueAt, now)}「${safeWords(item.what)}」`).join('、')}`;
    return `（应用提示：应用没有按这句话${takes ? '取消' : '改动'}任何提醒${kept}。）`;
  }

  /**
   * "把八点的闹钟取消" without saying whose, and nothing of hers goes by it: the one reminder of the user's at that time goes. Otherwise nothing of the
   * user's does, and she is told that, or she may well answer that it is done.
   */
  private besideAlarm(text: unknown, owner: string | null, before: ReadonlySet<string>): string {
    const reminders = this.ports.reminders(), characterId = this.ports.characterId(), now = this.ports.now();
    if (!reminders || !characterId || !alarmNotSaidHers(text) || this.ports.herTakes?.(text, owner)) return '';
    const rest = besidesAlarmCancel(text);
    if (rest && parseReminderRequest(rest, now)?.kind === 'cancel') return ''; // a reminder was spoken of too: its own line says what happened
    const waiting = reminders.theUsers();
    if (!waiting.length) return '';
    const cancelled = this.cancelByAlarmWord(String(text), waiting.filter(item => before.has(item.id)), characterId, owner, now);
    if (cancelled) return cancelled;
    if (owner && owner !== characterId) return '（应用提示：应用没有按这句话取消用户记下的提醒，记着的原样没动。）';
    const kept = waiting.map(item => `${dueWords(item.dueAt, now)}「${safeWords(item.what)}」`).join('、');
    return `（应用提示：应用没有按这句话取消用户记下的任何提醒。用户记下的提醒还记着：${kept}。）`;
  }

  /** The line when one of the user's went for these words, or '' (nothing was touched). */
  private cancelByAlarmWord(text: string, kept: readonly StoredReminder[], characterId: string, owner: string | null, now: number): string {
    const fit = this.ports.herNoneFits?.(text, owner) ?? 'off';
    if (!fit) return '';
    const mine = fit === 'off' ? '' : '你自己的闹钟里没有对得上的，';
    const aside = owner && owner !== characterId ? owner : null, last = this.ports.lastSaid();
    const recent = !aside && last?.characterId === characterId ? last : null;
    const target = meantByAlarmWord(text, kept, recent, now, this.ports.knobs.reminder.justSaidMinutes * 60_000);
    // Someone else on stage: only one asked of her, or one the words name.
    if (!target || (aside && target.why !== 'named-timed' && this.saidTo.get(target.item.id) !== aside)) return '';
    const ended = this.ports.reminders()?.cancel(characterId, target.item.id, now);
    if (!ended) return '';
    this.ports.cancelled(characterId, ended.id);
    this.ports.readAsUsers?.(text);
    if (aside) return this.asideLine(target, aside);
    const others = this.ports.reminders()!.theUsers();
    const rest = others.length ? `还在等着的提醒：${others.map(item => `${dueWords(item.dueAt, now)}「${safeWords(item.what)}」`).join('、')}，应用没有动它们。` : '现在没有别的等着的提醒了。';
    return `（应用提示：应用把用户这句话读作取消闹钟。${mine}用户记下的提醒里正好有一条对得上话里的时间，应用取消了${dueWords(ended.dueAt, now)}的「${safeWords(ended.what)}」那条。${rest}）`;
  }

  private read(text: unknown, visitor: boolean, owner: string | null): string {
    const reminders = this.ports.reminders(), characterId = this.ports.characterId(), now = this.ports.now();
    if (!reminders || !characterId) return '';
    const aside = owner && owner !== characterId ? owner : null;
    const rest = besidesAlarmCancel(text); // words taking hers away are not read as the user's
    let request: ReturnType<typeof parseReminderRequest> = null;
    try { request = parseReminderRequest(rest ?? text, now, this.ports.knobs.reminder.whatChars); } catch { request = null; }
    if (!request) return '';
    if (request.kind === 'unclear') {
      return `（应用提示：用户好像想让你到时候提醒用户${request.what ? `「${safeWords(request.what)}」` : ''}，但${notKept(request.why)}，所以没有记下。）`;
    }
    if (request.kind !== 'cancel') return this.note(characterId, request, now, aside).line;
    const also = request.also?.what ? request.also : null;
    if (visitor) return VISITOR_CANCEL_LINE + (also ? this.note(characterId, also, now, aside).line : '');
    // Round 12: with a new reminder in the same message, only the cancel's own words say which one to cancel (`about`).
    // What to call the user, said in the same breath, names no reminder.
    const words = withoutNaming(request.about ?? rest ?? String(text)), justSaid = this.ports.knobs.reminder.justSaidMinutes * 60_000;
    const last = this.ports.lastSaid(), recent = !aside && rest === null && last?.characterId === characterId ? last : null;
    const live = !aside && rest === null ? this.ports.beingSaid(characterId) : null;
    const waiting = reminders.theUsers(); // asked first: it is what makes the store read its file
    let target: CancelTarget | null = reminders.ready ? pickCancelTarget(waiting, words, live, recent, now, justSaid) : null;
    // One breath with taking hers away, a bare "别提醒了" may well mean hers: only a reminder it names goes (or, naming several, is asked about). Leftover words that match none are hers.
    if (target && rest !== null && !(target.kind === 'cancel' ? target.why === 'named' || target.why === 'named-timed' : target.kind === 'ambiguous' || (target.kind === 'time-miss' && target.why === 'many'))) return also ? this.note(characterId, also, now, aside).line : '';
    // Words that only point by time and name no reminding, with nothing waiting, are not worth a line that says a reminder was spoken of.
    if (target?.kind === 'none' && saidWhen(words, now) && !/提醒|叫|喊|remind|wake/iu.test(words)) return '';
    if (target && aside && !(target.kind === 'cancel' && (target.why === 'named' || target.why === 'named-timed'))) {
      const hers = waiting.filter(item => this.saidTo.get(item.id) === aside);
      // A time said is read among the ones asked of her; without one the words name nothing: the only one asked of her.
      const timed = saidWhen(words, now) ? pickCancelTarget(hers, words, null, null, now, justSaid) : null;
      const bare = !timed && target.kind === 'cancel' && hers.length === 1;
      target = timed?.kind === 'cancel' ? timed : bare ? { kind: 'cancel', item: hers[0]!, why: 'newest', others: [] } : waiting.length ? { kind: 'unmatched', waiting } : { kind: 'none' };
    }
    // Naming none, with several waiting: only the one she agreed to a moment ago goes; an older one is not guessed at.
    if (!request.also && target?.kind === 'cancel' && target.why === 'newest' && target.others.length && now - target.item.createdAt > justSaid) target = { kind: 'ambiguous', matches: [], others: waiting, sure: false };
    let line: string, ended: StoredReminder | RecentlySaid | null = null;
    if (!target) line = UNREAD;
    else {
      if (target.kind === 'cancel') {
        ended = reminders.cancel(characterId, target.item.id, now);
        if (!ended) return cancelHint({ kind: 'none' }, safeWords);
        this.ports.cancelled(characterId, ended.id);
      }
      if (target.kind === 'already-said') { this.ports.saidAnswered(); ended = target.said; } // answered once; the next cancel goes on to the newest
      line = aside ? this.asideLine(target, aside) : cancelHint(target, safeWords, now);
    }
    if (!request.also) return line;
    // "不用提醒我，十分钟后再提醒我": the new one says no words of its own, so it is the one just ended, later.
    const again = also ?? { ...request.also, what: ended?.what ?? '' }, noted = this.note(characterId, again, now, aside);
    const theirs = !aside || also || !ended || this.saidTo.get(ended.id) === aside;
    return line + (theirs || !noted.ok ? noted.line : '（应用提示：刚取消的那一条，应用按用户说的新时间重新记下了。）');
  }

  /** The cancel line for someone else on stage: the words of a reminder only when it was asked of them. */
  private asideLine(target: CancelTarget, aside: string): string {
    if (target.kind === 'cancel') {
      return this.saidTo.get(target.item.id) === aside ? `（应用提示：用户说不用提醒了，应用已经取消了「${safeWords(target.item.what)}」那条提醒。）`
        : '（应用提示：用户说不用提醒了，应用按这句话取消了用户点了名的那一条提醒。）';
    }
    if (target.kind === 'none') return cancelHint(target, safeWords);
    return '（应用提示：用户说不用提醒了，应用按这句话定不下是哪一件，所以一条都没有取消。用户在别处记下的提醒，内容这一轮不给你。）';
  }

  /** Note a new reminder with its time, and the line that tells her this turn. */
  private note(characterId: string, request: NewOne, now: number, aside: string | null): { ok: boolean; line: string } {
    const twin = this.ports.twin?.(characterId, request, now) ?? null;
    if (twin) return { ok: true, line: `（应用提示：用户说的这条提醒，应用刚才已经记下了，${dueWords(twin.dueAt, now)}「${safeWords(twin.what)}」，没有再记一遍。）` };
    const same = this.ports.reminders()?.theUsers().find(kept => kept.what === (request.what || '到点了') && Math.abs(kept.dueAt - request.dueAt) < 60_000);
    if (same) {
      // Kept under another character only: the one asked keeps a copy too, so deleting either loses nothing.
      if (!this.ports.reminders()!.theUsers().some(kept => kept.characterId === characterId && kept.what === same.what && Math.abs(kept.dueAt - request.dueAt) < 60_000)) this.ports.reminders()!.add(characterId, aside ? { ...request, to: aside } : request, now);
      return { ok: true, line: `（应用提示：用户说的这条提醒应用早就记着了，${dueWords(same.dueAt, now)}「${safeWords(same.what)}」。）` };
    }
    const item = this.ports.reminders()?.add(characterId, aside ? { ...request, to: aside } : request, now) ?? null;
    if (!item) return { ok: false, line: '（应用提示：用户想让你到时候提醒用户，但应用这次没能记下（可能提醒太多或记录读不了），到时候不会有提醒。）' };
    if (aside) this.saidTo.set(item.id, aside);
    this.ports.noted(characterId);
    return { ok: true, line: this.notedLine(item, now, aside) };
  }

  /** What was noted, and for when. Once only: for 「每天八点提醒我」 too the store keeps one (I-317), and she is to know it. */
  notedLine(item: StoredReminder, now: number, aside: string | null = null): string {
    const due = new Date(item.dueAt), today = new Date(now);
    const day = due.toDateString() === today.toDateString() ? '今天' : `${due.getMonth() + 1}月${due.getDate()}日`;
    const time = `${day} ${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`;
    const teller = aside ? `到时候由那时在桌面上的那一位告诉用户（现在是${safeWords(this.ports.deskName?.() ?? '') || '另一位'}）` : '到时候会把这件事告诉那时在桌面上的那一位（现在是你）';
    return `（应用提示：应用已经记下，${time} 提醒用户「${safeWords(item.what)}」，只记了这一次，${teller}。${item.guessed ? '这个时间是应用按用户的话推测的（用户没说清几点或上午下午）。' : ''}到点时用户不在电脑前、电脑睡眠或应用没开的话，当时响不了，要等用户回来（晚了超过 ${this.ports.knobs.reminder.lateHours} 小时就不再提醒）。）`;
  }
}

/** I-317: what was taken away was one time of a repeating one: she has to know the rest still comes. */
export function onceOnly(was: boolean, line: string): string { return was ? `${line}\n（应用提示：取消的是一条重复提醒里的这一次，只跳过这一次，以后照旧响，应用没有停掉它。要整条停掉，用户可以在用户画像页的「重复的提醒」里点停掉。）` : line; }

/** Spoken words taken for someone else's: they note and cancel nothing, and she is told so when they read as asking for one of the two. */
export function callNotTakenLine(said: string, now: number): string {
  try {
    let cancel = false, set = false;
    for (const part of said.split('\n')) {
      const request = parseReminderRequest(besidesAlarmCancel(part) ?? part, now);
      if (parseAlarmCancel(part) !== null || request?.kind === 'cancel') cancel = true;
      if (request && (request.kind !== 'cancel' || request.also)) set = true;
    }
    return (cancel ? VISITOR_CANCEL_LINE : '') + (set ? VISITOR_NO_NOTE_LINE : '');
  } catch { return ''; }
}
export const VISITOR_NO_NOTE_LINE = '（应用提示：这句话被应用认成是别人说的，不是用户，所以应用没有因为这句话记下提醒。）';

/** Why a time was not kept, as it stands. */
function notKept(why: 'past' | 'far' | undefined): string { return why === 'past' ? '那个时间已经过了' : why === 'far' ? '那个时间超过了一个星期，应用记不了那么远' : '应用没听出是什么时候'; }

/** A reminder's words inside her private line: one line, no tags. */
export function safeWords(text: string): string {
  return Array.from(String(text ?? '').replace(/[\u0000-\u001f\u007f]/gu, ' ').replace(/[<>]/gu, m => (m === '<' ? '＜' : '＞')).replace(/[「」]/gu, '').replace(/\s+/gu, ' ').trim()).slice(0, spokenLineMax(String(text ?? ''), 60)).join('');
}
