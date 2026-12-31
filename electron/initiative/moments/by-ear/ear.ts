// I-317: one sentence of the user's from "is it worth asking" to what she and the chat page are told. Reads go one after another, so a later one sees
// what the earlier one made. What happens to a read that has not come back (docs/claude/2026-12-28-reminder-by-ear.md):
//  - the next sentence, or her reply stopped: it still comes (the sentence stands in the chat); done once, told under that reply and with a later turn;
//  - a call: read as soon as the words are kept, so hanging up loses nothing; a sentence that grows is read whole again (what its first part did goes);
//  - the same words again before her reply was finished: the same read, not asked and not done twice;
//  - another character in front meanwhile: done for the one it was said to (the reminders are the user's), and not told to anyone else;
//  - that stretch of chat deleted, the switch turned off, the app quitting: dropped, nothing is done.
import type { EarNote } from '../../../../shared/foundation/reminder-ear-view';
import { readWhole } from './local';
import { parseAlarmCancel } from '../../../../shared/behaviors/alarms/prompt';
import { readAnswer } from './answer';
import { ASKED_MS, KEEP_QUESTION, answers, givesHour, putDown, tooLong, width, type Asked } from './followup';
import { EAR_ASK_ALL, EAR_ASK_HOW_LONG, judged } from './justified';
import { parseReminderRequest } from '../../../../shared/behaviors/moments/reminder-parse';
import { applyOps, listReminders, noteRead, type ApplyPorts, type Done } from './apply';
import { CHANGES, FORWARDED, OUTRIGHT, PUT_BACK, QUOTED, callsMe, calling, soundsLikeStop, speaksOfReminders, timedCall, RETRACT, RETRACT_ONLY, WANTS_BACK } from './mention';
import { byEarInput, type ListedReminder } from './prompt';
import { EAR_BACK_LINE, EAR_CLOSED_LINE, EAR_NOT_BACK_LINE, EAR_FAILED_LINE, EAR_LATE_CALL_LINE, EAR_LATE_LINE, EAR_QUOTED_LINE, EAR_STILL_ASKING_LINE, EAR_UNDONE_LINE, EAR_UNHEARD_LINE, earKeptLine, earStillOff, earWords } from './words';

export interface ByEarPorts extends ApplyPorts {
  /** The switch (早期功能 'reminder-by-ear'). */
  on(): boolean;
  /** 「允许记录」 on, no help card up and no danger lately, her chat runs on Claude. Otherwise the sentence is read as without the switch. */
  allowed(): boolean;
  characterId(): string | null;
  now(): number;
  ask(prompt: string, signal: AbortSignal, whose: string): Promise<string>;
  /** Whether an alarm of her own is waiting (unknown: taken as so). */
  herAlarms?(): boolean;
  /** One rang a moment ago ("算了" after it is about it). */
  rangLately(): boolean;
  /** Her line for a single one noted now, as a typed one is said. */
  notedLine(done: Done, to: string | null): string;
  /** How long her reply waits for the read, and how long the read itself may take. */
  readonly waitMs?: number;
  readonly timeoutMs?: number;
  /** For tests. */
  delay?(ms: number): Promise<void>;
  clock?(): number;
}

interface Job {
  readonly key: string; turnId: string; readonly characterId: string; readonly to: string | null; readonly text: string; readonly startedAt: number;
  /** No line can be written under her reply (a call, the companion window): she tells the user herself, next turn at the latest. */
  lineless: boolean;
  note: ((note: EarNote) => void) | null;
  readonly stop: AbortController;
  done: Promise<void>;
  /** Her line about it, once the read is over. */
  line: string | null;
  dropped: boolean;
  /** She was told a line under her reply would say what came of it: then there is one, whatever came. */
  promised: boolean;
  /** Her turn was given the line; told: and she is done with it. */
  shown: boolean;
  told: boolean;
  answered: boolean;
  /** What it did that can be taken back, one by one. */
  parts: { readonly what: string; readonly undo: () => void; readonly intact?: () => boolean }[];
  token: string;
  /** The list the model was shown (a sentence that grows is read against the one from before its first part). */
  listed?: ListedReminder[];
  /** The part of the same utterance read before: what that did is taken back once this one has been read. */
  replaces?: Job;
  /** It stopped, skipped or changed something: 「还是照常」 takes that back. */
  touched?: boolean;
  actedAt?: number;
  /** Something was noted or rang a moment before these words. */
  recent?: boolean;
  /** These words answer (or may answer) what the app asked about an earlier sentence. */
  asked?: Asked;
  /** She was told in a call that the next turn would say what came of it. */
  calledLate: boolean;
  /** The sentence says so outright: her reply waits for the read. Otherwise nobody waits, and nothing is said unless something came of it. */
  outright: boolean;
}

const ids = (listed: readonly ListedReminder[]): string[] => listed.flatMap(one => [one.id, ...(one.twins ?? []).map(twin => twin.id)]);

export const EAR_WAIT_MS = 2_000;
const TIMEOUT_MS = 20_000, SAME_MS = 10 * 60_000, LATELY_MS = 10 * 60_000, KEEP = 24;

export class ByEar {
  private jobs: Job[] = [];
  private tail: Promise<void> = Promise.resolve();
  private tokens = 0;
  private actedAt = -Infinity;
  private gone = false;
  private refused = false;
  private leftAsIs: readonly string[] = [];
  /** The last sentence that was not the model's, for unheardOf(). */
  private missed: { readonly turnId: string; readonly text: string } | null = null;
  /** What the app last asked, while it may still be answered. In memory only. */
  private asking: Asked | null = null;

  constructor(private readonly ports: ByEarPorts) {}

  private clock(): number { return this.ports.clock?.() ?? Date.now(); }
  private safe<T>(read: () => T, fallback: T): T { try { return read(); } catch { return fallback; } }
  private open(): boolean { return !this.gone && this.safe(() => this.ports.on() && this.ports.allowed(), false); }

  /** Whether these words of the user's go to the small model (false: the app reads them as it does without the switch). */
  takes(own: string, owner: string | null = null): 'said' | 'maybe' | false {
    const text = own.trim(), characterId = this.safe(() => this.ports.characterId(), null);
    if (!text || !characterId || !this.open()) return false;
    const now = this.ports.now();
    // Passed on: not for the app to read by itself either; she asks whether to note it.
    if (QUOTED.test(text) || FORWARDED.test(text)) return speaksOfReminders(text, { kept: [], recent: false }, now) || 'maybe';
    if (readWhole(text, now) || (parseAlarmCancel(text) !== null && !this.aboutTheUsers(text))) return false;
    if (this.stepBack(text)) return 'said';
    if ((WANTS_BACK.test(text) || RETRACT.test(text)) && this.daysOff().length) return RETRACT.test(text) ? 'said' : 'maybe';
    const asked = this.stillAsked();
    if (asked && !putDown(text) && answers(asked, text)) return 'said';
    const to = owner && owner !== characterId ? owner : null;
    return this.same(characterId, to, text) ? 'said' : speaksOfReminders(text, {
      kept: this.safe(() => listReminders(this.ports, to).map(item => item.what), []),
      // Also while one is still being read: "算了" right behind it is about it, before anything is kept.
      recent: this.lately(),
    }, now);
  }

  /** 「明天的闹钟不用了」 with no alarm of hers waiting and a repeating reminder kept: it is that one the user means. */
  private aboutTheUsers(text: string): boolean {
    return !/[她你]|给自己|留心|留的心|留了个心/u.test(text) && !this.safe(() => this.ports.herAlarms?.() ?? true, true) && this.safe(() => !!this.ports.repeats()?.all().length, false);
  }

  /** The reminders with a day skipped or moved. */
  private daysOff(): ListedReminder[] { return this.safe(() => listReminders(this.ports, null, this.ports.now()).filter(item => item.marks), []); }

  /** The question that is still open: put down after ten minutes, with another character, or once another reminder has been made. */
  private stillAsked(): Asked | null {
    const asked = this.asking;
    if (asked && (asked.left <= 0 || this.clock() - asked.at > ASKED_MS || asked.characterId !== this.safe(() => this.ports.characterId(), null)
      || this.safe(() => ids(listReminders(this.ports, asked.to)).some(id => !asked.had.has(id)), true))) this.asking = null;
    return this.asking;
  }

  private lately(): boolean { return this.clock() - this.actedAt <= LATELY_MS || this.jobs.some(job => job.line === null && !job.dropped) || this.safe(() => this.ports.rangLately(), false); }

  /** The step 「还是照常」 would take back: the last stop, skip or change of this character's in the last ten minutes, not yet taken back. */
  private stepBack(text: string): Job | undefined {
    // While a question is open these words answer it (「别停了」): nothing older is taken back.
    if (!(PUT_BACK.test(text) || (RETRACT_ONLY.test(text) && this.daysOff().length)) || this.stillAsked()) return undefined;
    const characterId = this.safe(() => this.ports.characterId(), null);
    // One step: once the last one has been taken back, saying it again takes back nothing older.
    const last = [...this.jobs].reverse().find(job => job.characterId === characterId && job.touched);
    return last?.parts.length && this.clock() - (last.actedAt ?? 0) <= LATELY_MS ? last : undefined;
  }

  /**
   * A short stop that is not the model's and that the app may well do nothing about: the fact she is given if it does nothing ('' when there is
   * nothing to say: none kept, or it does not sound like that). No request is made. Only for a sentence byEarHear saw and did not send.
   */
  private unheard(own: string): string {
    const text = own.trim();
    if (!text || width(text) > 20 || !this.open()) return '';
    const waiting = this.stillAsked()?.kind === 'pause';
    if (!waiting && !(soundsLikeStop(text) && this.safe(() => listReminders(this.ports, null).length > 0, false))) return '';
    return waiting ? `${EAR_UNHEARD_LINE}\n${EAR_STILL_ASKING_LINE}` : EAR_UNHEARD_LINE;
  }

  unheardOf(turnId: string): string { return this.missed?.turnId === turnId ? this.unheard(this.missed.text) : ''; }

  private keyOf(characterId: string, to: string | null, text: string): string { return JSON.stringify([characterId, to, text.replace(/\s+/gu, '')]); }
  private same(characterId: string, to: string | null, text: string): Job | undefined {
    const key = this.keyOf(characterId, to, text);
    return this.jobs.find(job => job.key === key && !job.answered && !job.dropped && this.clock() - job.startedAt < SAME_MS && job.line !== EAR_FAILED_LINE);
  }

  /** The user's own words of turn `turnId`, typed or said. True: this sentence is the small model's (line() says what she is told). */
  hear(turnId: string, own: string, how: { owner?: string | null; note?: (note: EarNote) => void } = {}): boolean {
    if (!this.open()) this.asking = null;
    // Spoken words of one utterance grow: the whole of it is read again, and what its first part did is taken back once that has worked.
    const part = this.find(turnId), grown = !!part && !part.dropped && own.trim() !== part.text && own.trim().startsWith(part.text);
    const heard = this.takes(own, how.owner ?? null), open = this.stillAsked();
    // What follows a question is its answer, or counts toward putting it down.
    // A sentence that grows carries the question its first part answered.
    let asked: Asked | undefined = grown ? part.asked : undefined;
    if (!grown && open && !open.turns.includes(turnId) && own.trim()) {
      if (putDown(own.trim()) || PUT_BACK.test(own.trim())) this.asking = null;
      else if (heard && answers(open, own.trim())) asked = open;
      else {
        open.left -= 1;
        if (!heard && tooLong(open, own.trim())) {
          const job = this.made(turnId, open.characterId, open.to, own.trim(), how.note);
          job.line = EAR_FAILED_LINE;
          this.safe(() => job.note?.({ items: [], failed: true }), undefined);
          return true;
        }
      }
    }
    if (!grown && !heard) { this.missed = { turnId, text: own }; return false; }
    if (grown && !this.open()) return true;
    const back = !grown && !open && this.open() ? this.stepBack(own.trim()) : undefined;
    if (back) {
      // The same way as the button under her reply.
      const done = this.undo(back.token);
      back.told = true;
      const job = this.made(turnId, back.characterId, back.to, own.trim(), how.note);
      job.line = done ? EAR_BACK_LINE : EAR_NOT_BACK_LINE;
      this.safe(() => job.note?.(done ? { items: [], reverted: true } : { items: [], nothing: true }), undefined);
      return true;
    }
    const text = own.trim(), characterId = this.ports.characterId()!, to = how.owner && how.owner !== characterId ? how.owner : null;
    const had = this.same(characterId, to, text);
    if (had) { had.turnId = turnId; if (how.note) { had.note = how.note; had.lineless = false; } return true; }
    const recent = this.lately(); // before this sentence's own read counts as one
    const job = this.made(turnId, characterId, asked ? asked.to : to, text, how.note);
    if (grown) job.replaces = part;
    if (asked) job.asked = asked;
    job.recent = recent;
    // An answer that only might be one (an asked time, and no hour in these words) is not waited for.
    job.outright = OUTRIGHT.test(text) || (asked ? asked.kind !== 'time' || givesHour(text) : heard !== 'maybe');
    // Something forwarded, or a timetable, is not the user asking: not sent, not noted; she asks whether to.
    if (QUOTED.test(text) || FORWARDED.test(text)) {
      job.line = EAR_QUOTED_LINE;
      this.ask(job, text, KEEP_QUESTION, 'keep');
      this.safe(() => job.note?.({ items: [], quoted: true }), undefined);
      return true;
    }
    job.done = this.tail = this.tail.then(() => this.run(job)).catch(() => undefined);
    return true;
  }

  private made(turnId: string, characterId: string, to: string | null, text: string, note?: (note: EarNote) => void): Job {
    const job: Job = { key: this.keyOf(characterId, to, text), turnId, characterId, to, text, startedAt: this.clock(), lineless: !note, note: note ?? null,
      stop: new AbortController(), done: Promise.resolve(), line: null, dropped: false, promised: false, shown: false, told: false, answered: false, parts: [], token: '', calledLate: false, outright: true };
    this.jobs = [...this.jobs.slice(1 - KEEP), job];
    return job;
  }

  private async run(job: Job): Promise<void> {
    if (job.dropped || !this.open()) { this.drop(job); return; }
    let done: Done[] = [], ask: string | null = null, failed = false;
    try {
      this.ports.repeats()?.tick(this.ports.now());
      let before = job.replaces;
      while (before && !before.parts.length) before = before.replaces;
      const listed: ListedReminder[] = before?.listed ?? listReminders(this.ports, job.to, this.ports.now()), asked = this.ports.now();
      job.listed = listed;
      const signal = AbortSignal.any([job.stop.signal, AbortSignal.timeout(this.ports.timeoutMs ?? TIMEOUT_MS)]);
      let about = job.asked ? `${job.asked.about}\n${job.text}` : job.text;
      let raw = await this.ports.ask(byEarInput(asked, listed, job.asked ? job.text : about, job.asked), signal, job.characterId);
      // It may have been dropped, or the switch turned off, while it was away.
      if (job.dropped || !this.open()) { this.drop(job); return; }
      let now = this.ports.now(), answer = readAnswer(raw, { said: about, listed, now });
      // A whole reminder of its own said while the app was asking, and read as another matter: read again by itself, so it is not lost.
      // The question stays as it is (another reminder once made puts it down).
      if (job.asked && answer && !answer.ops.length && /"other"\s*:\s*true/u.test(raw) && (OUTRIGHT.test(job.text) || calling(job.text)) && givesHour(job.text)) {
        job.asked = undefined; about = job.text;
        raw = await this.ports.ask(byEarInput(asked, listed, about), signal, job.characterId);
        if (job.dropped || !this.open()) { this.drop(job); return; }
        now = this.ports.now(); answer = readAnswer(raw, { said: about, listed, now });
      }
      // Read as no answer to what was asked: the question is put down and nothing is said of it.
      // Read as no answer, or nothing came of it: one chance less, the question stays.
      if (job.asked && answer && !answer.ops.length && (!answer.ask || /"other"\s*:\s*true/u.test(raw))) { this.nothingCame(job); return; }
      if (!answer) failed = true;
      else {
        const checked = judged(answer, about, !!job.asked, !!job.asked || !!job.recent, now, listed);
        // 「早上」 to "what time": nothing is said, and it is remembered with the rest.
        if (job.asked?.kind === 'time' && !givesHour(job.text) && !checked.ops.length) { if (this.asking === job.asked) this.asking = { ...job.asked, about, turns: [...job.asked.turns, job.turnId] }; job.line = ''; job.told = true; return; }
        // More said in the same breath that comes to nothing does not take back what was done, unless it says so.
        const more = before ? job.text.slice(before.text.length) : '';
        if (before && !checked.ops.length && !checked.ask && !CHANGES.test(more) && !putDown(more.replace(/^[，,\s]+/u, ''))) { job.line = ''; job.told = true; return; }
        if (before && before.parts.every(one => !one.intact || this.safe(one.intact, false))) {
          for (const one of [...before.parts].reverse()) this.safe(one.undo, undefined);
          before.parts = []; before.dropped = true;
        } else if (before) before.told = true;
        done = applyOps(this.ports, checked.ops, { characterId: job.characterId, to: job.to, now }); ask = checked.ask;
        if (job.asked) this.asking = null;
        if (ask) this.ask(job, about, ask, ask === EAR_ASK_ALL ? 'which' : ask === EAR_ASK_HOW_LONG || /多久|暂停|停到/u.test(ask) ? 'pause' : 'time');
      }
    } catch { if (job.dropped) return; failed = true; }
    // A call for something that nothing came of is not met with silence.
    if (!failed && !ask && !done.length && callsMe(job.text)) failed = true;
    // A grown sentence that could not be read again: what its earlier part did stands, and was or will be told as that.
    if (failed) {
      let before = job.replaces;
      while (before && !before.parts.length) before = before.replaces;
      if (before) { job.line = ''; job.told = true; return; }
    }
    // The model was no help: what the app reads by itself as one reminder is noted all the same.
    // Only the plainest: one thing, once, nothing changed or repeated.
    if (failed && !/[，,。；;\n]|每|改|取消|删|停|不用|别|\b(?:every|daily|weekly|not|don't|cancel|stop|change|move)\b/iu.test(job.text)) this.safe(() => {
      const now = this.ports.now(), read = parseReminderRequest(job.text, now);
      if (read?.kind === 'set') done = [noteRead(this.ports, read, { characterId: job.characterId, to: job.to, now })].filter(one => one.action !== 'none');
      failed = !done.length;
    }, undefined);
    job.touched = done.some(one => one.action === 'stopped' || one.action === 'skipped' || one.action === 'changed');
    job.actedAt = this.clock();
    job.parts = done.flatMap(one => one.undo ? [{ what: one.what, undo: one.undo, intact: one.intact }] : []);
    if (job.parts.length) {
      this.actedAt = this.clock();
      job.token = `ear${this.clock().toString(36)}-${++this.tokens}`;
    }
    // A sentence that only might have been one, and was not: nothing is said of it anywhere.
    // One that reads like setting a time is said so even so, when it could not be read.
    // Taking something back, and nothing came of it: she is told what is still off, so she does not answer that it is done.
    const off = !failed && !ask && !done.length && RETRACT.test(job.text) ? this.daysOff() : [];
    const silent = !job.outright && !done.length && !ask && !(failed && this.safe(() => timedCall(job.text, this.ports.now()), false));
    job.line = silent ? '' : failed ? EAR_FAILED_LINE : off.length ? earStillOff(off) : this.safe(() => earWords(done, ask, this.ports.now(), one => this.ports.notedLine(one, job.to)), EAR_FAILED_LINE);
    if (silent) { job.told = true; return; }
    if (failed || ask || done.length || job.promised) {
      this.safe(() => job.note?.({ items: done.map(({ undo: _undo, drop: _drop, marks: _marks, intact: _intact, item: _item, made: _made, ...view }) => view), ...(ask ? { ask } : {}), ...(failed ? { failed: true as const } : {}),
        ...(!failed && !ask && !done.length ? { nothing: true as const } : {}), ...(job.token ? { undo: job.token } : {}) }), undefined);
    }
  }

  private ask(job: Job, about: string, question: string, kind: Asked['kind']): void {
    this.asking = { characterId: job.characterId, to: job.to, about, question, kind, at: this.clock(), whats: this.safe(() => listReminders(this.ports, job.to).map(item => item.what), []), turns: [...job.asked?.turns ?? [], job.turnId], passedOn: kind === 'keep' || !!job.asked?.passedOn, left: job.lineless ? 3 : 2,
      had: new Set(this.safe(() => ids(listReminders(this.ports, job.to)), [])) };
  }

  private nothingCame(job: Job): void {
    if (this.asking === job.asked) this.asking!.left -= 1;
    job.line = ''; job.told = true;
    if (job.promised) this.safe(() => job.note?.({ items: [], nothing: true }), undefined);
  }

  /** Not done. A line that was promised under a reply that is still there says so. */
  private drop(job: Job): void {
    // She said in a call that the next turn would tell: then it does, with a fixed line that carries nothing of the user's.
    if (job.calledLate && !job.dropped && !this.gone) { job.line = EAR_CLOSED_LINE; return; }
    job.dropped = true;
    if (job.promised && !this.gone) this.safe(() => job.note?.({ items: [], nothing: true }), undefined);
  }

  private find(turnId: string): Job | undefined { return [...this.jobs].reverse().find(job => job.turnId === turnId); }

  /** What she is told with turn `turnId` (null: not the small model's). Waits for the read no longer than waitMs from when it began. */
  async line(turnId: string): Promise<string | null> {
    const job = this.find(turnId);
    if (!job) return null;
    if (job.line === null && !job.dropped && job.outright) {
      const left = job.startedAt + (this.ports.waitMs ?? EAR_WAIT_MS) - this.clock();
      let timer: ReturnType<typeof setTimeout> | undefined;
      if (left > 0) await Promise.race([job.done, this.ports.delay?.(left) ?? new Promise<void>(resolve => { timer = setTimeout(resolve, left); })]);
      clearTimeout(timer);
    }
    return this.now(job) || null;
  }

  /** The same without waiting (a call). */
  lineNow(turnId: string): string | null { const job = this.find(turnId); return job ? this.now(job) || null : null; }

  private now(job: Job): string {
    if (job.dropped) return '';
    if (job.line === null) { if (!job.outright) return ''; if (job.lineless) { job.calledLate = true; return EAR_LATE_CALL_LINE; } job.promised = true; return EAR_LATE_LINE; }
    job.shown = true;
    if (!job.lineless) job.told = true;
    return job.line;
  }

  /** What was read too late for its own reply, for the next turn of the same character (once). */
  owed(turnId: string): string {
    const characterId = this.safe(() => this.ports.characterId(), null);
    const open = this.open();
    const jobs = this.jobs.filter(job => job.characterId === characterId && job.turnId !== turnId && !job.told && !job.dropped && !!job.line && (open || job.line === EAR_CLOSED_LINE));
    for (const job of jobs) job.told = true;
    return jobs.length ? ['（应用提示：下面是前面那句提醒读完以后应用做了什么。）', ...jobs.map(job => job.line)].join('\n') : '';
  }

  /** Her reply to turn `turnId` was finished: the same words from now on are a new sentence. */
  answered(turnId: string): void { for (const job of this.jobs) if (job.turnId === turnId) { job.answered = true; if (job.shown) job.told = true; } }

  /** The last 「撤销」 was refused because what it would take back was changed since. */
  get changedSince(): boolean { return this.refused; }

  /** What the last 「撤销」 left as it was: rung, or changed since. */
  get keptByUndo(): readonly string[] { return this.leftAsIs; }

  /** 「撤销」. Once, and each thing by itself; the sentence sent again after it is read anew. */
  undo(token: string): boolean {
    const job = token ? this.jobs.find(entry => entry.token === token && entry.parts.length) : undefined;
    this.refused = false; this.leftAsIs = [];
    if (!job) return false;
    this.safe(() => this.ports.repeats()?.tick(this.ports.now()), undefined);
    // Asked of all of them before any is undone.
    const still = job.parts.map(one => !one.intact || this.safe(one.intact, false)), can = job.parts.filter((_, i) => still[i]), cannot = job.parts.filter((_, i) => !still[i]).map(one => one.what);
    job.parts = [];
    if (!can.length) { this.refused = true; return false; }
    job.answered = true; this.leftAsIs = cannot;
    for (const one of can.reverse()) this.safe(one.undo, undefined);
    job.line = cannot.length ? earKeptLine(cannot) : EAR_UNDONE_LINE; job.told = false; job.shown = false; // she heard, or would have heard, that it was done
    return true;
  }

  /** That stretch of chat was deleted: what has not come back is not done. */
  dropTurns(turnIds: ReadonlySet<string>): void {
    if (this.asking?.turns.some(id => turnIds.has(id))) this.asking = null;
    for (const job of this.jobs) if (turnIds.has(job.turnId) && job.line === null) { job.dropped = true; job.stop.abort(); }
  }

  /** The app is quitting: nothing more is asked or done. */
  dispose(): void {
    this.gone = true; this.asking = null;
    for (const job of this.jobs) if (job.line === null) { job.dropped = true; job.stop.abort(); }
  }

  /** For tests. */
  settled(): Promise<void> { return this.tail; }
}
