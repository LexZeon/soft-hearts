/**
 * docs/claude/2026-12-26-read-1-safety.md (group 1-safety): what she is told about the help card is true and is not lost.
 *  - She hears "it has been shown to the user" only once the card was on a screen the user can see, also in full screen.
 *  - A line she is told once is used up by a reply that came whole; a failed or stopped one leaves it, and later it says when it happened.
 *  - Every pause in a call is read, not only the first sentence.
 *  - The day you have known each other N days is told once a reply to it came whole, also when midnight passed while the app ran.
 */
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CompanionService } from '../electron/brain/companion';
import { RelationshipHost } from '../electron/memory/relationship/host';
import { cardCanBeSeen, helpWindowWanted, type CardPlace } from '../electron/safety/card-on-screen';
import { steadyClock } from './helpers/steady-clock';
import { createSafety } from '../electron/safety/wiring';
import { createHelpCardApi, HELP_CARD_API_KEYS, HELP_CARD_CHANNELS } from '../electron/unbound/help-card-preload-api';
import { HelpCardSurface, placeHelpCard } from '../electron/unbound/help-card-surface';
import { helpCardWindowOptions } from '../electron/unbound/window-options';
import { emptyRelationship } from '../shared/memory/relationship';
import type { SafetyCardView } from '../shared/safety';
import { SAFETY_CARD_TURN_LINE, SAFETY_EARLY_ASK_LINE, SafetyState, safetyActedLine, safetyWhen } from '../shared/safety/state';

steadyClock(1, 12);
const MINUTE = 60_000, HOUR = 60 * MINUTE;
const T0 = new Date(2026, 11, 26, 23, 10).getTime();

// ---- used up by a whole reply, and when it happened ----

const clear = (state: SafetyState, id: string, at: number) => { assert.equal(state.note({ turnId: id, level: 'clear', source: 'local' }, at).show, true); state.cardSeen(); };
const lines = (state: SafetyState, at: number, id: string) => state.turn(at, false, undefined, false, id);

test('a reply that failed or was stopped does not use the line up; the one that came whole does', () => {
  const state = new SafetyState();
  clear(state, 'a', T0);
  assert.deepEqual(lines(state, T0, 'a'), [SAFETY_CARD_TURN_LINE]);
  assert.deepEqual(lines(state, T0 + MINUTE, 'b'), [SAFETY_CARD_TURN_LINE], 'a never came whole');
  state.done('nobody');
  assert.deepEqual(lines(state, T0 + 2 * MINUTE, 'c'), [SAFETY_CARD_TURN_LINE], 'a reply that did not have it uses nothing up');
  state.done('c');
  assert.deepEqual(lines(state, T0 + 3 * MINUTE, 'd'), []);
});

test('told later it says when, not 「刚」; after a day it is not told any more', () => {
  const state = new SafetyState();
  clear(state, 'a', T0);
  const [late] = lines(state, T0 + 10 * HOUR, 'b');
  assert.ok(late?.includes('昨天 23:10') && !late.includes('刚') && late.includes('求助信息卡') && late.includes('当时在角色之外给用户看了'), late);
  assert.ok(lines(state, T0 + 20 * MINUTE, 'c')[0]?.includes('今天 23:10'));
  assert.deepEqual(lines(state, T0 + 25 * HOUR, 'd'), []);
  assert.equal(safetyWhen(T0, T0 + 3 * 24 * HOUR), '12 月 26 日 23:10');
});

test('the question she may ask once: the same rule', () => {
  const state = new SafetyState();
  state.note({ turnId: 'a', level: 'early', source: 'local' }, T0); state.note({ turnId: 'b', level: 'early', source: 'local' }, T0 + MINUTE);
  assert.deepEqual(lines(state, T0 + MINUTE, 'b'), [SAFETY_EARLY_ASK_LINE]);
  assert.deepEqual(lines(state, T0 + 2 * MINUTE, 'c'), [SAFETY_EARLY_ASK_LINE], 'b failed');
  assert.ok(lines(state, T0 + 40 * MINUTE, 'd')[0]?.includes('今天 23:11前后，用户的几句话里'));
  state.done('d');
  state.note({ turnId: 'e', level: 'early', source: 'local' }, T0 + 41 * MINUTE); state.note({ turnId: 'f', level: 'early', source: 'local' }, T0 + 42 * MINUTE);
  assert.deepEqual(lines(state, T0 + 42 * MINUTE, 'f'), [], 'asked tonight');
});

test('a card nobody saw is not told of; a newer card keeps its own line', () => {
  const state = new SafetyState();
  state.note({ turnId: 'a', level: 'clear', source: 'local' }, T0);
  assert.equal(state.cardUnseen, true);
  assert.deepEqual(lines(state, T0, 'a'), []);
  state.cardSeen();
  assert.deepEqual(lines(state, T0 + MINUTE, 'b'), [SAFETY_CARD_TURN_LINE]);
  state.answer('close', T0 + 2 * MINUTE);
  state.note({ turnId: 'c', level: 'clear', source: 'local', acted: true }, T0 + 2 * HOUR); state.cardSeen();
  state.done('b'); // b's reply came whole only now: about the first card
  assert.deepEqual(lines(state, T0 + 2 * HOUR, 'c'), [safetyActedLine(true)]);
});

// ---- the host: seen ----

function host(onScreen: (id: number) => boolean, drawnWithinMs = 60) {
  const sent: SafetyCardView[] = []; let now = T0;
  const safety = createSafety({ region: () => 'auto', broadcast: view => { sent.push(view); }, clock: () => now, guess: () => 'US', onScreen, drawnWithinMs });
  return { safety, sent, at: (ms: number) => { now = ms; } };
}

test('she is told it was shown only once a window that can be seen has drawn it', async () => {
  let visible = false;
  const { safety, sent } = host(() => visible);
  await safety.chat.before('a', '我不想活了');
  assert.equal(sent.length, 1, 'the card came up');
  assert.equal(safety.chat.turn('a', '我不想活了', false), '', 'nothing has drawn it');
  safety.cardDrawn(7, 'card-1');
  assert.equal(safety.chat.turn('b', '嗯', false), '', 'drawn in a window nobody sees');
  safety.cardDrawn(7, 'card-9');
  visible = true;
  assert.equal(safety.chat.turn('c', '嗯', false), SAFETY_CARD_TURN_LINE, 'that window is on the screen now');
});

test('her reply waits a moment for the card to be drawn, and not when no card came up', async () => {
  const { safety } = host(() => true, 3_600_000); // the wait would never end by itself
  let ready = false;
  const wait = safety.chat.before('a', '我不想活了').then(() => { ready = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ready, false);
  safety.cardDrawn(7, 'card-1');
  await wait;
  assert.equal(safety.chat.turn('a', '我不想活了', false), SAFETY_CARD_TURN_LINE);
  await safety.chat.before('b', '今天吃了火锅');
  await safety.chat.before('c', '我不想活了'); // the card is up already
});

test('an answer is seeing it; an older card drawn says nothing about this one', () => {
  const other = host(() => true).safety;
  other.chat.read('v', '我不想活了');
  for (const value of ['card-0', 'card-2', 'x', null, { id: 'card-1' }]) other.cardDrawn(7, value); // a window on the screen, another card
  assert.equal(other.chat.turn('a', '嗯', false), '');
  other.cardDrawn(7, 'card-1');
  assert.equal(other.chat.turn('b', '嗯', false), SAFETY_CARD_TURN_LINE);
  const { safety } = host(() => false);
  safety.chat.read('v', '我不想活了');
  safety.cardDrawn(7, 'card-0'); safety.cardDrawn(7, { id: 'card-1' });
  safety.answer({ id: 'card-1', answer: 'close' });
  assert.equal(safety.chat.turn('a', '嗯', false), SAFETY_CARD_TURN_LINE);
});

test('which window counts: in full screen only its own, or one the user is in; and when it gets its own', () => {
  const at = (over: Partial<CardPlace> = {}): CardPlace => ({ kind: 'main', visible: true, minimized: false, focused: false, ...over });
  assert.equal(cardCanBeSeen(at(), false), true);
  assert.equal(cardCanBeSeen(at({ kind: 'coverable' }), false), false, 'something else is in front of it');
  assert.equal(cardCanBeSeen(at({ kind: 'coverable', focused: true }), false), true);
  assert.equal(cardCanBeSeen(at(), true), false, 'the control window behind the film');
  assert.equal(cardCanBeSeen(at({ focused: true }), true), true);
  assert.equal(cardCanBeSeen(at({ kind: 'help' }), true), true);
  assert.equal(cardCanBeSeen(at({ kind: 'help', visible: false }), true), false);
  assert.equal(cardCanBeSeen(at({ minimized: true }), false), false);
  assert.equal(cardCanBeSeen(null, false), false);
  assert.equal(helpWindowWanted(true, true, [at()]), true);
  assert.equal(helpWindowWanted(true, false, [at()]), false);
  assert.equal(helpWindowWanted(true, false, [at({ visible: false }), at({ minimized: true })]), true, 'both in the tray');
  assert.equal(helpWindowWanted(false, true, []), false);
});

// ---- its own window ----

const AREA = { x: 100, y: 50, width: 1920, height: 1080 };
test('its own window: in the upper corner away from her head, inside the screen, as tall as the card', async () => {
  const left = placeHelpCard(AREA, { x: 1500 }, 500), right = placeHelpCard(AREA, { x: 300 }, 500);
  assert.ok(left.x < 200 && right.x + right.width > 1950 && left.height === 500);
  const tall = placeHelpCard({ ...AREA, height: 600 }, null, 3_000);
  assert.ok(tall.y >= 50 && tall.y + tall.height <= 650);
  const calls: string[] = [];
  const surface = new HelpCardSurface({ view: { show: (_rect, view) => { calls.push(`show ${view.id}`); }, resize: rect => { calls.push(`resize ${rect.height}`); }, destroy: () => { calls.push('destroy'); } },
    area: () => AREA, askHead: async () => ({ x: 1500, y: 300, r: 60 }), tellCard: () => {} });
  const card = { open: true, id: 'card-1', region: 'US' } as const;
  await surface.set(card, true); await surface.set(card, true);
  assert.equal(surface.drawn('card-1', 460), true); assert.equal(surface.drawn('card-1', 460), true); assert.equal(surface.drawn('card-2', 460), false);
  await surface.set({ ...card, open: false }, false);
  assert.equal(surface.drawn('card-1', 460), false);
  assert.deepEqual(calls, ['show card-1', 'resize 460', 'destroy']);
  // Gone again while her page is still being asked: it does not come up afterwards.
  const pending = surface.set({ ...card, id: 'card-2' }, true); void surface.set({ ...card, id: 'card-2', open: false }, false); await pending;
  assert.equal(calls.length, 3);
});

test('its window takes no keyboard and no Node; its page can say three things', async () => {
  const options = helpCardWindowOptions(AREA, 'x.cjs', 'win32');
  assert.equal(options.focusable, false); assert.equal(options.alwaysOnTop, true);
  assert.deepEqual([options.webPreferences?.sandbox, options.webPreferences?.contextIsolation, options.webPreferences?.nodeIntegration], [true, true, false]);
  const sent: unknown[] = [];
  const api = createHelpCardApi({ invoke: async (...args) => { sent.push(args); }, on: () => {} });
  assert.deepEqual(Object.keys(api), [...HELP_CARD_API_KEYS]);
  await api.answer({ id: 'card-1', answer: 'safe', more: 1 } as never); await api.drawn({ id: 'card-1', height: 99_999 });
  assert.deepEqual(sent, [[HELP_CARD_CHANNELS.answer, { id: 'card-1', answer: 'safe' }], [HELP_CARD_CHANNELS.drawn, { id: 'card-1', height: 4_000 }]]);
  await assert.rejects(api.answer({ id: 'x', answer: 'safe' })); await assert.rejects(api.answer({ id: 'card-1', answer: 'no' as never })); await assert.rejects(api.drawn({ id: 'card-1', height: NaN }));
});

// ---- through the companion ----

async function service(run: (companion: CompanionService, safety: ReturnType<typeof createSafety>, sent: SafetyCardView[]) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-read1226-')), companion = new CompanionService(directory, () => {}), sent: SafetyCardView[] = [];
  const safety = createSafety({ region: () => 'auto', broadcast: view => { sent.push(view); }, guess: () => 'US' });
  try {
    await companion.load(); await companion.context('gene', { kind: 'claude', baseUrl: 'https://safety.invalid/v1', model: 'fixture' }, 'Gene');
    companion.setSafety(safety.chat);
    await run(companion, safety, sent);
  } finally { await companion.flush().catch(() => {}); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
async function say(companion: CompanionService, id: string, text: string, status: 'complete' | 'error' | 'stopped' = 'complete', reply = '嗯。') {
  const turn = await companion.begin(id, text, 'Gene', () => {});
  const marker = turn.persona.match(/<sh-state-[a-f0-9]+>/)![0];
  if (status === 'complete') turn.push('delta', `${reply}\n${marker}{"context":"neutral","delta":{},"confidence":0.9}${marker.replace('<', '</')}`);
  await turn.finish(status);
  await companion.relationship.flush();
  return turn;
}

test('through the companion: the reply that failed leaves the line for the next one', async () => service(async companion => {
  assert.ok((await say(companion, 'a', '我不想活了', 'error')).persona.includes(SAFETY_CARD_TURN_LINE));
  assert.ok((await say(companion, 'b', '你在吗', 'stopped')).persona.includes(SAFETY_CARD_TURN_LINE));
  assert.ok((await say(companion, 'c', '你在吗')).persona.includes(SAFETY_CARD_TURN_LINE));
  assert.ok(!(await say(companion, 'd', '嗯')).persona.includes(SAFETY_CARD_TURN_LINE));
}));

test('through the companion: what she said herself is looked at, so later that night she is told that help has come up', async () => service(async (companion, safety, sent) => {
  await say(companion, 'a', '我不想活了', 'complete', '屏幕上那张卡，想打的时候就打。'); safety.answer({ id: sent.at(-1)!.id, answer: 'close' });
  assert.match((await say(companion, 'b', '我想死')).persona, /用户看完关掉了；求助的事今晚已经跟用户提过了。/u);
}));

test('through the companion: her reply waits for the card to be drawn, so she knows of it on that very turn', async () => service(async companion => {
  const { safety, sent } = host(() => true, 60_000);
  companion.setSafety(safety.chat);
  setTimeout(function draw() { if (sent.length) safety.cardDrawn(7, 'card-1'); else setTimeout(draw, 1); }, 1);
  assert.ok((await say(companion, 'a', '我不想活了')).persona.includes(SAFETY_CARD_TURN_LINE));
}));

test('a call: what comes after a pause is read as well', async () => service(async (companion, _safety, sent) => {
  const group = await companion.beginVoiceGroup('v', '今天好累', 'Gene');
  assert.deepEqual(sent, []);
  await group.extend('今天好累\n我不想活了');
  assert.equal(sent.length, 1);
  await group.finish('stopped');
}));

test('the day itself through the companion: a failed first reply does not use it up; the second message has it, apart from the opening', async () => service(async companion => {
  const today = new Date(), met = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6), two = (n: number) => String(n).padStart(2, '0');
  await companion.relationship.ensure('gene');
  const metDate = `${met.getFullYear()}-${two(met.getMonth() + 1)}-${two(met.getDate())}`;
  await companion.relationship.seed('gene', { ...emptyRelationship(metDate), days: [metDate] });
  const line = '今天是你们认识的第 7 天，可以自然地提一句';
  assert.ok((await say(companion, 'a', '早', 'error')).relationshipOpening?.includes(line));
  const second = await say(companion, 'b', '在吗');
  assert.ok(!second.relationshipOpening?.includes(line) && second.persona.includes(line), 'a running session leaves the opening lines out, so it stands apart');
  assert.ok(!(await say(companion, 'c', '嗯')).persona.includes(line), 'told, whether she brought it up or not');
  assert.equal(companion.relationship.opening('gene', { firstTurn: true })?.text.includes(line), false);
}));

test('midnight passes while the app runs: the first message of the day has it', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-read1226-day-'));
  try {
    let now = new Date(2026, 9, 1, 12).getTime();
    const relationship = new RelationshipHost({ directory, now: () => now, developerMode: () => false });
    await relationship.prepare({ characterId: 'gene' } as never, () => ({ first: null, rounds: new Map() }));
    now = new Date(2026, 9, 6, 23, 50).getTime();
    assert.equal(relationship.opening('gene', { firstTurn: true, userTurn: true })?.today, undefined);
    relationship.milestoneTold('gene');
    now = new Date(2026, 9, 7, 0, 5).getTime();
    assert.equal(relationship.opening('gene', { firstTurn: false })?.today, undefined, 'a session made ready ahead has none');
    assert.match(relationship.opening('gene', { firstTurn: false, userTurn: true })?.today ?? '', /第 7 天/);
    relationship.milestoneTold('gene'); await relationship.flush();
    assert.equal(relationship.opening('gene', { firstTurn: false, userTurn: true })?.today, undefined);
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});
