// Round 12 of the reminder cancel work (DeepSeek c607 sections 1 and 3, Codex T-1776): one quote scanner instead of a stack of regexes, every
// cancel judged by one rule on its own clause, and a message that both cancels and asks for a new reminder does both. Names are neutral.
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { HerAlarms } from '../electron/initiative/moments/alarms';
import { MomentHost } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';
import { reminderWriteVetoed } from '../shared/behaviors/moments/reminder-intent';
import { scanQuotes } from '../shared/behaviors/moments/reminder-quotes';

const NOW = Date.UTC(2026, 0, 3, 12);
const in10 = NOW + 10 * 60_000;
const setIn10 = (what: string) => ({ kind: 'set', dueAt: in10, what, guessed: false });
const parse = (text: string) => parseReminderRequest(text, NOW);
const kind = (text: string) => {
  const r = parse(text);
  return r === null ? 'null' : r.kind === 'set' ? 'set' : r.kind === 'cancel' ? (r.also ? 'cancel+set' : 'cancel') : r.kind;
};

// DeepSeek c607 section 1: the negated-trigger path returned early on a loose quotation before the shared guard ran.
test('a lone closing mark right after a negated trigger never loses the new reminder', () => {
  for (const mark of ["'", '’', '"', '”', '」', '』', '＂', '＇']) {
    const text = `不用提醒我${mark}，十分钟后提醒我关窗`;
    assert.deepEqual(parse(text), setIn10('关窗'), text);
  }
  assert.deepEqual(parse('别叫我’，十分钟后提醒我关窗'), setIn10('关窗'));
  assert.deepEqual(parse("不用提醒我'，remind me in 10 minutes to close the window"), setIn10('close the window'));
  // The negated trigger alone, or with an opener that quotes the rest, still writes nothing.
  assert.equal(parse('“不用提醒我'), null);
  assert.equal(parse('“不用提醒我，十分钟后提醒我关窗'), null);
});

// DeepSeek c607 section 3: a straight single quote closed at the farthest s-possessive and swallowed the words between.
test('a single-quoted word ending in s closes at its own mark when nothing later can only be a closer', () => {
  for (const [open, close] of [["'", "'"], ['‘', '’'], ['“', '”'], ['"', '"'], ['「', '」']]) {
    const text = `${open}notes${close} cancel the reminder, the dogs' food is ready`;
    assert.deepEqual(parse(text), { kind: 'cancel' }, text);
    assert.deepEqual(parse(`${open}notes${close} cancel the reminder, the dogs’ food is ready`), { kind: 'cancel' }, text);
  }
  const got = parse("'notes' remind me in 10 minutes to close the window, the dogs' food is ready");
  assert.ok(got?.kind === 'set' && got.dueAt === in10 && got.what.startsWith('close the window'), JSON.stringify(got));
});

test('an s-possessive before a digit inside a whole single-quoted sentence keeps the sentence quoted', () => {
  for (const text of ["'James' 2 dogs cancel the reminder'", '‘James’ 2 dogs cancel the reminder’', "'James' notes: cancel the reminder'"]) {
    assert.equal(parse(text), null, text);
  }
});

test('the scanner gives every mark one role', () => {
  // closes at the first mark that can only close; the s-possessive before it is an apostrophe
  assert.deepEqual(scanQuotes("'James' notes: x'").pairs.map(p => [p.start, p.end]), [[0, 17]]);
  // no mark that can only close: the first s-possessive closes, the later one is an apostrophe (not a stray mark either)
  const notes = scanQuotes("'notes' x, the dogs' food");
  assert.deepEqual(notes.pairs.map(p => p.text), ["'notes'"]);
  assert.deepEqual(notes.stray, []);
  // in-word apostrophes and elisions are no marks; a word-final mark after a non-s word is unsure; one gluing two whole words is unsure
  assert.deepEqual(scanQuotes("don't, it's, I'm, o'clock, rock'n'roll, 'til, 'cuz").stray, []);
  assert.deepEqual(scanQuotes("the reminder' to").stray, [12]);
  assert.deepEqual(scanQuotes("reminder'remind").stray, [8]);
  // full-width straight marks pair like the ASCII ones
  assert.deepEqual(scanQuotes('＂取快递不用提醒了＂').pairs.length, 1);
});

// Codex T-1776 scan: an apostrophe glued between the cancel and the new reminder, with no separator, cancelled; no other mark there did. Two
// whole words glued by the mark may be a closer and the next sentence, or an opener: we cannot tell which half is quoted, so nothing acts.
test('an apostrophe gluing two whole words beside a cancel never cancels when a reminder is asked too', () => {
  for (const mark of ["'", '’']) {
    for (const text of [`cancel the reminder${mark}remind me in 10 minutes to close the window`, `remind me in 10 minutes to close the window${mark}cancel the reminder`]) {
      assert.equal(kind(text), 'null', text);
      for (const other of ['"', '“', '”', '「', '」']) assert.notEqual(kind(text.replace(mark, other)), 'cancel', text);
    }
  }
  // without a new reminder it is still a plain cancel
  assert.deepEqual(parse("cancel the reminder'please"), { kind: 'cancel' });
});

// Codex T-1776 #196 / #202 / #195: a message that cancels one reminder and asks for another does both (each in its own clause).
test('one message that cancels and asks for a new reminder does both', () => {
  for (const text of [
    'cancel the reminder to pick up the parcel, remind me in 10 minutes to close the window',
    "'cuz I'm away, cancel the reminder to pick up the parcel, remind me in 10 minutes to close the window",
    "it's James' turn, cancel the reminder to pick up the parcel, remind me in 10 minutes to close the window",
    'remind me in 10 minutes to close the window, cancel the reminder to pick up the parcel',
  ]) {
    const got = parse(text);
    assert.ok(got?.kind === 'cancel' && got.also?.dueAt === in10 && got.also.what === 'close the window', `${text} -> ${JSON.stringify(got)}`);
    assert.doesNotMatch(got.about ?? '', /close the window/u, text);
  }
  for (const text of ['不用提醒我取快递了，十分钟后提醒我关窗', '取快递不用提醒了，十分钟后提醒我关窗', '十分钟后提醒我关窗，取快递不用提醒了']) {
    const got = parse(text);
    assert.ok(got?.kind === 'cancel' && got.also?.dueAt === in10 && got.also.what === '关窗', `${text} -> ${JSON.stringify(got)}`);
  }
  // No time in the other clause: only the cancel (the other clause is more often words than a request).
  assert.deepEqual(parse('别叫我了，叫我也没用'), { kind: 'cancel' });
  // A stray mark beside the cancel still sets it aside (round 10/11): only the new reminder.
  assert.equal(kind("cancel the reminder to pick up the parcel', remind me in 10 minutes to close the window"), 'set');
  // A quoted cancel is content, never a cancel.
  assert.equal(kind('“取快递不用提醒了”，十分钟后提醒我关窗'), 'set');
});

test('the rows Codex T-1776 added keep the outcome it asked for', () => {
  const rows: readonly (readonly [string, string])[] = [
    ["'cuz I'm tired, don't remind me", 'cancel'],
    ["'cuz I've already gone, cancel the reminder to pick up the parcel", 'cancel'],
    ['’cuz I’m busy, cancel the reminder to pick up the parcel', 'cancel'],
    ["'nother thing, cancel the reminder to pick up the parcel", 'cancel'],
    ["'cept for the laundry, cancel the reminder to pick up the parcel", 'cancel'],
    ["'James' notes: cancel the reminder to pick up the parcel'", 'null'],
    ["'users' notes say cancel the reminder, remind me in 10 minutes to close the window'", 'null'],
    ["it's James' turn, cancel the reminder to pick up the parcel", 'cancel'],
    ["it's James' turn, cancel the reminder to pick up the parcel, remind me in 10 minutes to close the window", 'cancel+set'],
    ['cancel the reminder to pick up the parcel, remind me in 10 minutes to close the window', 'cancel+set'],
    ["cancel the reminder to pick up the parcel', remind me in 10 minutes to close the window", 'set'],
    ['取快递不用提醒了OK’，十分钟后提醒我关窗', 'set'],
    ['不用提醒我，"十分钟后提醒我关窗', 'set'],
    ['”不用提醒我，十分钟后提醒我关窗', 'set'],
    ["'cancel the reminder to pick up the parcel", 'null'],
    ["'cuz I'm away, cancel the reminder to pick up the parcel, remind me in 10 minutes to close the window", 'cancel+set'],
  ];
  for (const [text, expected] of rows) assert.equal(kind(text), expected, text);
});

async function host() {
  const start = NOW;
  const w = { s: 0 };
  const store = new AlarmStore(() => join(tmpdir(), randomUUID()), async () => {});
  await store.load();
  const clock = () => start + w.s * 1000, characterId = () => 'sample';
  const alarms = new HerAlarms({ store, characterId, clock, on: () => true });
  const moments: MomentHost = new MomentHost({
    clock, characterId, localMinute: () => 840, state: new MomentStateStore(() => null), alarms, reminders: store,
    enabled: () => true, typing: () => false, call: () => false, asleep: () => false, visible: () => true,
    presence: () => null, idleSeconds: () => 5, lastInteractionAt: () => start, nightKey: () => '', restUsed: () => false,
    unbound: () => ({ unbound: true, fullscreen: false }), askSpeech: () => false,
  });
  return { moments, store, w };
}

test('in the app: the named reminder is cancelled and the new one is noted, in one turn', async () => {
  for (const [first, second, said, gone, kept, added] of [
    ['四分钟后提醒我取快递', '二十分钟后提醒我收衣服', '不用提醒我取快递了，十分钟后提醒我关窗', '取快递', '收衣服', '关窗'],
    ['remind me in 4 minutes to pick up the parcel', 'remind me in 20 minutes to bring in the laundry', 'cancel the reminder to pick up the parcel, remind me in 10 minutes to close the window', 'pick up the parcel', 'bring in the laundry', 'close the window'],
  ] as const) {
    const { moments, store, w } = await host();
    moments.chatTurn(first);
    w.s = 10;
    moments.chatTurn(second);
    w.s = 20;
    const hint = moments.chatTurn(said);
    const waiting = store.waiting('sample').map(item => item.what).sort();
    assert.deepEqual(waiting, [added, kept].sort(), said);
    assert.ok(hint.includes(gone) && hint.includes(added), hint);
    const fresh = store.waiting('sample').find(item => item.what === added);
    assert.equal(fresh?.dueAt, NOW + 20_000 + 10 * 60_000, said); // ten whole minutes from when it was said
  }
});

test('in the app: the cancel reads only its own clause, and a new reminder with no words of its own is the one just cancelled, later', async () => {
  {
    const { moments, store, w } = await host();
    moments.chatTurn('四分钟后提醒我取快递');
    w.s = 10;
    moments.chatTurn('二十分钟后提醒我收衣服');
    w.s = 20;
    // Read whole, both names are in the message and nothing would be cancelled; the cancel's own clause names only the parcel.
    moments.chatTurn('取快递不用提醒了，十分钟后提醒我收衣服');
    assert.deepEqual(store.waiting('sample').map(item => item.what).sort(), ['收衣服', '收衣服']);
  }
  {
    const { moments, store, w } = await host();
    moments.chatTurn('四分钟后提醒我取快递');
    w.s = 20;
    const hint = moments.chatTurn('不用提醒我，十分钟后提醒我');
    const waiting = store.waiting('sample');
    assert.deepEqual(waiting.map(item => [item.what, item.dueAt]), [['取快递', NOW + 20_000 + 10 * 60_000]], hint);
  }
});

test('an English cancel is one clause: "don\'t" in one clause and "remind me" in the next is no cancel', () => {
  assert.deepEqual(parse("don't worry, remind me in 10 minutes to close the window"), setIn10('close the window'));
  assert.equal(parse('never mind, remind me later')?.kind, 'set');
  // inside one clause it still is
  assert.deepEqual(parse("please don't ever remind me"), { kind: 'cancel' });
  assert.deepEqual(parse("Don't remind me."), { kind: 'cancel' });
});

test('a letter with an accent is a letter: café\' opens no quotation, the same as cafe\'', () => {
  for (const word of ["café'", "cafe'"]) assert.deepEqual(parse(`${word} notes: cancel the reminder'`), { kind: 'cancel' }, word);
});

test('a command only inside quotes is quoted; a command outside them is the command (reminderWriteVetoed on its own)', () => {
  // The parser's second reading (time and command only from outside the quotes) also stops the first case, so this guard is checked here directly.
  assert.equal(reminderWriteVetoed('十分钟后「提醒我」关窗', [/提醒我/u]), true);
  assert.equal(reminderWriteVetoed('十分钟后提醒我「提醒我早点睡」', [/提醒我/u]), false);
});
