// I-195 her own alarms ("留心"): the host side.
//  - The switch (the user profile page, off by default): off = no marker sentence in her prompt, no marker read into the store, nothing fires (what is
//    stored stays, dormant). The marker is stripped from her text either way (speech-beats filter), so it never leaks with the switch off.
//  - Her marker (set / done) is read once her reply completed: shared/behaviors/alarms/parse.ts; malformed ones are dropped silently.
//  - Each chat turn (switch on): the marker sentence, her waiting alarms as one short list (only when she has any), a woken "he talks about X" / "he
//    says he is going to sleep" (handed to her inside this very turn, fired once), and the user's own words taking hers away ("取消她的闹钟").
//  - Events: the moments host tells `event(word)` what it recognised; the alarms waiting for it are armed and then wake through the moments path
//    (MomentHost.recognise → kind 'her-alarm': the same gates, the same one proactive-speech door; she decides what to say, I-188's rule).
//  - Several on stage: an alarm is filed under whoever's reply set it (`owner`; none: the desktop companion). Her list and every way of cancelling
//    stay inside her own. Events arm everyone here; at its time someone else on stage says hers herself (stage-alarms.ts).
//  - Her note is her own words: only into her own prompt and the user's profile page; the journal keeps closed words only.
import { ALARM_GREY_LINE, type AlarmEvent, type AlarmView, type AlarmWhy, type CancelCompareRow } from '../../../shared/behaviors/alarms/interface';
import { ALARM_KNOBS, type AlarmKnobs } from '../../../shared/behaviors/alarms/knobs';
import { cancelCompare } from '../../../shared/behaviors/alarms/compare';
import { cleanAlarmWords, parseAlarmMarker } from '../../../shared/behaviors/alarms/parse';
import { alarmListLine, alarmSentence, alarmWokeLine, cancelMissedLine, cancelTimeMissedLine, cancelUnreadLine, describeTrigger, parseAlarmCancel } from '../../../shared/behaviors/alarms/prompt';
import type { MomentJournalRow } from './host';
import type { AlarmStore } from './alarm-store';
import { pickHerByTime } from './alarm-by-time';
import type { Moment } from '../../../shared/behaviors/moments/interface';

export interface HerAlarmsPorts {
  store: AlarmStore;
  characterId(): string | null;
  /** Everyone on the full-screen stage now ([] alone or not out). */
  stage?(): readonly string[];
  /** The switch on the user profile page (default off). */
  on(): boolean;
  clock?(): number;
  journal?(row: MomentJournalRow): void;
  /** I-309: the old way of taking hers away and her done= marks, side by side (numbers only). */
  compare?(row: CancelCompareRow): void;
  knobs?: AlarmKnobs;
}

/** What wakes through the moments path. */
export interface WokenAlarm { readonly id: string; readonly note: string; readonly why: AlarmWhy; readonly dueAt: number; readonly time: boolean }

/** Her own small thing as a moment: no interaction-budget roll, and the store gives it up (lateHours / expiry), not a window. */
export function alarmMoment(woken: WokenAlarm, id: string, characterId: string, now: number): Moment {
  return { id, kind: 'her-alarm', characterId, at: now, until: Infinity, quietOk: false, budget: false, reminderId: woken.id,
    facts: { alarmNote: woken.note, alarmWhy: woken.why, dueAt: woken.dueAt, lateMinutes: woken.time ? Math.max(0, (now - woken.dueAt) / 60_000) : 0 } };
}

export class HerAlarms {
  private readonly knobs: AlarmKnobs;
  private streakFrom: number | null = null;
  private lastActive = -Infinity;
  private sittingSent = false;
  /** The list each of them was shown in their last turn: its ids in order, which ones the user's words took, which wait for "they go to sleep". */
  private readonly shown = new Map<string, { ids: string[]; old: number[]; sleeps: Set<number> }>();
  /** Alarms a word woke, handed to the turn `turnId`: spent once that turn's reply is out (one that fails or is stopped leaves them waiting). */
  private readonly heard = new Map<string, { turnId: string; ids: string[] }>();
  /** The one whose line is on its way on stage (stage-alarms.ts): the moments path leaves it alone, also once she is the desktop companion. */
  saying: string | null = null;

  constructor(private readonly ports: HerAlarmsPorts) { this.knobs = ports.knobs ?? ALARM_KNOBS; }

  get on(): boolean { try { return this.ports.on() === true; } catch { return false; } }
  get store(): AlarmStore { return this.ports.store; }

  /** Those on stage beside the desktop companion. */
  guests(): string[] {
    const main = this.character();
    try { return (this.ports.stage?.() ?? []).filter(id => !!id && id !== main); } catch { return []; }
  }

  /** The text of the chat turn's private lines (the marker sentence, her list, a woken one, a cancel); '' with the switch off. `owner`: whose turn. */
  chatTurn(userText: unknown, owner: string | null = null, turnId?: string): string {
    const users = this.usersWords !== null && this.usersWords === String(userText);
    this.usersWords = null;
    if (!this.on) return '';
    const characterId = owner || this.character(), now = this.now();
    if (!characterId) return '';
    const lines: string[] = [], dropped = new Set<string>();
    let cancelled = 0, missed: ReturnType<typeof parseAlarmCancel> = null, missedByTime: 'none' | 'many' | 'unread' | undefined;
    this.shown.delete(characterId);
    try {
      const before = this.ports.store.views(characterId, now);
      const cancel = parseAlarmCancel(userText);
      const unread = !!cancel && !this.ports.store.ready; // nothing is on the list because nothing was read
      if (unread) lines.push(cancelUnreadLine());
      else if (cancel) {
        const taken = this.takeByWords(characterId, String(userText), cancel, before, now);
        for (const id of taken.ids) dropped.add(id);
        if (taken.ids.length) cancelled = taken.ids.length; // told below, once the list (and so its numbers) is known
        else { missed = cancel; missedByTime = taken.miss; } // told below too: what woke on these words is no longer on the list
      }
      const woken = this.ports.store.textHits(characterId, userText, now, !turnId);
      if (turnId) this.heard.set(characterId, { turnId, ids: woken.map(hit => hit.item.id) });
      for (const hit of woken) {
        if (!turnId) this.journal({ characterId, kind: 'her-alarm', outcome: 'spoke' });
        lines.push(alarmWokeLine(hit.item.what, hit.why));
      }
      const waiting = new Set(this.ports.store.views(characterId, now).map(view => view.id).filter(id => !woken.some(hit => hit.item.id === id)));
      const shown = before.filter(view => dropped.has(view.id) || waiting.has(view.id));
      this.shown.set(characterId, { ids: shown.map(view => view.id), old: shown.flatMap((view, i) => dropped.has(view.id) ? [i + 1] : []),
        sleeps: new Set(shown.flatMap((view, i) => view.on === 'user-sleep' ? [i + 1] : [])) });
      // The numbers are those of the list under it: one that woke on these words is not listed, so the ones after it moved up.
      if (cancelled) lines.unshift(`（应用提示：用户说想取消你给自己留的心，应用已经取消了 ${cancelled} 个（下面单子上的第 ${shown.flatMap((view, i) => dropped.has(view.id) ? [i + 1] : []).join('、')} 个）。）`);
      if (missed && !users) lines.unshift(missedByTime ? cancelTimeMissedLine(missedByTime, shown.length) : cancelMissedLine(missed.which, before.length, shown.length));
      const list = alarmListLine(shown, now, dropped.size > 0);
      lines.push(...(list ? [list] : []), alarmSentence());
      if (cancel && !users && list) lines.push('这一次的⟪alarm|done=编号⟫照旧会取消那一条，同时记下你认为用户这句话指的哪几个，和应用自己取消的比一比；应用已经取消的，写上也不会多取消别的。');
    } catch { /* her chat never waits on this */ }
    return lines.join('\n');
  }

  /** The user's words take hers away: which went, or why none did. */
  private takeByWords(characterId: string, userText: string, cancel: NonNullable<ReturnType<typeof parseAlarmCancel>>, before: AlarmView[], now: number): { ids: string[]; miss?: 'none' | 'many' | 'unread' } {
    // A clock or a day said ("她八点的闹钟"): only what that points at goes (the same reading as the user's reminders).
    const timed = pickHerByTime(userText, before, cancel.which, now);
    const result = timed ? { dropped: this.ports.store.dropHerIds(characterId, new Set(timed.ids), now) } : this.ports.store.dropHer(characterId, cancel.which, now);
    for (const _ of result.dropped) this.journal({ characterId, kind: 'her-alarm', outcome: 'cancelled', why: 'user' });
    return { ids: result.dropped.map(item => item.id), ...(timed?.miss ? { miss: timed.miss } : {}) };
  }

  /**
   * The same words out loud (reminder-spoken.ts): hers go as they would by a typed message, and she is told which. '' when the words take nothing of
   * hers away, went to one of the user's reminders, or the switch is off. A spoken turn carries no list and no marker sentence, so the ones left are listed here.
   */
  spokenCancel(userText: string): string {
    const users = this.usersWords !== null && this.usersWords === userText;
    this.usersWords = null;
    const cancel = this.on && !users ? parseAlarmCancel(userText) : null, characterId = this.character(), now = this.now();
    if (!cancel || !characterId) return '';
    try {
      if (!this.ports.store.ready) return cancelUnreadLine();
      const before = this.ports.store.views(characterId, now), taken = this.takeByWords(characterId, userText, cancel, before, now);
      const left = this.ports.store.views(characterId, now), list = alarmListLine(left, now);
      if (!taken.ids.length) return [taken.miss ? cancelTimeMissedLine(taken.miss, left.length) : cancelMissedLine(cancel.which, before.length, left.length), list].filter(Boolean).join('\n');
      const gone = before.filter(view => taken.ids.includes(view.id)).map(view => `${describeTrigger(view, now)}「${cleanAlarmWords(view.note, this.knobs.noteChars)}」`).join('；');
      return [`（应用提示：用户说想取消你给自己留的心，应用已经取消了 ${taken.ids.length} 个：${gone}。${list ? '' : '现在没有还留着的了。'}）`, list].filter(Boolean).join('\n');
    } catch { return ''; }
  }

  /** Would these words take one of hers this turn? Asked before chatTurn, to know whether the user's "闹钟" has anything of hers to mean. */
  takes(userText: unknown, owner: string | null = null): boolean {
    const characterId = owner || this.character(), cancel = this.on && characterId ? parseAlarmCancel(userText) : null;
    if (!cancel || !characterId) return false;
    try {
      const now = this.now(), list = this.ports.store.views(characterId, now), timed = pickHerByTime(String(userText), list, cancel.which, now);
      return timed ? timed.ids.length > 0 : list.length >= (typeof cancel.which === 'number' ? cancel.which : 1);
    } catch { return false; }
  }

  private usersWords: unknown = null;
  /** One of the user's reminders went for these words (reminder-chat.ts): this turn does not say the user wanted one of hers gone. */
  readAsUsers(userText: unknown): void { this.usersWords = userText; }

  /** Surely none of hers is what these words take away: hers were read and none is at the time said ('off': none of hers acts). */
  noneFits(userText: unknown, owner: string | null = null): boolean | 'off' {
    const characterId = owner || this.character(), cancel = parseAlarmCancel(userText);
    if (!cancel) return false;
    if (!this.on || !characterId) return 'off';
    try {
      const now = this.now(), list = this.ports.store.views(characterId, now);
      return this.ports.store.ready && pickHerByTime(String(userText), list, cancel.which, now)?.miss === 'none';
    } catch { return false; }
  }

  /** Her completed reply's marker bodies: new alarms are kept, `done` markers take listed ones away. Returns whether any alarm was set (the grey line).
   *  `listed` false: a spoken reply, which was handed no list (a typed turn's list, left by a stopped reply, is not what its numbers mean). */
  takeMarkers(bodies: readonly string[] | undefined, owner: string | null = null, listed = true, turnId?: string): boolean {
    if (!this.on) return false;
    const characterId = owner || this.character(), now = this.now();
    if (!characterId) return false;
    const heard = this.heard.get(characterId);
    if (heard && heard.turnId === turnId) { this.heard.delete(characterId); for (const id of heard.ids) this.said(characterId, id); }
    // Her numbers mean the list she read: a number must not slide onto a neighbour because one above it went meanwhile.
    const shown = listed ? this.shown.get(characterId) : undefined, named = new Set<number>();
    if (listed) this.shown.delete(characterId);
    let sets = 0;
    try {
      for (const body of (bodies ?? []).slice(0, this.knobs.markersPerReply + 2)) {
        const marker = parseAlarmMarker(body, now, this.knobs);
        if (!marker) continue; // malformed: dropped silently
        if (marker.kind === 'drop') {
          let gone: readonly unknown[];
          if (shown) {
            const numbers = marker.which === 'all' ? shown.ids.map((_, i) => i + 1) : marker.which <= shown.ids.length ? [marker.which] : [];
            for (const n of numbers) named.add(n);
            gone = this.ports.store.dropHerIds(characterId, new Set(numbers.map(n => shown.ids[n - 1]!)), now);
          } else gone = this.ports.store.dropHer(characterId, marker.which, now).dropped; // no list this turn (a call): the list as it stands
          for (const _ of gone) this.journal({ characterId, kind: 'her-alarm', outcome: 'cancelled' });
        } else if (sets < this.knobs.markersPerReply && this.ports.store.addHer(characterId, marker.spec, now)) { sets++; this.journal({ characterId, kind: 'her-alarm', outcome: 'set' }); }
      }
    } catch { /* nothing stored */ }
    if (shown) {
      // One done because they went to sleep is her doing the thing, not taking it back: not compared.
      const row = cancelCompare(characterId, 'alarm', shown.old, [...named].filter(n => !shown.sleeps.has(n) || shown.old.includes(n)).sort((a, b) => a - b));
      try { if (row) this.ports.compare?.(row); } catch { /* the journal never changes what she does */ }
    }
    return sets > 0;
  }

  /** The moments host saw an event: the alarms waiting for it are armed, for everyone here; `who`: it was with that one only (a kiss, a hug). */
  event(word: AlarmEvent, who?: string): void {
    if (!this.on) return;
    const main = this.character();
    for (const characterId of who ? [who] : main ? [main, ...this.guests()] : []) {
      try { this.ports.store.event(characterId, word, this.now()); } catch { /* nothing armed */ }
    }
  }

  /** Her line about it was said on stage: fired, never due again. */
  said(characterId: string, id: string): void {
    try { if (this.ports.store.fired(id, this.now())) this.journal({ characterId, kind: 'her-alarm', outcome: 'spoke' }); } catch { /* the in-memory state already moved */ }
  }

  /** She was asked and it did not come out: the reminder's retries, then given up. */
  unsaid(characterId: string, id: string): void {
    try { if (this.ports.store.tried(id, this.now()) === 'missed') this.journal({ characterId, kind: 'her-alarm', outcome: 'quiet', why: 'not-said' }); } catch { /* tried again */ }
  }

  /** The computer's clock was moved (the moments host tells, and tells the store itself): the stretch at the computer is as long as it was. */
  clockMoved(by: number): void { if (this.streakFrom !== null) this.streakFrom += by; this.lastActive += by; }

  /** Once a second with whether the user is at the computer: a long stretch is the event 'sitting' (once per stretch). */
  tick(active: boolean, now: number): void {
    if (!this.on) { this.streakFrom = null; return; }
    if (active) {
      if (this.streakFrom === null || now - this.lastActive > 5 * 60_000) { this.streakFrom = now; this.sittingSent = false; }
      this.lastActive = now;
      if (!this.sittingSent && now - this.streakFrom >= this.knobs.sittingMinutes * 60_000) { this.sittingSent = true; this.event('sitting'); }
    } else if (this.streakFrom !== null && now - this.lastActive > 5 * 60_000) this.streakFrom = null;
  }

  /** The alarm that should speak now through the moments path, or null (switch off: never). */
  due(characterId: string, now: number): WokenAlarm | null {
    if (!this.on) return null;
    try {
      const { item, gaveUp } = this.ports.store.dueHer(characterId, now);
      for (let i = 0; i < gaveUp; i++) this.journal({ characterId, kind: 'her-alarm', outcome: 'expired', why: 'late' });
      if (!item || item.id === this.saying) return null;
      return { id: item.id, note: item.what, why: this.ports.store.whyOf(item), dueAt: item.dueAt, time: !item.on && !item.talk };
    } catch { return null; }
  }

  /** The state of the alarm a pending moment carries, after sweeping the given-up ones ('due' = still waiting); null: gone or the switch is off. */
  keep(characterId: string, id: string, now: number): string | null {
    if (!this.on) return null;
    try { this.ports.store.dueHer(characterId, now); return this.ports.store.stateOf(id); } catch { return null; }
  }

  /** The user profile page: her waiting alarms of the current character (the user's own page; notes are her words), and taking them away. */
  list(): { on: boolean; items: AlarmView[] } {
    const characterId = this.character();
    let items: AlarmView[] = [];
    try { if (characterId) items = this.ports.store.views(characterId, this.now()); } catch { items = []; }
    return { on: this.on, items };
  }
  cancel(id: string | 'all'): { on: boolean; items: AlarmView[] } {
    const characterId = this.character(), now = this.now();
    try {
      if (characterId) {
        const views = this.ports.store.views(characterId, now);
        const which = id === 'all' ? 'all' : views.findIndex(item => item.id === id) + 1;
        if (which === 'all' || which >= 1) {
          const result = this.ports.store.dropHer(characterId, which, now);
          for (const _ of result.dropped) this.journal({ characterId, kind: 'her-alarm', outcome: 'cancelled', why: 'user' });
        }
      }
    } catch { /* the list is shown again as it is */ }
    return this.list();
  }

  /** The grey line when she set one. */
  get greyLine(): string { return ALARM_GREY_LINE; }

  private character(): string | null { try { return this.ports.characterId() || null; } catch { return null; } }
  private now(): number { try { const value = (this.ports.clock ?? Date.now)(); return Number.isFinite(value) ? value : Date.now(); } catch { return Date.now(); } }
  private journal(row: MomentJournalRow): void { try { this.ports.journal?.(row); } catch { /* the journal never changes what she does */ } }
}
