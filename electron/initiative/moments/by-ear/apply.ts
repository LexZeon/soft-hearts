// I-317: a checked answer done on the reminder stores, each thing with what takes it back. A reminder that changed or went since the list was made is
// left alone. Nothing is done that the list did not name.
import type { EarView } from '../../../../shared/foundation/reminder-ear-view';
import { wallTime } from '../../../../shared/foundation/wall-clock';
import { dayMarks, ruleSignature, type DayMark } from '../reminder-days';
import { sameRule, type RepeatReminders, type RepeatRule } from '../reminder-repeats';
import type { ReminderStore, StoredReminder } from '../reminder-store';
import type { EarOp } from './answer';
import { dayText, type ListedReminder } from './prompt';

export interface ApplyPorts {
  reminders(): ReminderStore | undefined;
  repeats(): RepeatReminders | null | undefined;
  cancelled(characterId: string, id: string): void;
  noted(characterId: string): void;
}
export interface ApplyContext { readonly characterId: string; /** Someone else on the stage was spoken to. */ readonly to: string | null; readonly now: number }
export interface Done extends EarView {
  readonly undo?: () => void;
  /** What this noted, by the stores' own numbers. */
  readonly made?: string;
  /** Still as this left it: only then can it be taken back. */
  readonly intact?: () => boolean;
  /** One kept already: the days of it that do not come as usual. */
  readonly marks?: readonly DayMark[];
  /** Takes out the copy a 'had' made: only for a change that is taken back (no button of its own). */
  readonly drop?: () => void;
  /** The single one that was noted (her line says it as a typed one is said). */
  readonly item?: StoredReminder;
}

type Entry = Omit<ListedReminder, 'key'> & { readonly theirs: boolean };
/** The same words at the same time of the same days (single ones: within a minute): one reminder of the user's, whoever keeps it. */
const sameOne = (a: Entry, b: Entry) => a.kind === b.kind && a.what === b.what && (a.kind === 'rule' ? a.hour === b.hour && a.minute === b.minute && a.days!.join() === b.days!.join() : Math.abs(a.dueAt! - b.dueAt!) < 60_000);

const marksOf = (ports: ApplyPorts, rule: RepeatRule, now: number): DayMark[] => { const store = ports.reminders(); return store ? dayMarks(rule, store, now) : []; };

/** What may be shown to the model: every repeating one and every single one waiting; on someone else's turn only those asked of them (and their twins). */
export function listReminders(ports: ApplyPorts, to: string | null, now = Date.now()): ListedReminder[] {
  const rules = [...(ports.repeats()?.all() ?? [])].sort((a, b) => a.hour - b.hour || a.minute - b.minute || a.createdAt - b.createdAt);
  // A file saved by an earlier version may not say that an item is a rule's occurrence: it is not listed a second time.
  const occurrences = new Set(rules.flatMap(rule => [rule.itemId, rule.lastItemId]));
  const single = (ports.reminders()?.theUsers() ?? []).filter(item => !item.again && !occurrences.has(item.id)).sort((a, b) => a.dueAt - b.dueAt);
  const all: Entry[] = [
    ...rules.map(rule => ({ marks: marksOf(ports, rule, now), kind: 'rule' as const, id: rule.id, what: rule.what, days: rule.days, hour: rule.hour, minute: rule.minute, dueAt: null, theirs: !to || rule.to === to })),
    ...single.map(item => { const at = new Date(item.dueAt); return { kind: 'once' as const, id: item.id, what: item.what, days: null, hour: at.getHours(), minute: at.getMinutes(), dueAt: item.dueAt, theirs: !to || item.to === to }; }),
  ];
  const groups: Entry[][] = [];
  for (const entry of all) { const group = groups.find(had => sameOne(had[0]!, entry)); if (group) group.push(entry); else groups.push([entry]); }
  const row = ({ theirs: _theirs, marks: _marks, ...entry }: Entry, key: string): ListedReminder => ({ ...entry, key });
  return groups.filter(group => group.some(entry => entry.theirs)).slice(0, 30).map((group, i) => {
    const first = group.find(entry => entry.theirs)!, twins = group.filter(entry => entry !== first);
    const marks = [...new Map(group.flatMap(entry => entry.marks ?? []).map(one => [one.day, one])).values()].sort((a, b) => a.day < b.day ? -1 : 1);
    return { ...row(first, `R${i + 1}`), ...(marks.length ? { marks } : {}), ...(twins.length ? { twins: twins.map(entry => row(entry, `R${i + 1}`)) } : {}) };
  });
}

/** One thing done to the user's one reminder: to each of those that are the same. Told as one, taken back as one. */
function together(target: ListedReminder, act: (one: ListedReminder) => Done): Done {
  const all = [target, ...target.twins ?? []].map(act), did = all.filter(done => done.action !== 'none');
  if (!did.length) return all[0]!;
  if (all.length === 1) return did[0]!;
  return { ...did[0]!, undo: () => { for (const done of [...did].reverse()) done.undo?.(); }, intact: () => did.every(done => done.intact?.() ?? true) };
}

export function applyOps(ports: ApplyPorts, ops: readonly EarOp[], context: ApplyContext): Done[] {
  return asOne(ops, ops.map((op): Done => {
    try {
      if (op.op === 'add') return add(ports, op, context);
      if (op.op === 'unskip') return together(op.target, target => bringBack(ports, target, op.on, context));
      return together(op.target, target => op.op === 'change' ? change(ports, { ...op, target }, context) : op.on ? takeDay(ports, target, op.on, context) : take(ports, op.op, target, context));
    }
    catch { return { action: 'none', reason: 'unread', what: '' }; }
  }), context.now);
}

/** Several days of one in one sentence are one thing to say, and are taken back together. */
function asOne(ops: readonly EarOp[], done: readonly Done[], now: number): Done[] {
  const out: Done[] = [], at = new Map<string, number>();
  done.forEach((one, i) => {
    const op = ops[i]!, key = op.op !== 'add' && (one.action === 'skipped' || one.action === 'restored') ? `${op.target.key}:${one.action}` : '', had = key ? at.get(key) : undefined;
    if (had === undefined) { if (key) at.set(key, out.length); out.push(one); return; }
    const first = out[had]!;
    // Only the last one's `intact` saw how things stand after all of them.
    out[had] = { ...first, ons: [...first.ons ?? [first.on ?? now], one.on ?? now], undo: () => { one.undo?.(); first.undo?.(); }, intact: one.intact };
  });
  return out;
}

const view = (rule: { days: readonly number[]; hour: number; minute: number }) => ({ days: [...rule.days], hour: rule.hour, minute: rule.minute });
const sameAsListed = (rule: RepeatRule, listed: ListedReminder) => rule.what === listed.what && rule.hour === listed.hour && rule.minute === listed.minute && rule.days.join() === listed.days?.join();

function ruleOf(ports: ApplyPorts, listed: ListedReminder): RepeatRule | null {
  const rule = ports.repeats()?.all().find(entry => entry.id === listed.id);
  return rule && sameAsListed(rule, listed) ? rule : null;
}
function singleOf(ports: ApplyPorts, listed: ListedReminder): StoredReminder | null {
  const item = ports.reminders()?.theUsers().find(entry => entry.id === listed.id);
  return item && !item.again && item.what === listed.what && item.dueAt === listed.dueAt ? item : null;
}
const dayOf = (date: { year: number; month: number; day: number }) => `${date.year}-${String(date.month + 1).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
/** What a rule is now, as far as taking something back depends on it. `over`: which days of it are past counts too (a skip). */
const standing = (ports: ApplyPorts, id: string, over: boolean) => { const r = ports.repeats()?.all().find(entry => entry.id === id); return r ? JSON.stringify([r.what, r.hour, r.minute, r.days, ...(over ? [r.done, r.skips ?? []] : [])]) : ''; };
const sameStill = (ports: ApplyPorts, id: string, over = false) => { const left = standing(ports, id, over); return () => !!left && standing(ports, id, over) === left; };
/** Cancelled, and the very same one was not asked for again meanwhile. */
const stillGone = (ports: ApplyPorts, item: StoredReminder) => () => ports.reminders()?.stateOf(item.id) === 'cancelled'
  && !(ports.reminders()?.theUsers() ?? []).some(other => !other.again && other.what === item.what && Math.abs(other.dueAt - item.dueAt) < 60_000);
/** The single ones that stand in for moved times of a rule. */
const movedOf = (ports: ApplyPorts, ruleId: string) => (ports.reminders()?.theUsers() ?? []).filter(item => item.of?.rule === ruleId);

/** Takes back everything the repeating store did after `mark`, newest first. */
function undoRules(repeats: RepeatReminders, mark: number): () => void { const all = repeats.since(mark); return () => { for (const one of all) one(); }; }

function addRule(ports: ApplyPorts, what: string, days: readonly number[], hour: number, minute: number, context: ApplyContext): Done {
  const repeats = ports.repeats();
  repeats?.tick(context.now);
  // Kept under another character already: the one asked keeps a copy too (deleting either then loses nothing), and she says it was noted before.
  const kept = repeats?.all().find(rule => ruleSignature(rule) === ruleSignature({ what: what || '到点了', hour, minute, days }));
  const mark = repeats?.mark() ?? 0;
  const made = repeats?.add(context.characterId, { days, hour, minute, what, guessed: false, startTomorrow: false, ...(context.to ? { to: context.to } : {}) }, context.now) ?? null;
  if (!made) return { action: 'none', reason: 'full', what, days: [...days], hour, minute };
  if (kept || made?.had) {
    const rule = kept ?? made!.rule;
    let drop: (() => void) | undefined;
    if (made && !made.had) { drop = undoRules(repeats!, mark); repeats!.adopt(made.rule.id, rule, context.now); ports.noted(context.characterId); }
    return { action: 'had', what: rule.what, ...view(rule), marks: marksOf(ports, rule, context.now), ...(drop ? { drop } : {}) };
  }
  ports.noted(context.characterId);
  return { action: 'noted', what: made.rule.what, ...view(made.rule), undo: undoRules(repeats!, mark), made: made.rule.id, intact: sameStill(ports, made.rule.id) };
}

function addSingle(ports: ApplyPorts, what: string, dueAt: number, context: ApplyContext, guessed = false, of?: StoredReminder['of']): Done {
  const store = ports.reminders(), words = what || '到点了';
  const same = store?.theUsers().find(item => item.what === words && Math.abs(item.dueAt - dueAt) < 60_000);
  if (same) {
    // Another character's: a copy for the one asked too.
    const copy = store!.theUsers().some(item => item.characterId === context.characterId && item.what === words && Math.abs(item.dueAt - dueAt) < 60_000) ? null
      : store!.add(context.characterId, { dueAt: same.dueAt, what, guessed, ...(context.to ? { to: context.to } : {}), ...(of ? { of } : {}) }, context.now);
    if (copy) ports.noted(context.characterId);
    return { action: 'had', what: same.what, dueAt: same.dueAt, ...(copy ? { drop: () => { if (ports.reminders()?.cancel(copy.characterId, copy.id, context.now)) ports.cancelled(copy.characterId, copy.id); } } : {}) };
  }
  const item = store?.add(context.characterId, { dueAt, what, guessed, ...(context.to ? { to: context.to } : {}), ...(of ? { of } : {}) }, context.now) ?? null;
  if (!item) return { action: 'none', reason: 'full', what: words, dueAt };
  ports.noted(context.characterId);
  return { action: 'noted', what: item.what, dueAt: item.dueAt, item, made: item.id, intact: () => { const now = ports.reminders()?.find(item.id); return now?.state === 'due' && now.what === item.what && now.dueAt === item.dueAt; }, undo: () => { if (ports.reminders()?.cancel(item.characterId, item.id, context.now)) ports.cancelled(item.characterId, item.id); } };
}

/** The model could not be asked: what the app reads by itself as one reminder is noted, as without the switch. */
export function noteRead(ports: ApplyPorts, read: { what: string; dueAt: number; guessed: boolean }, context: ApplyContext): Done {
  return addSingle(ports, read.what, read.dueAt, context, read.guessed);
}

function add(ports: ApplyPorts, op: Extract<EarOp, { op: 'add' }>, context: ApplyContext): Done {
  if (op.days) return addRule(ports, op.what, op.days, op.clock.hour, op.clock.minute, context);
  const made = addSingle(ports, op.what, op.dueAt!, context);
  return op.once ? { ...made, once: true } : made;
}

/** Cancels the single one; what gives it back. */
function dropSingle(ports: ApplyPorts, item: StoredReminder, context: ApplyContext): (() => void) | null {
  if (!ports.reminders()?.cancel(item.characterId, item.id, context.now)) return null;
  ports.cancelled(item.characterId, item.id);
  return () => { ports.reminders()?.restore(item.characterId, item.id, context.now); };
}

function take(ports: ApplyPorts, how: 'skip' | 'stop', listed: ListedReminder, context: ApplyContext): Done {
  const gone: Done = { action: 'none', reason: 'gone', what: listed.what };
  if (listed.kind === 'once') {
    const item = singleOf(ports, listed);
    if (!item) return gone;
    if (how === 'skip' && new Date(item.dueAt).toDateString() !== new Date(context.now).toDateString()) return { action: 'none', reason: 'not-today', what: item.what, dueAt: item.dueAt };
    const undo = dropSingle(ports, item, context);
    return undo ? { action: how === 'skip' ? 'skipped' : 'stopped', what: item.what, dueAt: item.dueAt, undo, intact: stillGone(ports, item) } : gone;
  }
  const repeats = ports.repeats(), rule = ruleOf(ports, listed);
  if (!repeats || !rule) return gone;
  repeats.tick(context.now);
  const mark = repeats.mark(), waiting = repeats.all().find(entry => entry.id === rule.id)?.itemId ?? null;
  if (how === 'stop') {
    const moved = movedOf(ports, rule.id);
    if (!repeats.stop(rule.id, context.now)) return gone;
    if (waiting) ports.cancelled(rule.characterId, waiting);
    // The times of it that were moved elsewhere go with it (the store does that; they leave her chat process too).
    for (const item of moved) ports.cancelled(rule.characterId, item.id);
    return { action: 'stopped', what: rule.what, ...view(rule), undo: undoRules(repeats, mark),
      intact: () => !repeats.all().some(entry => entry.id === rule.id || sameRule(entry, rule)) };
  }
  // Today's time may have been moved to another hour: that one is what is skipped.
  const moved = movedOf(ports, rule.id).find(item => new Date(item.dueAt).toDateString() === new Date(context.now).toDateString());
  const skipped = repeats.skip(rule.id, context.now);
  if (skipped !== 'skipped' && !moved) return { action: 'none', reason: 'not-today', what: rule.what, ...view(rule) };
  if (skipped === 'skipped' && waiting) ports.cancelled(rule.characterId, waiting);
  const dropped = moved ? dropSingle(ports, moved, context) : null, back = undoRules(repeats, mark), left = sameStill(ports, rule.id, true), stays = moved ? stillGone(ports, moved) : null;
  return { action: 'skipped', what: rule.what, ...view(rule), undo: () => { back(); dropped?.(); }, intact: () => (skipped !== 'skipped' || left()) && (stays?.() ?? true) };
}

/** Only that day's once of it (not today's: that is `take`). The others come as before. */
function takeDay(ports: ApplyPorts, listed: ListedReminder, on: { year: number; month: number; day: number }, context: ApplyContext): Done {
  const key = dayOf(on), at = wallTime(on.year, on.month, on.day, listed.hour, listed.minute, context.now);
  const gone: Done = { action: 'none', reason: 'gone', what: listed.what }, notThen: Done = { action: 'none', reason: 'not-that-day', what: listed.what };
  if (listed.kind === 'once') {
    const item = singleOf(ports, listed);
    if (!item) return gone;
    if (dayText(new Date(item.dueAt)) !== key) return notThen;
    const undo = dropSingle(ports, item, context);
    return undo ? { action: 'skipped', what: item.what, on: item.dueAt, undo, intact: stillGone(ports, item) } : gone;
  }
  const repeats = ports.repeats(), rule = ruleOf(ports, listed);
  if (!repeats || !rule) return gone;
  repeats.tick(context.now);
  const waiting = repeats.all().find(entry => entry.id === rule.id)?.itemId ?? null, mark = repeats.mark();
  // That day's time may have been moved elsewhere: the moved one is what is skipped.
  const moved = movedOf(ports, rule.id).find(item => item.of!.day === key || dayText(new Date(item.dueAt)) === key);
  const held = rule.days.includes(new Date(on.year, on.month, on.day).getDay()) && key >= rule.start && repeats.skipDay(rule.id, key, context.now);
  if (!held && !moved) return notThen;
  if (waiting && ports.reminders()?.stateOf(waiting) !== 'due') ports.cancelled(rule.characterId, waiting);
  const dropped = moved ? dropSingle(ports, moved, context) : null, back = undoRules(repeats, mark), left = sameStill(ports, rule.id, true), stays = moved ? stillGone(ports, moved) : null;
  return { action: 'skipped', what: rule.what, on: at, undo: () => { back(); dropped?.(); }, intact: () => (!held || left()) && (stays?.() ?? true) };
}

/** That day comes as usual again. */
function bringBack(ports: ApplyPorts, listed: ListedReminder, on: { year: number; month: number; day: number }, context: ApplyContext): Done {
  const key = dayOf(on), at = wallTime(on.year, on.month, on.day, listed.hour, listed.minute, context.now);
  const no: Done = { action: 'none', reason: 'not-skipped', what: listed.what };
  if (listed.kind === 'once') return no;
  const repeats = ports.repeats(), rule = ruleOf(ports, listed);
  if (!repeats || !rule) return { action: 'none', reason: 'gone', what: listed.what };
  repeats.tick(context.now);
  if (!marksOf(ports, rule, context.now).some(one => one.day === key)) return at <= context.now ? { ...no, reason: 'past' } : no;
  const waiting = repeats.all().find(entry => entry.id === rule.id)?.itemId ?? null, moved = movedOf(ports, rule.id).filter(item => item.of!.day === key), mark = repeats.mark();
  if (!repeats.unskipDay(rule.id, key, context.now)) return no;
  for (const item of moved) ports.cancelled(rule.characterId, item.id);
  if (waiting && ports.reminders()?.stateOf(waiting) !== 'due') ports.cancelled(rule.characterId, waiting);
  return { action: 'restored', what: rule.what, on: at, undo: undoRules(repeats, mark), intact: sameStill(ports, rule.id, true) };
}

function change(ports: ApplyPorts, op: Extract<EarOp, { op: 'change' }>, context: ApplyContext): Done {
  const listed = op.target, gone: Done = { action: 'none', reason: 'gone', what: listed.what };
  const clock = op.clock ?? { hour: listed.hour, minute: listed.minute };
  if (listed.kind === 'rule') {
    const rule = ruleOf(ports, listed);
    if (!rule) return gone;
    const own = { ...context, characterId: rule.characterId, to: rule.to ?? null }, repeats = ports.repeats()!;
    repeats.tick(context.now);
    const waiting = repeats.all().find(entry => entry.id === rule.id)?.itemId ?? null, next = waiting ? ports.reminders()?.find(waiting) : null;
    // A date and no days: only that once is moved, the rule stays as it is. The day it was meant for does not come.
    if (op.date && !op.days) {
      const dueAt = wallTime(op.date.year, op.date.month, op.date.day, clock.hour, clock.minute, context.now);
      if (dueAt <= context.now) return { action: 'none', reason: 'past', what: rule.what };
      const asked = op.from ? dayOf(op.from) : null, to = dayOf(op.date);
      // Moved before: that one is moved again, not a second one put beside it.
      const earlier = movedOf(ports, rule.id).find(item => item.of!.day === (asked ?? to) || dayText(new Date(item.dueAt)) === (asked ?? to));
      if (earlier) {
        const back = dropSingle(ports, earlier, context);
        if (!back) return gone;
        const made = addSingle(ports, op.what ?? rule.what, dueAt, own, false, earlier.of);
        if (made.action === 'none') { back(); return made; }
        const stays = stillGone(ports, earlier);
        return { ...made, action: 'changed', undo: () => { (made.undo ?? made.drop)?.(); back(); }, intact: () => (made.intact?.() ?? true) && stays() };
      }
      // The day it came from: as said; else the day it goes to when the rule comes then; else the one that waits.
      const from = asked ?? (rule.days.includes(new Date(dueAt).getDay()) ? to : next ? dayText(new Date(next.dueAt)) : null);
      const mark = repeats.mark(), held = !!from && repeats.skipDay(rule.id, from, context.now);
      if (held && waiting) ports.cancelled(rule.characterId, waiting);
      const back = held ? undoRules(repeats, mark) : null;
      const made = addSingle(ports, op.what ?? rule.what, dueAt, own, false, from ? { rule: rule.id, day: from } : undefined);
      if (made.action === 'none') { back?.(); return made; }
      return { ...made, action: 'changed', undo: () => { (made.undo ?? made.drop)?.(); back?.(); } };
    }
    const mark = repeats.mark(), changed = repeats.change(rule.id, { days: op.days ?? rule.days, hour: clock.hour, minute: clock.minute, ...(op.what ? { what: op.what } : {}) }, context.now);
    if (!changed) return gone;
    if (waiting) ports.cancelled(rule.characterId, waiting);
    ports.noted(rule.characterId);
    return { action: 'changed', what: changed.what, ...view(changed), undo: undoRules(repeats, mark), intact: sameStill(ports, rule.id) };
  }
  const item = singleOf(ports, listed);
  if (!item) return gone;
  const own = { ...context, characterId: item.characterId, to: item.to ?? null };
  const at = new Date(item.dueAt), date = op.date ?? { year: at.getFullYear(), month: at.getMonth(), day: at.getDate() };
  const dueAt = wallTime(date.year, date.month, date.day, clock.hour, clock.minute, context.now);
  if (!op.days && dueAt <= context.now) return { action: 'none', reason: 'past', what: item.what, dueAt: item.dueAt };
  const back = dropSingle(ports, item, context);
  if (!back) return gone;
  const what = op.what ?? item.what;
  const made = op.days ? addRule(ports, what, op.days, clock.hour, clock.minute, own) : addSingle(ports, what, dueAt, own, false, item.of);
  if (made.action === 'none') { back(); return made; }
  const stays = stillGone(ports, item);
  return { ...made, action: 'changed', undo: () => { (made.undo ?? made.drop)?.(); back(); }, intact: () => (made.intact?.() ?? true) && stays() };
}
