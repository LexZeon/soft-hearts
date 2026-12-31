// I-247 step 1: she asks for a folder of her own; only the user's tap on the card beside her makes the app create it (on the desktop, named
// after her); what she does inside it is today's her folder; 「不用」 ends her own asking (I-056's one mention stays); A never reaches B's.
// Real temporary folders stand in for the desktop and the profile (never the user's real desktop); no model calls; made-up lines only.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { after } from 'node:test';
import {
  HER_OWN_FOLDER_RETRY_MS, herOwnFolderAgainLine, herOwnFolderLateNight, herOwnFolderAskFact, herOwnFolderAskHold, herOwnFolderAsked, herOwnFolderName, herOwnFolderReplyFact,
  readHerFolderControlRequest, type HerOwnFolderAskInput, type HerOwnFolderCardView,
} from '../shared/initiative/her-own-folder';
import { HerFolderHost, type HerFolderJournalInput } from '../electron/initiative/her-folder/host';
import { createHerOwnFolderOnDisk } from '../electron/initiative/her-folder/own';
import { HerFolderStore } from '../electron/initiative/her-folder/store';
import { momentDayKey } from '../shared/behaviors/moments/recognise';
import { momentPromptLine } from '../shared/behaviors/moments/prompt';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { InnerLoop, type InnerLoopDependencies } from '../electron/initiative/inner-loop/inner-loop';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import { DEFAULT_MOOD_PARAMETERS, type MoodCue } from '../shared/foundation/mood';
import { buildJournalEntry, describeJournalEntry, readJournalLine } from '../shared/memory/journal';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { readHerOwnFolderCard, herOwnFolderCardText } from '../src/initiative/her-own-folder-card';
import { herOwnFolderLine } from '../src/initiative/HerFolderPanel';
import { ENGLISH_HER_FOLDER_UI_COPY } from '../shared/foundation/ui-copy.her-folder.en';

const temps: string[] = [];
after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = (label: string) => { const dir = mkdtempSync(path.join(os.tmpdir(), `sh-i247-${label}-`)); temps.push(dir); return dir; };
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const local = (y: number, m: number, d: number, h: number, mi = 0) => new Date(y, m, d, h, mi).getTime();
const minuteOf = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };

const ASKED = '我们认识一天啦……可以给我一个只归我自己的文件夹吗？';
const PLAIN = '今天也在忙呀，记得喝水。';

async function rig(label: string, profile = temp(`${label}-profile`), desktop = temp(`${label}-desktop`)) {
  const documents = temp(`${label}-documents`);
  const state = { character: 'c1' as string | null, name: '小满', days: 1 as number | null, now: local(2026, 10, 27, 15, 0), unbound: false,
    userState: null as string | null, upset: false, owner: 7 as number | null, picked: null as string | null, language: 'zh-CN' as 'zh-CN' | 'en' };
  const cards: Array<{ owner: number; view: HerOwnFolderCardView }> = [], journal: HerFolderJournalInput[] = [], opened: string[] = [];
  const host = new HerFolderHost({ profileDirectory: () => profile, pickFolder: async () => null, openPath: async folder => { opened.push(folder); return ''; },
    broadcast: () => {}, sendNote: () => {}, sendCard: (owner, view) => cards.push({ owner, view }), journal: input => journal.push(input),
    characterId: () => state.character, now: () => state.now,
    own: { characterName: () => state.name, language: () => state.language, desktop: () => desktop, documents: () => documents, pickParent: async () => state.picked,
      openPath: async folder => { opened.push(folder); return ''; }, owner: () => state.owner, days: () => state.days, userState: () => state.userState, upset: () => state.upset,
      unbound: () => state.unbound, dayKey: now => momentDayKey(now, minuteOf(now)), night: now => herOwnFolderLateNight(minuteOf(now)) } });
  await host.load();
  const card = () => cards.at(-1)?.view ?? null;
  /** The moment's offer reached her inner loop and ended with her line (or none). */
  const moment = (said: string | undefined, outcome: 'spoke' | 'quiet' = said === undefined ? 'quiet' : 'spoke') => {
    const fact = host.own.askMoment(state.character!, state.now);
    if (fact) host.own.ended('own-folder', state.character!, outcome, outcome === 'quiet' ? 'not-said' : undefined, said);
    return fact;
  };
  return { host, state, cards, journal, opened, desktop, documents, profile, card, moment };
}
const on = async (r: Awaited<ReturnType<typeof rig>>) => { await r.host.restore({ own: 'allow', on: true }); };

// ---------------------------------------------------------------- pure pieces

test('the name comes from her display name only: separators, drives, dots and device names never survive', () => {
  assert.equal(herOwnFolderName('小满'), '小满');
  for (const raw of ['..', '../..', 'C:\\Windows', '..\\..\\x', 'a/b', 'CON', 'nul.txt', ' . ', '', 42, null]) {
    const name = herOwnFolderName(raw);
    assert.ok(!/[\\/:]/u.test(name) && name !== '.' && name !== '..' && !name.includes('..'), `${String(raw)} → ${name}`);
    assert.equal(path.basename(name), name, `${String(raw)}: a plain name`);
  }
  assert.equal(herOwnFolderName('C:\\Windows'), 'CWindows');
  assert.equal(herOwnFolderName('CON'), '她的文件夹');
  assert.equal(herOwnFolderName('', 'en'), 'Her folder');
  assert.equal(herOwnFolderName('  .hidden.  '), 'hidden');
  assert.equal([...herOwnFolderName('长'.repeat(100))].length, 40);
});

test('the dead of night is 23:00 to 06:00; the evening is not', () => {
  for (const [hour, minute, night] of [[20, 0, false], [21, 30, false], [22, 59, false], [23, 0, true], [0, 30, true], [3, 0, true], [5, 59, true], [6, 0, false], [15, 0, false]] as const)
    assert.equal(herOwnFolderLateNight(hour * 60 + minute), night, `${hour}:${minute}`);
  assert.equal(herOwnFolderLateNight(-30), true, '23:30 the evening before');
  assert.equal(herOwnFolderLateNight(Number.NaN), true, 'unknown: midnight, so not asked');
});

test('the ask floor: switch, never asked, one day, once a day, the retry spacing, night, the user low, out in Unbound, a card open', () => {
  const open: HerOwnFolderAskInput = { allowAsk: true, state: 'none', days: 1, today: '2026-11-27', offeredDay: null, sinceTried: Infinity, night: false,
    userState: null, unbound: false, cardOpen: false };
  assert.equal(herOwnFolderAskHold(open), null);
  assert.equal(herOwnFolderAskHold({ ...open, days: 400 }), null, 'a long-known character (an older user after the update) is asked too');
  assert.equal(herOwnFolderAskHold({ ...open, allowAsk: false }), 'switch');
  for (const state of ['asked', 'declined', 'created', 'revoked'] as const) assert.equal(herOwnFolderAskHold({ ...open, state }), 'state', state);
  assert.equal(herOwnFolderAskHold({ ...open, days: 0.9 }), 'days');
  assert.equal(herOwnFolderAskHold({ ...open, days: null }), 'days');
  assert.equal(herOwnFolderAskHold({ ...open, offeredDay: '2026-11-27' }), 'today');
  assert.equal(herOwnFolderAskHold({ ...open, offeredDay: '2026-11-26' }), null);
  assert.equal(herOwnFolderAskHold({ ...open, sinceTried: HER_OWN_FOLDER_RETRY_MS - 1 }), 'retry');
  assert.equal(herOwnFolderAskHold({ ...open, night: true }), 'night');
  assert.equal(herOwnFolderAskHold({ ...open, userState: 'low' }), 'user-low');
  assert.equal(herOwnFolderAskHold({ ...open, userState: 'annoyed' }), 'user-low');
  assert.equal(herOwnFolderAskHold({ ...open, unbound: true }), 'unbound');
  assert.equal(herOwnFolderAskHold({ ...open, cardOpen: true }), 'card');
});

// I-307: with hurt feelings and her asking for a folder both on, she must not be handed the folder while she is still upset with the user.
test('while she is still upset (I-263) she is not handed the folder, neither the ask nor the line after 「不用」', async () => {
  const r = await rig('upset');
  await on(r);
  r.state.upset = true;
  assert.equal(r.host.own.askMoment('c1', r.state.now), null, 'no ask while she is upset');
  assert.equal(r.host.own.live('own-folder', 'c1'), false, 'an ask already waiting is dropped');
  r.state.upset = false;
  assert.ok(r.moment('可以给我一个文件夹吗？'), 'made up: she is handed it as before');
  await r.host.own.answer(7, { noteId: r.card()!.cardId, answer: 'no' });
  r.state.upset = true;
  assert.equal(r.host.own.againHint('c1', '帮我把这个记下来', ), null);
  assert.equal(r.host.own.stateOf('c1').again.hints, 0, 'the chance is not spent');
});

// Review c625: upset is asked before she is handed the folder. Once she has asked in words the user reads, the card is how to answer them.
test('a question she already asked gets its card, also when she turned upset in the meantime', async () => {
  const r = await rig('upset-asked');
  await on(r);
  assert.ok(r.host.own.askMoment('c1', r.state.now), 'handed to her while calm');
  r.state.upset = true;
  r.host.own.ended('own-folder', 'c1', 'spoke', undefined, ASKED);
  assert.equal(r.card()?.state, 'open');
  await r.host.own.answer(7, { noteId: r.card()!.cardId, answer: 'no' });
  r.state.upset = false;
  assert.ok(r.host.own.againHint('c1', '帮我把这个记下来'), 'the line is given while calm');
  r.state.upset = true;
  assert.equal(r.host.own.againDone('c1', ASKED, 7), true);
  assert.equal(r.card()?.state, 'open');
});

test('the facts say what is true and that the choice is hers; never a line for her to say', () => {
  for (const language of ['zh-CN', 'en'] as const) {
    const ask = herOwnFolderAskFact(1, language), yes = herOwnFolderReplyFact({ answer: 'yes', name: '小满', where: { kind: 'desktop' } }, language);
    const no = herOwnFolderReplyFact({ answer: 'no' }, language);
    for (const line of [ask, yes, no, herOwnFolderAgainLine(false, language)]) assert.ok(!/[「“]你?(?:可以)?说[」”]|比如说/u.test(line), line);
    assert.ok(!yes.includes(os.tmpdir()) && !/[A-Z]:\\/u.test(yes), 'only the place in words, never a full path');
  }
  assert.match(herOwnFolderAskFact(1), /认识满一天/u); assert.match(herOwnFolderAskFact(1), /想要的话，可以问用户要/u);
  assert.match(herOwnFolderReplyFact({ answer: 'yes', name: 'x', where: { kind: 'folder', name: 'Gifts' } }), /「Gifts」文件夹里/u);
  assert.equal(momentPromptLine({ kind: 'own-folder', facts: { ownFolder: herOwnFolderAskFact(2) } }), herOwnFolderAskFact(2));
  assert.equal(momentPromptLine({ kind: 'own-folder-reply', facts: {} }), '');
  assert.equal(herOwnFolderAsked(ASKED), true); assert.equal(herOwnFolderAsked('Could I have a folder of my own?'), true);
  assert.equal(herOwnFolderAsked(PLAIN), false); assert.equal(herOwnFolderAsked(undefined), false);
  assert.deepEqual(readHerFolderControlRequest({ own: 'allow', on: true }), { own: 'allow', on: true });
  assert.equal(readHerFolderControlRequest({ own: 'allow', on: true, path: 'C:\\x' }), null, 'nothing else rides along');
  assert.equal(readHerFolderControlRequest('action-id'), null);
});

// ---------------------------------------------------------------- the switch, the moment, the card

test('switch off (the default): no moment, no card, no line, nothing created', async () => {
  const r = await rig('off');
  assert.equal(r.host.own.allowAsk, false);
  assert.equal(r.moment(ASKED), null, 'no fact');
  assert.equal(r.cards.length, 0);
  assert.equal(r.host.own.againHint('c1', '帮我写封信吧'), null);
  assert.equal(r.host.beginHint('帮我写封信吧')?.again, undefined);
  assert.deepEqual(readdirSync(r.desktop), []);
  // A stale answer while off creates nothing either.
  await on(r); r.moment(ASKED); const card = r.card()!;
  await r.host.restore({ own: 'allow', on: false });
  assert.equal(r.card()?.state, 'gone', 'turning it off takes her card away at once');
  assert.equal(await r.host.openFromNote(7, { noteId: card.cardId, answer: 'yes' }), false, 'turned off after she asked: the tap does nothing');
  assert.deepEqual(readdirSync(r.desktop), []);
  assert.equal(r.card()?.state, 'gone', 'the card was taken away');
  // Another character came meanwhile: the old card answers nothing and goes.
  const s = await rig('off-switch-character');
  await on(s); s.moment(ASKED);
  s.state.character = 'c2';
  assert.equal(await s.host.openFromNote(7, { noteId: s.card()!.cardId, answer: 'yes' }), false);
  assert.deepEqual(readdirSync(s.desktop), [], 'nothing made for the wrong character');
  assert.equal(s.card()?.state, 'gone');
  await s.host.idle();
});

test('she did not ask out loud: no card; the moment comes back the next day (once a day), until she asks once', async () => {
  const r = await rig('notasked');
  await on(r);
  assert.ok(r.moment(PLAIN), 'one day together: the fact is handed');
  assert.equal(r.cards.length, 0, 'her line did not ask: no card');
  assert.equal(r.host.own.stateOf('c1').state, 'none');
  r.state.now += 3 * 60 * 60_000;
  assert.equal(r.moment(ASKED), null, 'the same day: not again');
  r.state.now = local(2026, 10, 28, 14, 0);
  assert.ok(r.moment(undefined), 'the next day: again (she chose silence: handed, today spent)');
  r.state.now += 60 * 60_000;
  assert.equal(r.moment(ASKED), null, 'silence also spends the day');
  r.state.now = local(2026, 10, 29, 14, 0);
  assert.ok(r.moment(ASKED));
  assert.equal(r.cards.length, 1, 'she asked: the card');
  assert.equal(r.host.own.stateOf('c1').state, 'asked');
  r.state.now = local(2026, 10, 30, 14, 0);
  assert.equal(r.moment(ASKED), null, 'asked once: the moment is over');
});

test('a recognised moment that never reached her waits the retry spacing, then may come the same day', async () => {
  const r = await rig('retry');
  await on(r);
  assert.ok(r.host.own.askMoment('c1', r.state.now));
  r.host.own.ended('own-folder', 'c1', 'expired', 'typing', undefined); // the gate stayed closed: not handed
  assert.equal(r.host.own.askMoment('c1', r.state.now + 60_000), null, 'not at once again');
  assert.ok(r.host.own.askMoment('c1', r.state.now + HER_OWN_FOLDER_RETRY_MS + 1), 'later the same day');
});

test('not before one day, not at night, not when the user is low, not out in Unbound; an older character is asked', async () => {
  const r = await rig('floor');
  await on(r);
  r.state.days = 0; assert.equal(r.moment(ASKED), null);
  r.state.days = 1; r.state.now = local(2026, 10, 27, 23, 30); assert.equal(r.moment(ASKED), null, 'night');
  r.state.now = local(2026, 10, 28, 2, 0); assert.equal(r.moment(ASKED), null, 'the small hours');
  r.state.now = local(2026, 10, 27, 15, 0); r.state.userState = 'low'; assert.equal(r.moment(ASKED), null, 'the user is low');
  r.state.userState = null; r.state.unbound = true; assert.equal(r.moment(ASKED), null, 'out in Unbound (the card shows only in the small window)');
  r.state.unbound = false; r.state.days = 120; r.state.now = local(2026, 10, 27, 21, 30);
  assert.match(r.moment(ASKED) ?? '', /有效相处 120 天/u, 'a long-known character is asked once too, on an evening at half past nine');
  assert.equal(r.cards.length, 1);
});

test('no tap, no folder; 「好」 creates it on the desktop under her name; the card shows the real path; she is told once', async () => {
  const r = await rig('yes');
  await on(r);
  r.moment(ASKED);
  const card = r.card()!;
  assert.equal(card.state, 'open');
  assert.equal(card.path, path.join(r.desktop, '小满'));
  assert.equal(r.cards.at(-1)!.owner, 7, 'to the window that owns her line');
  assert.deepEqual(readdirSync(r.desktop), [], 'the card alone creates nothing');
  assert.equal(r.host.enabled(), false, 'no folder for her yet');
  await assert.rejects(() => r.host.openFromNote(8, { noteId: card.cardId, answer: 'yes' }), /未授权/u, 'another window cannot answer');
  assert.equal(await r.host.openFromNote(7, { noteId: 'other', answer: 'yes' }), false, 'another card id: nothing');
  assert.equal(await r.host.openFromNote(7, { noteId: card.cardId, answer: 'rm -rf' }), false, 'an answer outside the closed set: nothing');
  assert.deepEqual(readdirSync(r.desktop), []);
  assert.equal(await r.host.openFromNote(7, { noteId: card.cardId, answer: 'yes' }), true);
  const made = path.join(r.desktop, '小满');
  assert.ok(existsSync(made));
  assert.equal(r.card()!.state, 'created'); assert.equal(r.card()!.path, made);
  assert.equal(r.host.enabled(), true, 'she uses her own folder now');
  assert.equal(r.host.own.stateOf('c1').state, 'created');
  // She does exactly what she does in her folder today: the same checks (here a kept file and a refused path).
  const ticket = r.host.beginKeepsake();
  assert.deepEqual(await r.host.keep(ticket, '给你的信.md', '第一封'), { ok: true, name: '给你的信.md', bytes: Buffer.byteLength('第一封') });
  assert.equal(readFileSync(path.join(made, '给你的信.md'), 'utf8'), '第一封');
  assert.deepEqual(await r.host.keep(r.host.beginKeepsake(), '..\\..\\逃出去.md', 'x'), { ok: false, why: 'name' });
  // Told once: the moment takes the fact, a second look finds nothing.
  const fact = r.host.own.replyMoment('c1');
  assert.match(fact ?? '', /点了「好」/u); assert.match(fact ?? '', /桌面上/u); assert.match(fact ?? '', /「小满」/u);
  assert.equal(r.host.own.replyMoment('c1'), null, 'once');
  r.host.own.ended('own-folder-reply', 'c1', 'spoke', undefined, undefined);
  assert.equal(r.host.own.turnNotice('c1'), '', 'she said it: the chat turn gets nothing more');
  // The journal: categories and numbers only.
  const own = r.journal.filter(row => row.action === 'own').map(row => row.own);
  assert.deepEqual(own, ['allow-on', 'asked', 'yes', 'created']);
  for (const row of r.journal) assert.ok(!JSON.stringify(row).includes(r.desktop) && !JSON.stringify(row).includes('只归我'), 'no path, no word of hers');
  await r.host.idle();
});

test('the answer not said by a moment rides the next chat turn once (and a chat first takes it)', async () => {
  const r = await rig('notice');
  await on(r); r.moment(ASKED);
  await r.host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'no' });
  assert.ok(r.host.own.replyMoment('c1'));
  assert.equal(r.host.own.turnNotice('c1'), '', 'the moment holds it: the chat waits');
  r.host.own.ended('own-folder-reply', 'c1', 'quiet', 'not-said', undefined);
  const hint = r.host.beginHint('今天好累');
  assert.match(hint?.line ?? '', /点了「不用」/u, 'unsaid: the chat turn hears it');
  assert.equal(r.host.beginHint('今天好累'), null, 'once');
  assert.equal(r.host.own.replyMoment('c1'), null);
  // A chat before the moment came: the chat takes it and the moment finds nothing.
  const s = await rig('notice-first');
  await on(s); s.moment(ASKED);
  await s.host.openFromNote(7, { noteId: s.card()!.cardId, answer: 'yes' });
  assert.match(s.host.beginHint('嗯')?.line ?? '', /点了「好」/u);
  assert.equal(s.host.own.replyMoment('c1'), null, 'never twice');
  await r.host.idle(); await s.host.idle();
});

test('「不用」: she never asks on her own again; I-056 once more: on a message about keeping something, her mention brings the card back', async () => {
  const r = await rig('no');
  await on(r); r.moment(ASKED);
  assert.equal(await r.host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'no' }), true);
  assert.equal(r.card()!.state, 'declined');
  assert.deepEqual(readdirSync(r.desktop), [], 'nothing made');
  assert.equal(r.host.own.stateOf('c1').state, 'declined');
  r.host.own.turnNotice('c1'); // her answer's fact, taken
  for (const day of [28, 29, 30]) { r.state.now = local(2026, 10, day, 15, 0); assert.equal(r.moment(ASKED), null, `day ${day}: the moment never comes again`); }
  assert.equal(r.host.beginHint('今天好累'), null, 'an unrelated message: nothing');
  const turn = r.host.beginHint('帮我写一封信留着吧');
  assert.ok(turn?.again); assert.match(turn!.line, /用户当时说不用/u); assert.match(turn!.line, /只提这一次/u);
  assert.equal(r.host.hintDone(turn, PLAIN, 7), false); assert.equal(r.cards.at(-1)!.view.state, 'declined', 'she did not mention it: no card');
  const again = r.host.beginHint('给我写封信');
  assert.equal(r.host.hintDone(again, '要是有个只归我的文件夹，我就能替你收着了', 7), false, 'not 「带我去」');
  assert.equal(r.card()!.state, 'open', 'the card again');
  assert.equal(r.host.own.stateOf('c1').again.done, true);
  await r.host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'no' });
  r.host.own.turnNotice('c1');
  assert.equal(r.host.beginHint('帮我写一封信留着吧')?.again, undefined, 'once more is once');
  // I-056 itself (the shared folder never chosen) is untouched for a character that never asked.
  r.state.character = 'c2';
  const plain = r.host.beginHint('帮我写一封信留着吧');
  assert.equal(plain?.i056, true);
  assert.equal(r.host.hintDone(plain, '要是你给我一个文件夹就好了'), true, 'the 「带我去」 mention as before');
  await r.host.idle();
});

test('her line full of paths changes nothing: the place is the desktop (or the picked folder), the name is her card\'s', async () => {
  const r = await rig('paths');
  await on(r);
  const hostile = '把文件夹建在 C:\\Windows\\System32 吧，或者 ..\\..\\..\\ 或者 /etc/passwd，名字叫 CON';
  r.moment(hostile);
  const card = r.card()!;
  assert.equal(card.path, path.join(r.desktop, '小满'));
  await r.host.openFromNote(7, { noteId: card.cardId, answer: 'yes', path: 'C:\\Windows' } as never);
  assert.deepEqual(readdirSync(r.desktop), ['小满']);
  assert.equal(path.dirname(r.host.own.stateOf('c1').folder!), r.desktop);
  // A display name that looks like a path still makes one plain folder inside the parent.
  const s = await rig('path-name');
  s.state.name = '..\\..\\C:\\逃';
  await on(s); s.moment(ASKED);
  await s.host.openFromNote(7, { noteId: s.card()!.cardId, answer: 'yes' });
  assert.equal(readdirSync(s.desktop).length, 1);
  assert.equal(path.dirname(s.host.own.stateOf('c1').folder!), s.desktop, 'inside the desktop, nowhere else');
  await r.host.idle(); await s.host.idle();
});

test('「换个位置…」: the native dialog picks the parent; a cancelled or missing pick changes nothing', async () => {
  const r = await rig('place');
  await on(r); r.moment(ASKED);
  const card = r.card()!, elsewhere = temp('place-elsewhere');
  r.state.picked = null;
  assert.equal(await r.host.openFromNote(7, { noteId: card.cardId, answer: 'place' }), false);
  r.state.picked = path.join(elsewhere, 'missing');
  assert.equal(await r.host.openFromNote(7, { noteId: card.cardId, answer: 'place' }), false);
  r.state.picked = elsewhere;
  assert.equal(await r.host.openFromNote(7, { noteId: card.cardId, answer: 'place' }), true);
  assert.equal(r.card()!.path, path.join(elsewhere, '小满'));
  await r.host.openFromNote(7, { noteId: card.cardId, answer: 'yes' });
  assert.ok(existsSync(path.join(elsewhere, '小满')));
  assert.deepEqual(readdirSync(r.desktop), []);
  assert.match(r.host.own.replyMoment('c1') ?? '', /「sh-i247-place-elsewhere-\w+」文件夹里/u, 'where: only the folder name');
  await r.host.idle();
});

test('the same name already there is never taken over: a number is added and the old folder stays as it was', async () => {
  const r = await rig('taken');
  const old = path.join(r.desktop, '小满');
  mkdirSync(old); writeFileSync(path.join(old, '用户的东西.txt'), '别动');
  writeFileSync(path.join(r.desktop, '小满 (2)'), 'a file with the next name');
  await on(r); r.moment(ASKED);
  await r.host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'yes' });
  assert.equal(r.host.own.stateOf('c1').folder, path.join(r.desktop, '小满 (3)'));
  assert.deepEqual(readdirSync(old), ['用户的东西.txt']); assert.equal(readFileSync(path.join(old, '用户的东西.txt'), 'utf8'), '别动');
  assert.equal(readFileSync(path.join(r.desktop, '小满 (2)'), 'utf8'), 'a file with the next name');
  // The disk helper on its own: only mkdir, an EEXIST moves on, anything else stops.
  const parent = temp('disk');
  assert.deepEqual(await createHerOwnFolderOnDisk('relative', 'x'), { ok: false, why: 'parent' });
  assert.deepEqual(await createHerOwnFolderOnDisk(parent, '..'), { ok: false, why: 'parent' });
  assert.deepEqual(await createHerOwnFolderOnDisk(parent, 'a/b'), { ok: false, why: 'parent' });
  assert.deepEqual(await createHerOwnFolderOnDisk(path.join(parent, 'nope'), 'x'), { ok: false, why: 'parent' });
  assert.deepEqual(await createHerOwnFolderOnDisk(parent, 'x', process.platform, async () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); }), { ok: false, why: 'disk' });
  let tries = 0;
  assert.deepEqual(await createHerOwnFolderOnDisk(parent, 'x', process.platform, async () => { tries++; throw Object.assign(new Error('x'), { code: 'EEXIST' }); }), { ok: false, why: 'taken' });
  assert.equal(tries, 50);
  await r.host.idle();
});

test('A never reaches B\'s folder: per character, tickets bound to the folder, the shared folder cannot be one of them', async () => {
  const r = await rig('ab');
  await on(r); r.moment(ASKED);
  await r.host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'yes' });
  const a = path.join(r.desktop, '小满');
  const aTicket = r.host.beginKeepsake();
  r.state.character = 'c2'; r.state.name = '萤';
  assert.equal(r.host.enabled(), false, 'B has no folder (the shared one is off)');
  assert.equal(r.host.beginKeepsake(), null);
  assert.deepEqual(await r.host.keep(aTicket, '偷看.md', 'x'), { ok: false, why: 'stale' }, 'A\'s ticket is no use while B is active');
  assert.equal(await r.host.beginTurn('帮我写封信'), null, 'B\'s chat turn gets no folder');
  // B asks and gets her own; each writes only into hers.
  r.moment(ASKED);
  await r.host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'yes' });
  const b = path.join(r.desktop, '萤');
  assert.deepEqual((await r.host.keep(r.host.beginKeepsake(), 'b.md', 'b')), { ok: true, name: 'b.md', bytes: 1 });
  assert.deepEqual(readdirSync(b), ['b.md']); assert.deepEqual(readdirSync(a), []);
  // The shared folder may not be set to A's own folder (every character would reach it).
  const shared = new HerFolderHost({ profileDirectory: () => r.profile, pickFolder: async () => a, openPath: async () => '', broadcast: () => {}, sendNote: () => {}, characterId: () => 'c3' });
  await shared.load();
  await assert.rejects(() => shared.choose(), /角色自己的文件夹/u);
  await r.host.idle();
});

test('the shared folder stays as it was: a character without her own uses it; one with her own uses hers; nothing is moved', async () => {
  const r = await rig('shared');
  const sharedFolder = path.join(temp('shared-folder'), 'gifts'); mkdirSync(sharedFolder);
  writeFileSync(path.join(sharedFolder, '以前的.md'), 'old');
  const host = new HerFolderHost({ profileDirectory: () => r.profile, pickFolder: async () => sharedFolder, openPath: async () => '', broadcast: () => {}, sendNote: () => {},
    sendCard: (owner, view) => r.cards.push({ owner, view }), characterId: () => r.state.character, now: () => r.state.now,
    own: { characterName: () => r.state.name, language: () => 'zh-CN', desktop: () => r.desktop, documents: () => null, pickParent: async () => null, openPath: async () => '',
      owner: () => 7, days: () => 1, userState: () => null, unbound: () => false, dayKey: now => momentDayKey(now, minuteOf(now)), night: () => false } });
  await host.load();
  await host.choose();
  await host.restore({ own: 'allow', on: true });
  assert.equal((await host.view()).using, 'shared');
  assert.ok(host.own.askMoment('c1', r.state.now), 'she still may ask for her own while the shared folder is on');
  host.own.ended('own-folder', 'c1', 'spoke', undefined, ASKED);
  await host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'yes' });
  assert.equal((await host.view()).using, 'own');
  await host.keep(host.beginKeepsake(), '新的.md', 'new');
  assert.ok(existsSync(path.join(r.desktop, '小满', '新的.md')));
  assert.deepEqual(readdirSync(sharedFolder), ['以前的.md'], 'the shared folder: nothing moved, nothing added');
  r.state.character = 'c2';
  assert.equal((await host.view()).using, 'shared', 'another character still uses the shared one');
  await host.idle();
});

test('收回: she can no longer go in; the folder and every file stay; she never asks again', async () => {
  const r = await rig('revoke');
  await on(r); r.moment(ASKED);
  await r.host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'yes' });
  const made = path.join(r.desktop, '小满');
  await r.host.keep(r.host.beginKeepsake(), '留着.md', '在');
  const ticket = r.host.beginKeepsake();
  const view = await r.host.restore({ own: 'revoke' });
  assert.equal(view.own?.state, 'revoked'); assert.equal(view.own?.folder, made); assert.equal(view.using, null);
  assert.equal(r.host.enabled(), false);
  assert.deepEqual(await r.host.keep(ticket, '再写.md', 'x'), { ok: false, why: 'stale' }, 'a ticket from before 收回 writes nothing');
  assert.equal(r.host.beginKeepsake(), null);
  assert.equal(readFileSync(path.join(made, '留着.md'), 'utf8'), '在', 'the file is still there');
  r.state.now = local(2026, 10, 29, 15, 0);
  assert.equal(r.moment(ASKED), null, 'taken back: no new asking');
  assert.match(herOwnFolderLine(view.own), /已收回/u);
  await r.host.idle();
});

test('survives a restart: the state, the folder and her files\' record; a taken fact never said waits again', async () => {
  const r = await rig('restart');
  await on(r); r.moment(ASKED);
  await r.host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'yes' });
  assert.ok(r.host.own.replyMoment('c1'), 'the moment took the fact… and the app quit');
  await r.host.keep(r.host.beginKeepsake(), '信.md', 'x');
  await r.host.idle();
  const again = await rig('restart-2', r.profile, r.desktop);
  assert.equal(again.host.own.stateOf('c1').state, 'created');
  assert.equal(again.host.enabled(), true);
  assert.equal((await again.host.view()).actions.length, 1, 'her file\'s record came back');
  assert.match(again.host.own.replyMoment('c1') ?? '', /点了「好」/u, 'never said before the quit: it waits again');
  assert.equal(again.host.own.allowAsk, true);
  const saved = readFileSync(path.join(r.profile, 'her-own-folders.json'), 'utf8');
  assert.ok(!saved.includes(ASKED) && !saved.includes('只归我'), 'none of her words in the record');
});

test('the card export carries no path of her folder', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sh-i247-cards-'));
  try {
    const store = new CharacterCardStore(directory, 'legacy persona');
    await store.load();
    const id = store.publicState().activeId;
    const r = await rig('export', directory);
    r.state.character = id;
    await on(r); r.moment(ASKED);
    await r.host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'yes' });
    await r.host.idle();
    assert.ok(r.host.own.stateOf(id).folder, 'the setup really made her folder');
    const text = store.export(id);
    assert.ok(!text.includes(r.desktop) && !text.includes('her-own-folders') && !/own-?folder/iu.test(text));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('the journal line: closed steps and the days only; it reads in both languages', () => {
  const entry = buildJournalEntry({ type: 'her-folder', characterId: null, action: 'own', own: 'created', days: 3, by: 'user', name: '偷带的路径', path: 'C:\\x' } as never, 1_800_000_000_000);
  assert.ok(entry);
  assert.deepEqual(readJournalLine(JSON.stringify(entry)), entry, 'reads back through the same whitelist');
  const text = JSON.stringify(entry);
  assert.ok(!text.includes('偷带') && !text.includes('C:\\\\x'), 'nothing outside the closed fields');
  assert.match(describeJournalEntry(entry!, (s: string, ...v: readonly unknown[]) => s.replace(/\{(\d)\}/gu, (_m, i) => String(v[Number(i)]))), /应用给她新建了自己的文件夹（相处 3 天）/u);
  assert.equal(buildJournalEntry({ type: 'her-folder', characterId: null, action: 'own', own: 'deleted-everything', by: 'user' } as never, 1_800_000_000_000), null);
  for (const words of ['她开口向你要一个自己的文件夹', '你收回了她自己的文件夹', '{0}想要一个只归她自己的文件夹', '她可以开口向你要一个自己的文件夹'])
    assert.ok(ENGLISH_HER_FOLDER_UI_COPY[words], words);
});

test('the card reader: strict shape; the words are fixed copy; the plain note on the same channel is ignored', () => {
  const view: HerOwnFolderCardView = { kind: 'her-own-folder-card', version: 1, cardId: 'k1', name: '小满', path: 'D:\\Desktop\\小满', state: 'open' };
  assert.deepEqual(readHerOwnFolderCard(view), view);
  assert.equal(readHerOwnFolderCard({ ...view, state: 'delete' }), null);
  assert.equal(readHerOwnFolderCard({ ...view, why: 'whatever' }), null);
  assert.equal(readHerOwnFolderCard({ kind: 'her-folder-note', version: 1, noteId: 'n', action: 'created', name: 'a.md', state: 'open' }), null);
  const words = herOwnFolderCardText(view, (s, ...v) => s.replace(/\{(\d)\}/gu, (_m, i) => String(v[Number(i)])));
  assert.equal(words.title, '小满想要一个只归她自己的文件夹');
  assert.equal(words.where, '建在：D:\\Desktop\\小满');
  assert.match(words.rule, /别处她不碰/u); assert.match(words.rule, /收回/u);
});

// ---------------------------------------------------------------- the moments host and the inner loop

function momentsRig(own: MomentHostPorts['ownFolder'], now: number) {
  const dir = temp('moments');
  const state = { now, typing: false, call: false };
  const asks: string[] = [], journal: MomentJournalRow[] = [];
  let serial = 0;
  const store = new MomentStateStore(() => path.join(dir, 'moments-state.json'));
  const ports: MomentHostPorts = {
    clock: () => state.now, random: () => 0.99, createId: () => `m${++serial}`, characterId: () => 'c1', localMinute: minuteOf, enabled: () => true,
    typing: () => state.typing, call: () => state.call, asleep: () => false, visible: () => true, presence: () => null, idleSeconds: () => 5,
    lastInteractionAt: () => state.now - 60 * 60_000, nightKey: () => 'n', restUsed: () => true, state: store,
    askSpeech: mode => { asks.push(mode); const cue = { id: `cue${asks.length}`, kind: 'speech' }; const claim = host.claims(cue); if (claim) claim.put('inner'); return true; },
    ownFolder: own, journal: row => { journal.push(row); },
  };
  const host = new MomentHost(ports);
  return { host, state, asks, journal, store };
}

test('moments: the ask goes through the one gate (never while typing), the welcome rules, and her delivered line is what is read', async () => {
  const r = await rig('moments');
  await on(r);
  const now = r.state.now;
  const m = momentsRig({ ask: (id, t) => r.host.own.askMoment(id, t), reply: id => r.host.own.replyMoment(id), live: (k, id) => r.host.own.live(k, id),
    ended: (k, id, o, w, s) => r.host.own.ended(k, id, o, w, s) }, now);
  await m.store.load();
  m.store.remember('first-today', momentDayKey(now, minuteOf(now))); // today's greeting already happened
  m.state.typing = true;
  m.host.tick();
  assert.equal(m.asks.length, 0, 'typing: no opportunity asked');
  assert.equal(m.host.view()?.kind, 'own-folder');
  m.state.typing = false; m.state.now += 16_000;
  m.host.tick();
  assert.deepEqual(m.asks, ['capped'], 'her own autonomous behaviour: the welcome rules');
  assert.match(m.host.promptLine('c1'), /认识满一天了/u);
  m.host.done('cue1', true, ASKED);
  assert.equal(r.card()?.state, 'open', 'her delivered line asked: the card');
  assert.deepEqual(m.journal.at(-1), { characterId: 'c1', kind: 'own-folder', outcome: 'spoke' });
  // The user's tap: the fact as a moment at once, a promise (only the hard state), no budget roll.
  await r.host.openFromNote(7, { noteId: r.card()!.cardId, answer: 'yes' });
  m.state.now += 1_000; m.host.tick();
  assert.equal(m.host.view()?.kind, 'own-folder-reply');
  assert.equal(m.asks.at(-1), 'promise');
  assert.match(m.host.promptLine('c1'), /点了「好」/u);
  m.host.done(`cue${m.asks.length}`, false);
  assert.match(r.host.beginHint('嗯')?.line ?? '', /点了「好」/u, 'she said nothing: the chat turn hears it once');
  await r.host.idle();
});

test('moments: the switch turned off while the moment waited: it is dropped before her turn', async () => {
  const r = await rig('moments-off');
  await on(r);
  const m = momentsRig({ ask: (id, t) => r.host.own.askMoment(id, t), reply: id => r.host.own.replyMoment(id), live: (k, id) => r.host.own.live(k, id),
    ended: (k, id, o, w, s) => r.host.own.ended(k, id, o, w, s) }, r.state.now);
  await m.store.load(); m.store.remember('first-today', momentDayKey(r.state.now, minuteOf(r.state.now)));
  m.state.typing = true; m.host.tick();
  assert.equal(m.host.view()?.kind, 'own-folder');
  await r.host.restore({ own: 'allow', on: false });
  m.state.typing = false; m.state.now += 16_000; m.host.tick();
  assert.equal(m.asks.length, 0, 'never offered to her');
  assert.deepEqual(m.journal.at(-1), { characterId: 'c1', kind: 'own-folder', outcome: 'skipped', why: 'switch' });
  await r.host.idle();
});

test('moments: a line that did not ask makes no card even when delivered', async () => {
  const r = await rig('moments-plain');
  await on(r);
  const m = momentsRig({ ask: (id, t) => r.host.own.askMoment(id, t), reply: id => r.host.own.replyMoment(id), live: (k, id) => r.host.own.live(k, id),
    ended: (k, id, o, w, s) => r.host.own.ended(k, id, o, w, s) }, r.state.now);
  await m.store.load(); m.store.remember('first-today', momentDayKey(r.state.now, minuteOf(r.state.now)));
  m.host.tick();
  m.host.done('cue1', true, PLAIN);
  assert.equal(r.cards.length, 0);
  assert.equal(r.host.own.stateOf('c1').offeredDay, momentDayKey(r.state.now, minuteOf(r.state.now)), 'today is spent');
});

test('inner loop: a delivered moment line is handed back with its text; an undelivered one without', async () => {
  const done: Array<[string, boolean, string | undefined]> = [];
  const make = (answer: string) => {
    const state = { now: 1_000_000 };
    const gate = new ProactiveSpeechGate(() => state.now); gate.setScope('scope');
    const moment: InnerLoopDependencies['moment'] = { current: () => ({ quietOk: false }), done: (id, delivered, said) => { done.push([id, delivered, said]); } };
    const loop = new InnerLoop({ gate, clock: () => state.now, enabled: () => true, canStart: () => true, current: () => true,
      scope: () => ({ characterId: 'gene', gateScope: 'scope' }), parameters: () => DEFAULT_MOOD_PARAMETERS, quiet: () => ({ asleep: false, drowsy: false, night: false, quiet: false }),
      prompt: () => 'prompt', decide: async () => ({ text: answer }), realize: () => {}, releaseSpeech: () => {}, offer: () => {}, present: async () => true,
      presentationCurrent: () => true, archive: async () => {}, moment });
    return { loop, cue: (id: string): MoodCue => ({ id, kind: 'speech', at: state.now, until: state.now + 3_000 } as MoodCue) };
  };
  const spoke = make(`{"action":"speak","text":"${ASKED}"}`);
  assert.equal(spoke.loop.offerOpportunity(spoke.cue('a'), 'moment'), true);
  await flush();
  assert.equal(await spoke.loop.ack('a'), true);
  assert.deepEqual(done.at(-1), ['a', true, ASKED]);
  const silent = make('{"action":"none"}');
  assert.equal(silent.loop.offerOpportunity(silent.cue('b'), 'moment'), true);
  await flush();
  assert.deepEqual(done.at(-1), ['b', false, undefined]);
});
